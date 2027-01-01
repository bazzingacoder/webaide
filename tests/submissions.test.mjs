import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { verifyRequestOrigin } from "@netlify/identity";
import { handleAdminRequest, handleSubmissionsRequest } from "../lib/admin-api.mjs";
import { addressKey, promotionFlags, siteKey } from "../lib/resource-rules.mjs";
import { handleSubmission } from "../lib/submissions.mjs";

const read = file => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8"));
const files = { "resources.json": read("resources.json"), "categories.json": read("categories.json") };
const repo = { owner: "o", repo: "r" };
const admin = { roles: ["admin"] };
const suggested = { id: "r-new", categoryId: "guides", "Resource Text": "New", URL: "https://new.example/", Description: "Text" };

const pull = (number, changes = {}) => ({
  number, state: "open", created_at: "2026-12-01T00:00:00Z", body: "URL: https://new.example/",
  base: { ref: "main" }, head: { ref: `submission-${number}`, sha: `s${number}`, repo: { full_name: "o/r" } }, ...changes,
});

// A stand-in for GitHub that records every write.
function fakeGitHub(pulls = [], entries = {}, { failClose, failDelete } = {}) {
  const writes = [];
  const record = (name, data = {}) => async args => { writes.push([name, args]); return { data }; };
  return {
    writes,
    git: {
      getRef: async () => ({ data: { object: { sha: "main" } } }),
      getCommit: async () => ({ data: { tree: { sha: "t" } } }),
      deleteRef: async args => { if (failDelete) throw new Error("down"); writes.push(["delete", args]); },
      createRef: record("branch"), createTree: record("tree", { sha: "t2" }), createCommit: record("commit", { sha: "c2" }), updateRef: record("publish"),
    },
    repos: {
      getBranch: async () => ({ data: { commit: { sha: "main" } } }),
      getContent: async ({ path, ref }) => {
        const items = ref in entries ? [...files[path], entries[ref]] : files[path];
        return { data: { sha: `v-${path}`, content: Buffer.from(JSON.stringify(items)).toString("base64") } };
      },
      createOrUpdateFileContents: record("file"),
    },
    pulls: {
      list: async () => ({ data: pulls }),
      get: async ({ pull_number }) => {
        const data = pulls.find(item => item.number === pull_number);
        if (!data) throw Object.assign(new Error("Not Found"), { status: 404 });
        return { data };
      },
      create: record("pull"),
      update: async args => { if (failClose) throw new Error("down"); writes.push(["close", args]); },
    },
  };
}

const submit = async (fields = {}, octokit = fakeGitHub(), canSave = true) => {
  const body = new URLSearchParams({
    "resource-title": " New  tool ", "resource-category": "guides", "resource-url": "https://new.example/",
    "resource-description": "Helps people.", "resource-rules": "yes", "bot-field": "", ...fields,
  });
  const res = await handleSubmission(new Request("https://webaide.in/x", { method: "POST", body: body.toString() }), { octokit, repo, canSave });
  return { status: res.status, body: await res.json(), writes: octokit.writes };
};

test("addresses that lead to the same page share a key", () => {
  const key = addressKey("https://www.example.com/a/");
  for (const same of ["http://example.com/a", "https://EXAMPLE.com/a/?utm_source=x&fbclid=1"]) assert.equal(addressKey(same), key);
  for (const other of ["https://example.com/b", "https://example.com/a?page=2", "https://example.com/a#part"]) assert.notEqual(addressKey(other), key);
});

