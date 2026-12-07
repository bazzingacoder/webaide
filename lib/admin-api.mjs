import { createHash } from "node:crypto";
import { checkData } from "./resource-rules.mjs";
import { closePublished, closeSubmission, listSubmissions } from "./submissions.mjs";

const FILES = { resources: "resources.json", categories: "categories.json" };
const MAX_BODY = 2_000_000;

const reply = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

const serialize = value => JSON.stringify(value, null, 4);

// The same version ID GitHub gives a file with this content.
const versionOf = content =>
  createHash("sha1").update(`blob ${Buffer.byteLength(content)}\0`).update(content).digest("hex");

// Read both files from the same commit on main.
async function readCurrent(octokit, repo) {
  const { data: ref } = await octokit.git.getRef({ ...repo, ref: "heads/main" });
  const commit = ref.object.sha;
  const [resources, categories] = await Promise.all(
    Object.values(FILES).map(async path => {
      const { data } = await octokit.repos.getContent({ ...repo, path, ref: commit });
      return { version: data.sha, items: JSON.parse(Buffer.from(data.content, "base64").toString("utf8")) };
    })
  );
  return { commit, resources, categories };
}

function describeChanges(label, before, after) {
  const old = new Map(before.map(item => [item.id, JSON.stringify(item)]));
  const ids = new Set(after.map(item => item.id));
  const counts = {
    added: after.filter(item => !old.has(item.id)).length,
    edited: after.filter(item => old.has(item.id) && old.get(item.id) !== JSON.stringify(item)).length,
    removed: before.filter(item => !ids.has(item.id)).length,
  };
  const parts = Object.entries(counts).filter(([, count]) => count).map(([verb, count]) => `${count} ${verb}`);
  if (parts.length) return `${label}: ${parts.join(", ")}`;
  return serialize(before) === serialize(after) ? "" : `${label}: reordered`;
}

// Returns a refusal, or nothing when a logged-in admin sent the request.
async function refuse(req, { getUser, verifyOrigin }) {
  if (!["GET", "POST"].includes(req.method)) return reply(405, { message: "Method not allowed." });

  if (req.method === "POST") {
    try {
      verifyOrigin(req);
    } catch {
      return reply(403, { message: "This request did not come from the Webaide admin page." });
    }
  }

  const user = await getUser();
  if (!user) return reply(401, { message: "Please log in." });
  if (!user.roles?.includes("admin")) {
    return reply(403, { message: "Your account does not have the admin role." });
  }
}

const unreachable = error => {
  console.error("Admin request failed:", error.status || "", error.message);
  return reply(502, { message: "GitHub could not be reached. Please try again." });
};

// GET lists the waiting submissions. POST { reject: number } closes one.
export async function handleSubmissionsRequest(req, options) {
  const refusal = await refuse(req, options);
  if (refusal) return refusal;
  const { octokit, repo, canSave } = options;
  try {
    if (req.method === "GET") return reply(200, await listSubmissions(octokit, repo));
    const { reject } = (await req.json().catch(() => null)) ?? {};
    if (!canSave) return reply(200, { saved: false, message: "This is a preview site, so nothing was rejected." });
    if (await closeSubmission(octokit, repo, reject)) return reply(200, { saved: true });
    return reply(404, { message: "That submission is no longer waiting. Refresh the list." });
  } catch (error) {
    return error.status === 404 ? reply(404, { message: "That submission is no longer waiting. Refresh the list." }) : unreachable(error);
  }
}

// Reads or saves the resources and categories. The caller supplies the login
// check and GitHub client, so tests never contact Netlify or GitHub.
export async function handleAdminRequest(req, options) {
  const refusal = await refuse(req, options);
  if (refusal) return refusal;
  const { octokit, repo, canSave } = options;
  try {
    if (req.method === "GET") {
      const current = await readCurrent(octokit, repo);
      return reply(200, {
        resources: current.resources.items,
        categories: current.categories.items,
        versions: { resources: current.resources.version, categories: current.categories.version },
        canSave,
      });
    }

    const body = await req.text();
    if (body.length > MAX_BODY) return reply(413, { message: "There is too much data to save at once." });
    let input;
    try {
      input = JSON.parse(body);
    } catch {
      return reply(400, { message: "The changes could not be read." });
    }

    const checked = checkData(input);
    if (checked.errors.length) return reply(400, { message: "Some details need fixing.", errors: checked.errors });

    const conflict = () =>
      reply(409, { message: "The resources changed since you opened this page. Nothing was saved. Reload to get the latest version." });
    const current = await readCurrent(octokit, repo);
    if (
      input.versions?.resources !== current.resources.version ||
      input.versions?.categories !== current.categories.version
    ) {
      return conflict();
    }

    // Remember a renamed category's old name, so shared links keep working.
    const oldNames = new Map(current.categories.items.map(item => [item.id, item.name]));
    for (const category of checked.categories) {
      const oldName = oldNames.get(category.id);
      if (oldName && oldName !== category.name) category.aliases = [...new Set([...category.aliases, oldName])];
    }

    const summary = [
      describeChanges("resources", current.resources.items, checked.resources),
      describeChanges("categories", current.categories.items, checked.categories),
    ].filter(Boolean).join("; ");
    if (!summary) return reply(400, { message: "There are no changes to publish." });
    if (!canSave) return reply(200, { saved: false, summary, message: "This is a preview site, so nothing was saved." });

    const { data: parent } = await octokit.git.getCommit({ ...repo, commit_sha: current.commit });
    const { data: tree } = await octokit.git.createTree({
      ...repo,
      base_tree: parent.tree.sha,
      tree: Object.entries(FILES).map(([key, path]) => ({
        path, mode: "100644", type: "blob", content: serialize(checked[key]),
      })),
    });
    const { data: commit } = await octokit.git.createCommit({
      ...repo,
      message: `Admin panel update (${summary})`,
      tree: tree.sha,
      parents: [current.commit],
      author: { name: "Webaide Admin", email: "bot@webaide.com" },
    });
    try {
      // Without force, GitHub refuses this if main moved in the meantime.
      await octokit.git.updateRef({ ...repo, ref: "heads/main", sha: commit.sha, force: false });
    } catch (error) {
      if (error.status === 422 || error.status === 409) return conflict();
      throw error;
    }
    const { resources, categories } = checked;
    const versions = { resources: versionOf(serialize(resources)), categories: versionOf(serialize(categories)) };
    const notClosed = await closePublished(octokit, repo, input.submissions, new Set(resources.map(item => item.id)));
    return reply(200, { saved: true, summary, resources, categories, versions, notClosed });
  } catch (error) {
    return unreachable(error);
  }
}
