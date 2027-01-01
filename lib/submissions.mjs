// Public submissions are kept as pull requests, so GitHub keeps the history
// and sends its usual notifications. This file creates, reads and closes them.
import { randomUUID } from "node:crypto";
import { addressKey, isWebURL, promotionFlags, siteKey } from "./resource-rules.mjs";

export const DESCRIPTION_LIMIT = 300;
const TITLE_LIMIT = 120;
const PAGE_SIZE = 50;
// How long before the same website can be suggested again.
export const SITE_WAIT_DAYS = 30;

const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

async function readFile(octokit, repo, path, ref) {
  const { data } = await octokit.repos.getContent({ ...repo, path, ref });
  return { sha: data.sha, items: JSON.parse(Buffer.from(data.content, "base64").toString("utf8")) };
}

// Anyone can open a pull request on a public repository, so only trust the
// ones our own form made: a "submission-123" branch in this repository.
const fromForm = (pull, repo) =>
  pull.base.ref === "main" &&
  pull.head.repo?.full_name === `${repo.owner}/${repo.repo}` &&
  /^submission-\d+$/.test(pull.head.ref);
const isSubmission = (pull, repo) => pull.state === "open" && fromForm(pull, repo);
const urlOf = pull => /^URL: (\S+)$/m.exec(pull.body || "")?.[1];

// The form always adds its entry to the end of the list.
async function readEntry(octokit, repo, pull) {
  const { items } = await readFile(octokit, repo, "resources.json", pull.head.sha);
  const entry = items.at(-1) ?? {};
  const text = key => (typeof entry[key] === "string" ? entry[key] : "");
  const id = /^r-[a-z0-9-]{1,60}$/.test(text("id")) ? text("id") : `r-submission-${pull.number}`;
  return { id, categoryId: text("categoryId"), "Resource Text": text("Resource Text"), URL: text("URL"), Description: text("Description") };
}

export async function listSubmissions(octokit, repo) {
  const { data: pulls } = await octokit.pulls.list({ ...repo, state: "open", base: "main", sort: "created", direction: "asc", per_page: 100 });
  const submissions = pulls.filter(pull => isSubmission(pull, repo));
  // How many waiting suggestions point to each website.
  const perSite = new Map();
  for (const pull of submissions) {
    const site = siteKey(urlOf(pull));
    if (site) perSite.set(site, (perSite.get(site) || 0) + 1);
  }
  return {
    total: submissions.length,
    submissions: await Promise.all(submissions.slice(0, PAGE_SIZE).map(async pull => {
      const resource = await readEntry(octokit, repo, pull);
      const flags = promotionFlags(resource);
      const same = (perSite.get(siteKey(resource.URL)) || 1) - 1;
      if (same) flags.unshift(`${same} other ${same === 1 ? "suggestion is" : "suggestions are"} from the same website.`);
      return { number: pull.number, date: pull.created_at, resource, flags };
    })),
  };
}

// Close one submission and delete its branch. Returns false if the number is not an open submission,
// or if it does not hold one of the expected resources.
export async function closeSubmission(octokit, repo, number, publishedIds) {
  if (!Number.isSafeInteger(number) || number < 1) return false;
  const { data: pull } = await octokit.pulls.get({ ...repo, pull_number: number });
  if (!isSubmission(pull, repo)) return false;
  if (publishedIds && !publishedIds.has((await readEntry(octokit, repo, pull)).id)) return false;
  await octokit.pulls.update({ ...repo, pull_number: number, state: "closed" });
  try {
    await octokit.git.deleteRef({ ...repo, ref: `heads/${pull.head.ref}` });
  } catch (error) {
    // The submission is dealt with either way. A leftover branch is only clutter.
    console.error(`Branch ${pull.head.ref} was not deleted:`, error.status || "", error.message);
  }
  return true;
}

// Close the submissions that were just published. The resources are already
// saved at this point, so a problem here is reported but never an error.
export async function closePublished(octokit, repo, numbers, publishedIds) {
  const chosen = Array.isArray(numbers) ? [...new Set(numbers)].slice(0, PAGE_SIZE) : [];
  const results = await Promise.allSettled(chosen.map(number => closeSubmission(octokit, repo, number, publishedIds)));
  return chosen.filter((number, index) => results[index].value !== true);
}