test("a good submission becomes a pull request on its own branch", async () => {
  const { status, writes } = await submit({ "resource-description": "Ping @someone ``` [x](https://evil.example)" });
  assert.equal(status, 200);
  assert.deepEqual(writes.map(([name]) => name), ["branch", "file", "pull"]);
  const saved = JSON.parse(Buffer.from(writes[1][1].content, "base64").toString("utf8"));
  assert.equal(saved.length, files["resources.json"].length + 1);
  assert.equal(saved.at(-1)["Resource Text"], "New tool");
  assert.match(writes[0][1].ref, /^refs\/heads\/submission-\d+$/);
  assert.equal(writes[2][1].body.match(/```/g).length, 2, "details stay inside one code block");
});

for (const [name, fields, field] of [
  ["a blank title", { "resource-title": " " }, "resource-title"],
  ["a long title", { "resource-title": "x".repeat(121) }, "resource-title"],
  ["a missing description", { "resource-description": "" }, "resource-description"],
  ["a long description", { "resource-description": "x".repeat(301) }, "resource-description"],
  ["a script address", { "resource-url": "javascript:alert(1)" }, "resource-url"],
  ["an unknown category", { "resource-category": "nope" }, "resource-category"],
  ["unconfirmed rules", { "resource-rules": "" }, "resource-rules"],
  ["a listed address", { "resource-url": `${files["resources.json"][1].URL}?utm_source=x` }, "resource-url"],
]) {
  test(`the form refuses ${name}`, async () => {
    const result = await submit(fields);
    assert.equal(result.status, 400);
    assert.equal(result.body.field, field);
    assert.deepEqual(result.writes, []);
  });
}

test("the form refuses an address that is already waiting", async () => {
  const result = await submit({ "resource-url": "http://www.new.example" }, fakeGitHub([pull(5)]));
  assert.equal(result.status, 400);
  assert.match(result.body.message, /waiting/);
});

test("each website can be suggested once at a time, then after a pause", async () => {
  const day = 24 * 60 * 60 * 1000;
  const ago = days => new Date(Date.now() - days * day).toISOString();
  const other = (number, state, created) => pull(number, { state, created_at: created, body: "URL: https://www.new.example/other-page?utm_source=webaide" });
  for (const [name, pulls, refused] of [
    ["a waiting page from the site", [other(5, "open", ago(90))], true],
    ["a page from the site closed last week", [other(5, "closed", ago(7))], true],
    ["a page from the site closed long ago", [other(5, "closed", ago(31))], false],
    ["a page someone else added to GitHub", [pull(6, { head: { ref: "x", sha: "x", repo: { full_name: "stranger/r" } }, body: "URL: https://new.example/x" })], false],
  ]) {
    const result = await submit({}, fakeGitHub(pulls));
    assert.equal(result.status, refused ? 400 : 200, name);
    if (refused) assert.match(result.body.message, /once every 30 days/, name);
  }
});

test("shared sites count each person's space as its own website", () => {
  assert.equal(siteKey("https://www.Example.com/a/b"), "example.com");
  assert.equal(siteKey("https://tools.example.com/a"), "tools.example.com");
  assert.equal(siteKey("https://github.com/Alice/repo"), "github.com/alice");
  assert.notEqual(siteKey("https://github.com/alice/x"), siteKey("https://github.com/bob/x"));
  assert.equal(siteKey("https://alice.github.io/x"), "alice.github.io");
  assert.equal(siteKey("not a link"), "");
});

test("promotion signs are flagged for the admin, not rejected", () => {
  const flags = (URL, Description, title = "Tool") => promotionFlags({ "Resource Text": title, URL, Description });
  assert.deepEqual(flags("https://a.example/", "Checks colour contrast against WCAG."), []);
  assert.equal(flags("https://a.example/?utm_source=webaide", "Checks contrast.").length, 1);
  assert.match(flags("https://a.example/", "Our free checker shows ads on the page.").join(" "), /owner.*ads/);
  assert.match(flags("https://a.example/", "Suggested on behalf of the site's owner.")[0], /owner/);
  assert.match(flags("https://a.example/", "This AI-written guide explains captions.")[0], /AI/);
  assert.deepEqual(flags("https://a.example/", "Shows what screen readers announce."), [], "ordinary words such as 'shows' are not flagged");
});

test("the inbox says when several suggestions come from one website", async () => {
  const mine = (number, path) => pull(number, { body: `URL: https://lucky.example/${path}`, head: { ref: `submission-${number}`, sha: `s${number}`, repo: { full_name: "o/r" } } });
  const entries = { s5: { ...suggested, URL: "https://lucky.example/a" }, s6: { ...suggested, id: "r-b", URL: "https://lucky.example/b" } };
  const { body } = await inbox({ octokit: fakeGitHub([mine(5, "a"), mine(6, "b")], entries) });
  assert.deepEqual(body.submissions.map(item => item.flags), [["1 other suggestion is from the same website."], ["1 other suggestion is from the same website."]]);
});

test("spam bots are told it worked, but nothing is created", async () => {
  const { status, writes } = await submit({ "bot-field": "x" });
  assert.equal(status, 200);
  assert.deepEqual(writes, []);
});

test("preview sites check a submission but never send it", async () => {
  const { status, body, writes } = await submit({}, fakeGitHub(), false);
  assert.equal(status, 200);
  assert.match(body.message, /preview/);
  assert.deepEqual(writes, []);
});

const inbox = async ({ method = "GET", user = admin, origin = "https://webaide.in", reject, octokit, canSave = true }) => {
  const req = new Request("https://webaide.in/api/admin/submissions", { method, headers: origin ? { Origin: origin } : {}, body: method === "POST" ? JSON.stringify({ reject }) : undefined });
  const res = await handleSubmissionsRequest(req, { getUser: async () => user, verifyOrigin: verifyRequestOrigin, octokit, repo, canSave });
  return { status: res.status, body: await res.json(), writes: octokit.writes };
};
const strangers = [
  pull(6, { head: { ref: "submission-6", sha: "s6", repo: { full_name: "stranger/r" } } }),
  pull(7, { head: { ref: "other-work", sha: "s7", repo: { full_name: "o/r" } } }),
  pull(8, { head: { ref: "submission-8", sha: "s8", repo: null } }),
];

test("the inbox lists only pull requests made by the form", async () => {
  const { status, body } = await inbox({ octokit: fakeGitHub([pull(5), ...strangers], { s5: suggested }) });
  assert.equal(status, 200);
  assert.deepEqual(body.submissions, [{ number: 5, date: "2026-12-01T00:00:00Z", resource: suggested, flags: [] }]);
});

test("an entry without a usable ID gets a steady one", async () => {
  const { body } = await inbox({ octokit: fakeGitHub([pull(5)], { s5: { "Resource Text": 4 } }) });
  assert.deepEqual(body.submissions[0].resource, { id: "r-submission-5", categoryId: "", "Resource Text": "", URL: "", Description: "" });
});

for (const [name, options, status] of [
  ["logged-out readers", { user: null }, 401],
  ["logged-out rejections", { method: "POST", user: null, reject: 5 }, 401],
  ["readers without the role", { user: { roles: [] } }, 403],
  ["rejections from another site", { method: "POST", origin: "https://evil.example", reject: 5 }, 403],
  ["other people's pull requests", { method: "POST", reject: 6 }, 404],
  ["ordinary pull requests", { method: "POST", reject: 7 }, 404],
  ["unknown numbers", { method: "POST", reject: 99 }, 404],
  ["things that are not numbers", { method: "POST", reject: "5/merge" }, 404],
]) {
  test(`the inbox refuses ${name}`, async () => {
    const result = await inbox({ ...options, octokit: fakeGitHub([pull(5), ...strangers], { s5: suggested }) });
    assert.equal(result.status, status);
    assert.deepEqual(result.writes, []);
  });
}

test("rejecting closes one submission and deletes its branch, but not on a preview site", async () => {
  const live = await inbox({ method: "POST", reject: 5, octokit: fakeGitHub([pull(5)]) });
  assert.deepEqual(live.writes, [
    ["close", { ...repo, pull_number: 5, state: "closed" }],
    ["delete", { ...repo, ref: "heads/submission-5" }],
  ]);
  const preview = await inbox({ method: "POST", reject: 5, octokit: fakeGitHub([pull(5)]), canSave: false });
  assert.equal(preview.body.saved, false);
  assert.deepEqual(preview.writes, []);
});

test("a branch that cannot be deleted does not block the rejection", async () => {
  const { status, body, writes } = await inbox({ method: "POST", reject: 5, octokit: fakeGitHub([pull(5)], {}, { failDelete: true }) });
  assert.equal(status, 200);
  assert.equal(body.saved, true);
  assert.deepEqual(writes.map(([name]) => name), ["close"]);
});

const publish = async (numbers, octokit) => {
  const body = { resources: [...files["resources.json"], suggested], categories: files["categories.json"], versions: { resources: "v-resources.json", categories: "v-categories.json" }, submissions: numbers };
  const req = new Request("https://webaide.in/api/admin/resources", { method: "POST", headers: { Origin: "https://webaide.in" }, body: JSON.stringify(body) });
  const res = await handleAdminRequest(req, { getUser: async () => admin, verifyOrigin: verifyRequestOrigin, octokit, repo, canSave: true });
  return { status: res.status, body: await res.json(), closed: octokit.writes.filter(([name]) => name === "close").map(([, args]) => args.pull_number), deleted: octokit.writes.filter(([name]) => name === "delete").map(([, args]) => args.ref), order: octokit.writes.map(([name]) => name) };
};

test("publishing closes only the submissions that were published", async () => {
  const octokit = fakeGitHub([pull(5), pull(9), ...strangers], { s5: suggested, s9: { ...suggested, id: "r-other" } });
  const result = await publish([5, 6, 7, 9, "x"], octokit);
  assert.equal(result.status, 200);
  assert.deepEqual(result.closed, [5]);
  assert.deepEqual(result.deleted, ["heads/submission-5"]);
  assert.deepEqual(result.body.notClosed, [6, 7, 9, "x"]);
  assert.ok(result.order.indexOf("publish") < result.order.indexOf("close"));
});

test("a problem closing a submission does not undo the publish", async () => {
  const result = await publish([5], fakeGitHub([pull(5)], { s5: suggested }, { failClose: true }));
  assert.equal(result.status, 200);
  assert.equal(result.body.saved, true);
  assert.deepEqual(result.body.notClosed, [5]);
  assert.deepEqual(result.deleted, []);
});
