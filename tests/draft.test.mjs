import test from "node:test";
import assert from "node:assert/strict";
import { checkData } from "../lib/resource-rules.mjs";
import { deleteCategory, listChanges, mergeCategory, moveCategory, moveResources, newCategoryId, undoChange, upsert } from "../lib/draft.mjs";

const category = (id, name) => ({ id, name, icon: "book", color: "#112233", aliases: [] });
const resource = (id, categoryId) => ({ id, categoryId, "Resource Text": id, URL: `https://example.com/${id}`, Description: "" });
const original = {
  categories: [category("a", "Alpha"), category("b", "Beta, and more"), category("c", "Gamma")],
  resources: [resource("r-1", "a"), resource("r-2", "b"), resource("r-3", "b")],
};
Object.values(original).flat().forEach(item => { Object.freeze(item); Object.freeze(item.aliases); });
Object.values(original).forEach(Object.freeze);

const summary = draft => listChanges(original, draft).map(change => `${change.type} ${change.action} ${change.id}`);

// Undo everything, retrying the changes that have to wait for another one.
function undoAll(draft) {
  for (let round = 0; round < 20; round++) {
    const changes = listChanges(original, draft);
    if (!changes.length) return draft;
    draft = changes.map(change => undoChange(original, draft, change)).find(result => result.data)?.data;
  }
  throw new Error("could not undo everything");
}

test("an untouched draft has no changes", () => assert.deepEqual(summary(structuredClone(original)), []));

test("new category IDs are readable and never reuse an old one", () => {
  assert.equal(newCategoryId("Mobile & Apps!", original.categories), "mobile-apps");
  assert.equal(newCategoryId("A", original.categories), "a-2");
  assert.equal(newCategoryId("Old", [{ id: "x", aliases: ["old"] }]), "old-2");
  assert.equal(newCategoryId("తెలుగు", original.categories), "category");
});

test("a category in use cannot be deleted", () => {
  assert.equal(deleteCategory(original, "b"), original);
  assert.deepEqual(summary(deleteCategory(original, "c")), ["category deleted c"]);
});

test("merging moves resources and keeps old links working", () => {
  const merged = mergeCategory(original, "b", "a");
  assert.deepEqual(merged.resources.map(item => item.categoryId), ["a", "a", "a"]);
  assert.deepEqual(merged.categories[0].aliases, ["b", "Beta, and more"]);
  assert.deepEqual(checkData(merged).errors, []);
  assert.deepEqual(summary(merged), ["category deleted b", "resource edited r-2", "resource edited r-3"]);
  assert.equal(mergeCategory(original, "a", "a"), original);
});

test("a resource cannot return to a category that is gone", () => {
  const merged = mergeCategory(original, "b", "a");
  const change = listChanges(original, merged).find(item => item.id === "r-2");
  assert.match(undoChange(original, merged, change).error, /Beta, and more/);
});

test("a new category in use cannot be undone", () => {
  let draft = { ...original, categories: upsert(original.categories, category("d", "Delta")) };
  draft = moveResources(draft, ["r-1"], "d");
  const change = listChanges(original, draft).find(item => item.id === "d");
  assert.ok(undoChange(original, draft, change).error);
});

test("moving a category past either end does nothing", () => {
  assert.equal(moveCategory(original, "a", -1), original);
  assert.equal(moveCategory(original, "c", 1), original);
  assert.deepEqual(summary(moveCategory(original, "a", 1)), ["order edited order"]);
});

test("undoing every kind of change returns exactly the original data", () => {
  let draft = moveCategory(original, "a", 1);
  draft = mergeCategory(draft, "b", "a");
  draft = { ...draft, categories: upsert(draft.categories, { ...draft.categories[0], name: "Renamed" }) };
  draft = { ...draft, categories: upsert(draft.categories, category("d", "Delta")) };
  draft = moveResources(draft, ["r-1"], "d");
  draft = { ...draft, resources: draft.resources.filter(item => item.id !== "r-2") };
  draft = { ...draft, resources: upsert(draft.resources, resource("r-9", "d")) };
  assert.ok(summary(draft).length >= 6);
  assert.deepEqual(undoAll(draft), original);
});
