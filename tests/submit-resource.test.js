const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");

// Replace the GitHub client so no test ever contacts GitHub.
let calls;
const encode = value => Buffer.from(JSON.stringify(value)).toString("base64");
const files = {
  "categories.json": [{ id: "guides", name: "Guides & Cheat Sheets" }],
  "resources.json": [{ id: "r-1" }],
};
class Octokit {
  repos = {
    getBranch: async () => ({ data: { commit: { sha: "abc" } } }),
    getContent: async ({ path }) => ({ data: { content: encode(files[path]), sha: "def" } }),
    createOrUpdateFileContents: async args => { calls.push(["commit", args]); },
  };
  git = { createRef: async args => { calls.push(["branch", args]); } };
  pulls = { create: async args => { calls.push(["pull", args]); } };
}
const load = Module._load;
Module._load = function (name, ...rest) {
  return name === "@octokit/rest" ? { Octokit } : load.call(this, name, ...rest);
};
const { handler } = require("../functions/submit-resource.js");

const submit = fields => {
  calls = [];
  return handler({
    body: new URLSearchParams({
      "resource-title": " Example ",
      "resource-category": "guides",
      "resource-url": "https://example.com/",
      "resource-description": "About it",
      ...fields,
    }).toString(),
  });
};

test("a valid submission opens a pull request with an ID and category ID", async () => {
  assert.equal((await submit()).statusCode, 200);
  const commit = calls.find(([name]) => name === "commit")[1];
  const saved = JSON.parse(Buffer.from(commit.content, "base64").toString("utf8"));
  assert.equal(saved.length, 2);
  const { id, ...rest } = saved[1];
  assert.match(id, /^r-[a-z0-9-]+$/);
  assert.deepEqual(rest, { categoryId: "guides", "Resource Text": "Example", URL: "https://example.com/", Description: "About it" });
  assert.match(calls.find(([name]) => name === "pull")[1].body, /Guides & Cheat Sheets/);
});

for (const [name, fields] of Object.entries({
  "a blank title": { "resource-title": "  " },
  "a javascript: address": { "resource-url": "javascript:alert(1)" },
  "an incomplete address": { "resource-url": "example" },
  "an unknown category": { "resource-category": "nope" },
})) {
  test(`${name} is rejected before anything is created`, async () => {
    const response = await submit(fields);
    assert.equal(response.statusCode, 400);
    assert.ok(JSON.parse(response.body).message);
    assert.deepEqual(calls, []);
  });
}