// Handles the public "suggest a resource" form.
export async function handleSubmission(req, { octokit, repo, canSave }) {
  if (req.method !== "POST") return reply(405, { message: "Method not allowed." });
  const bad = (field, message) => reply(400, { field, message });

  const body = await req.text();
  if (body.length > 20_000) return bad("resource-description", "That is too long. Please shorten it.");
  const form = new URLSearchParams(body);
  const field = name => (form.get(name) || "").replace(/\s+/g, " ").trim();
  const done = () => reply(200, { message: "Thank you. Your resource was sent for review." });

  // People never see this field. Let spam bots think they succeeded.
  if (field("bot-field")) return done();

  const resource = {
    id: `r-${randomUUID()}`,
    categoryId: field("resource-category"),
    "Resource Text": field("resource-title"),
    URL: field("resource-url"),
    Description: field("resource-description"),
  };
  const title = resource["Resource Text"];
  if (!title) return bad("resource-title", "Please enter a resource title.");
  if (title.length > TITLE_LIMIT) return bad("resource-title", `Please keep the title under ${TITLE_LIMIT} characters.`);
  if (!resource.Description) return bad("resource-description", "Please describe the resource in one or two sentences.");
  if (resource.Description.length > DESCRIPTION_LIMIT) return bad("resource-description", `Please keep the description under ${DESCRIPTION_LIMIT} characters.`);
  if (!isWebURL(resource.URL) || resource.URL.length > 2000) return bad("resource-url", "Please enter a full web address starting with https://.");
  if (field("resource-rules") !== "yes") return bad("resource-rules", "Please confirm that the resource follows the rules.");

  try {
    const { data: main } = await octokit.repos.getBranch({ ...repo, branch: "main" });
    const ref = main.commit.sha;
    const [resources, categories, { data: pulls }] = await Promise.all([
      readFile(octokit, repo, "resources.json", ref),
      readFile(octokit, repo, "categories.json", ref),
      octokit.pulls.list({ ...repo, state: "all", base: "main", sort: "created", direction: "desc", per_page: 100 }),
    ]);
    const category = categories.items.find(item => item.id === resource.categoryId);
    if (!category) return bad("resource-category", "Please choose a category from the list.");

    const key = addressKey(resource.URL);
    if (resources.items.some(item => addressKey(item.URL) === key)) return bad("resource-url", "Webaide already lists this web address.");
    const waiting = pulls.filter(pull => isSubmission(pull, repo)).map(urlOf);
    if (waiting.some(url => url && addressKey(url) === key)) return bad("resource-url", "This web address has already been suggested and is waiting for review.");
    // One suggestion per website at a time, and then a pause, so no single
    // site can fill the review list.
    const site = siteKey(resource.URL);
    const since = Date.now() - SITE_WAIT_DAYS * 24 * 60 * 60 * 1000;
    const recent = pulls.filter(pull => fromForm(pull, repo) && (pull.state === "open" || Date.parse(pull.created_at) > since));
    if (recent.some(pull => siteKey(urlOf(pull)) === site)) {
      return bad("resource-url", `A page from this website was suggested recently. Each website can be suggested once every ${SITE_WAIT_DAYS} days.`);
    }

    if (!canSave) return reply(200, { message: "This is a preview site, so nothing was sent. Your details passed every check." });

    const branch = `submission-${Date.now()}`;
    await octokit.git.createRef({ ...repo, ref: `refs/heads/${branch}`, sha: ref });
    await octokit.repos.createOrUpdateFileContents({
      ...repo,
      path: "resources.json",
      message: `feat: Add new resource submission - ${title}`,
      content: Buffer.from(JSON.stringify([...resources.items, resource], null, 4)).toString("base64"),
      sha: resources.sha,
      branch,
      committer: { name: "Webaide Bot", email: "bot@webaide.com" },
    });
    // The details go in a code block, so they cannot add links or mention
    // GitHub users. Backticks are replaced so the block cannot be closed early.
    const details = [`Title: ${title}`, `URL: ${resource.URL}`, `Category: ${category.name}`, `Description: ${resource.Description}`].join("\n").replaceAll("`", "'");
    await octokit.pulls.create({
      ...repo,
      title: `New Resource Submission: ${title}`,
      head: branch,
      base: "main",
      body: `A new resource was suggested on the website. Review it at https://webaide.in/admin/#submissions\n\n\`\`\`text\n${details}\n\`\`\``,
    });
    return done();
  } catch (error) {
    console.error("Submission failed:", error.status || "", error.message);
    return reply(502, { message: "Your resource could not be sent. Please try again later." });
  }
}
