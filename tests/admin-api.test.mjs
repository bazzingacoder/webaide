import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { verifyRequestOrigin } from "@netlify/identity";
import { handleAdminRequest } from "../lib/admin-api.mjs";
import { ICONS, checkData } from "../lib/resource-rules.mjs";

const read = file => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8"));
const real = { resources: read("resources.json"), categories: read("categories.json") };
const url = "https://webaide.in/api/admin/resources";
const admin = { email: "a@example.com", roles: ["admin"] };

function fakeGitHub({ updateError } = {}) {
  const writes = [];
  const contents = { "resources.json": real.resources, "categories.json": real.categories };
  return {
    writes,
    git: {
      getRef: async () => ({ data: { object: { sha: "head" } } }),
      getCommit: async () => ({ data: { tree: { sha: "tree" } } }),
      createTree: async args => { writes.push(["tree", args]); return { data: { sha: "tree2" } }; },
      createCommit: async args => { writes.push(["commit", args]); return { data: { sha: "commit2" } }; },
      updateRef: async args => {
        if (updateError) throw Object.assign(new Error("refused"), { status: updateError });
        writes.push(["ref", args]);
      },
    },
    repos: {
      getContent: async ({ path }) => ({
        data: { sha: `v-${path}`, content: Buffer.from(JSON.stringify(contents[path])).toString("base64") },
      }),
    },
  };
}

async function call({ method = "POST", user = admin, origin = "https://webaide.in", canSave = true, change, versions, octokit = fakeGitHub(), raw } = {}) {
  const data = { ...structuredClone(real), versions: versions ?? { resources: "v-resources.json", categories: "v-categories.json" } };
  change?.(data);
  const req = new Request(url, {
    method,
    headers: origin ? { Origin: origin } : {},
    body: method === "POST" ? raw ?? JSON.stringify(data) : undefined,
  });
  const res = await handleAdminRequest(req, { getUser: async () => user, verifyOrigin: verifyRequestOrigin, octokit, repo: { owner: "o", repo: "r" }, canSave });
  return { status: res.status, body: await res.json(), writes: octokit.writes, res };
}
const rename = data => { data.resources[0]["Resource Text"] = "New title"; };

test("the real data passes the rules and is not altered by them", () => {
  const { errors, ...cleaned } = checkData(real);
  assert.deepEqual(errors, []);
  assert.deepEqual(cleaned, real);
});

test("the icon list matches the icons on the public site", () => {
  const script = fs.readFileSync(new URL("../script.js", import.meta.url), "utf8");
  assert.deepEqual([...script.matchAll(/^ {8}"([a-z-]+)": `<svg/gm)].map(match => match[1]), ICONS);
});

for (const [name, options, status] of [
  ["logged-out reads", { method: "GET", user: null }, 401],
  ["logged-out saves", { user: null, change: rename }, 401],
  ["users without roles", { user: { email: "x" }, change: rename }, 403],
  ["users with another role", { user: { roles: ["editor"] }, change: rename }, 403],
  ["saves from another site", { origin: "https://evil.example", change: rename }, 403],
  ["saves without an origin", { origin: null, change: rename }, 403],
  ["other methods", { method: "DELETE" }, 405],
  ["unreadable data", { raw: "{" }, 400],
  ["null data", { raw: "null" }, 400],
  ["an empty list", { change: data => { data.resources = []; } }, 400],
  ["damaged entries", { change: data => { data.resources[0] = null; } }, 400],
  ["no changes", {}, 400],
  ["a script address", { change: data => { data.resources[0].URL = "javascript:alert(1)"; } }, 400],
  ["a category still in use", { change: data => { data.categories.shift(); } }, 400],
  ["a repeated ID", { change: data => { data.resources[1].id = data.resources[0].id; } }, 400],
  ["an outdated copy", { versions: { resources: "old", categories: "v-categories.json" }, change: rename }, 409],
  ["missing versions", { versions: {}, change: rename }, 409],
]) {
  test(`refuses ${name}`, async () => {
    const result = await call(options);
    assert.equal(result.status, status);
    assert.ok(result.body.message);
    assert.deepEqual(result.writes, []);
  });
}

test("an admin can read both files, and the answer is never cached", async () => {
  const { status, body, res } = await call({ method: "GET", origin: null });
  assert.equal(status, 200);
  assert.equal(body.resources.length, real.resources.length);
  assert.deepEqual(body.versions, { resources: "v-resources.json", categories: "v-categories.json" });
  assert.equal(res.headers.get("cache-control"), "no-store");
});

test("a save makes one commit on main without forcing it", async () => {
  const { status, body, writes } = await call({ change: data => { rename(data); data.resources.pop(); data.resources[1].extra = "x"; } });
  assert.equal(status, 200);
  assert.equal(body.saved, true);
  assert.equal(body.summary, "resources: 1 edited, 1 removed");
  const [[, tree], [, commit], [, ref]] = writes;
  assert.deepEqual(tree.tree.map(file => file.path), ["resources.json", "categories.json"]);
  assert.equal(JSON.parse(tree.tree[0].content)[0]["Resource Text"], "New title");
  assert.ok(!tree.tree[0].content.includes('"extra"'));
  assert.deepEqual(commit.parents, ["head"]);
  assert.deepEqual([ref.ref, ref.force], ["heads/main", false]);
  assert.equal(JSON.stringify(body.resources, null, 4), tree.tree[0].content);
  const gitVersion = execFileSync("git", ["hash-object", "--stdin"], { input: tree.tree[0].content }).toString().trim();
  assert.equal(body.versions.resources, gitVersion);
});

test("renaming a category keeps its old name for shared links", async () => {
  const { writes } = await call({ change: data => { data.categories[1].name = "Tools"; } });
  const saved = JSON.parse(writes[0][1].tree[1].content)[1];
  assert.equal(saved.name, "Tools");
  assert.deepEqual(saved.aliases, [real.categories[1].name]);
});

test("preview sites check the changes but never save them", async () => {
  const { status, body, writes } = await call({ canSave: false, change: rename });
  assert.equal(status, 200);
  assert.equal(body.saved, false);
  assert.deepEqual(writes, []);
});

test("a change that lands on main mid-save is reported as a conflict", async () => {
  const { status } = await call({ octokit: fakeGitHub({ updateError: 422 }), change: rename });
  assert.equal(status, 409);
});
