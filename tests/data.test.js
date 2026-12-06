const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const read = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const resources = JSON.parse(read("resources.json"));
const categories = JSON.parse(read("categories.json"));

test("categories have unique IDs and names, a known icon and a color", () => {
  const script = read("script.js");
  assert.equal(new Set(categories.map(c => c.id)).size, categories.length);
  assert.equal(new Set(categories.map(c => c.name)).size, categories.length);
  for (const category of categories) {
    assert.match(category.id, /^[a-z0-9-]+$/);
    assert.ok(category.name.trim());
    assert.match(category.color, /^#[0-9a-f]{6}$/);
    assert.ok(script.includes(`"${category.icon}": \`<svg`), `unknown icon ${category.icon}`);
    assert.ok(Array.isArray(category.aliases));
  }
});

test("resources have unique IDs, a real category, a title and a web address", () => {
  const categoryIds = new Set(categories.map(c => c.id));
  assert.equal(new Set(resources.map(r => r.id)).size, resources.length);
  for (const resource of resources) {
    assert.deepEqual(Object.keys(resource), ["id", "categoryId", "Resource Text", "URL", "Description"]);
    assert.match(resource.id, /^r-[a-z0-9-]+$/);
    assert.ok(categoryIds.has(resource.categoryId), `${resource["Resource Text"]}: unknown category`);
    assert.ok(resource["Resource Text"].trim());
    assert.match(new URL(resource.URL).protocol, /^https?:$/);
  }
});
