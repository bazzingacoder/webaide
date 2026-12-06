// Pure functions behind the editing screens. "data" is { resources, categories }.
// Nothing here changes its input; each edit returns a new copy.
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const unique = list => [...new Set(list)];

export function upsert(list, item) {
  return list.some(old => old.id === item.id)
    ? list.map(old => (old.id === item.id ? item : old))
    : [...list, item];
}

// Make a readable ID that no category uses now or used before.
export function newCategoryId(name, categories) {
  const taken = new Set(categories.flatMap(category => [category.id, ...category.aliases]));
  const base = name.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50).replace(/-$/, "") || "category";
  let id = base;
  for (let number = 2; taken.has(id); number++) id = `${base}-${number}`;
  return id;
}

export function moveResources(data, ids, categoryId) {
  const chosen = new Set(ids);
  return { ...data, resources: data.resources.map(item => (chosen.has(item.id) ? { ...item, categoryId } : item)) };
}

export function moveCategory(data, id, offset) {
  const categories = [...data.categories];
  const from = categories.findIndex(category => category.id === id);
  const to = from + offset;
  if (from < 0 || to < 0 || to >= categories.length) return data;
  categories.splice(to, 0, ...categories.splice(from, 1));
  return { ...data, categories };
}

export function deleteCategory(data, id) {
  if (data.resources.some(item => item.categoryId === id)) return data;
  return { ...data, categories: data.categories.filter(category => category.id !== id) };
}

// Move everything into another category. The target remembers the old names,
// so links shared for the merged category still work.
export function mergeCategory(data, fromId, toId) {
  const from = data.categories.find(category => category.id === fromId);
  if (!from || fromId === toId || !data.categories.some(category => category.id === toId)) return data;
  const ids = data.resources.filter(item => item.categoryId === fromId).map(item => item.id);
  return {
    resources: moveResources(data, ids, toId).resources,
    categories: data.categories
      .filter(category => category.id !== fromId)
      .map(category => category.id === toId
        ? { ...category, aliases: unique([...category.aliases, from.id, from.name, ...from.aliases]) }
        : category),
  };
}

const withoutAliases = category => ({ ...category, aliases: [] });

export function listChanges(original, draft) {
  const compare = (type, key, isSame) => {
    const before = new Map(original[key].map(item => [item.id, item]));
    const after = new Map(draft[key].map(item => [item.id, item]));
    return [
      ...draft[key].filter(item => !before.has(item.id)).map(item => ({ type, action: "added", id: item.id, after: item })),
      ...draft[key].filter(item => before.has(item.id) && !isSame(before.get(item.id), item))
        .map(item => ({ type, action: "edited", id: item.id, before: before.get(item.id), after: item })),
      ...original[key].filter(item => !after.has(item.id)).map(item => ({ type, action: "deleted", id: item.id, before: item })),
    ];
  };
  const changes = [
    // Aliases only change as part of a merge, which is listed as a deletion.
    ...compare("category", "categories", (a, b) => same(withoutAliases(a), withoutAliases(b))),
    ...compare("resource", "resources", same),
  ];

  const originalIds = original.categories.map(category => category.id);
  const draftIds = draft.categories.map(category => category.id);
  if (!same(originalIds.filter(id => draftIds.includes(id)), draftIds.filter(id => originalIds.includes(id)))) {
    changes.push({ type: "order", action: "edited", id: "order" });
  }
  return changes;
}

// Put a deleted item back after the closest earlier neighbour that still exists.
function reinsert(list, originalList, item) {
  const index = originalList.findIndex(old => old.id === item.id);
  for (let i = index - 1; i >= 0; i--) {
    const position = list.findIndex(current => current.id === originalList[i].id);
    if (position >= 0) return list.toSpliced(position + 1, 0, item);
  }
  return [item, ...list];
}

// Returns { data } or { error } when another change has to be undone first.
export function undoChange(original, draft, { type, action, id, before }) {
  if (type === "order") {
    const position = new Map(original.categories.map((category, index) => [category.id, index]));
    const rank = category => position.get(category.id) ?? Infinity;
    return { data: { ...draft, categories: draft.categories.toSorted((a, b) => (rank(a) === rank(b) ? 0 : rank(a) - rank(b))) } };
  }

  if (type === "resource") {
    if (action === "added") return { data: { ...draft, resources: draft.resources.filter(item => item.id !== id) } };
    if (!draft.categories.some(category => category.id === before.categoryId)) {
      const name = original.categories.find(category => category.id === before.categoryId)?.name;
      return { error: `Undo the deletion of the category “${name}” first.` };
    }
    const resources = action === "deleted" ? reinsert(draft.resources, original.resources, before) : upsert(draft.resources, before);
    return { data: { ...draft, resources } };
  }

  if (action === "added") {
    if (draft.resources.some(item => item.categoryId === id)) return { error: "This category has resources in it. Move them to another category first." };
    return { data: { ...draft, categories: draft.categories.filter(category => category.id !== id) } };
  }
  if (action === "edited") {
    const { aliases } = draft.categories.find(category => category.id === id);
    return { data: { ...draft, categories: upsert(draft.categories, { ...before, aliases }) } };
  }
  // Take back the names a merge gave to another category.
  const returned = new Set([before.id, before.name, ...before.aliases]);
  const categories = draft.categories.map(category => {
    const own = original.categories.find(old => old.id === category.id)?.aliases ?? [];
    return { ...category, aliases: category.aliases.filter(alias => own.includes(alias) || !returned.has(alias)) };
  });
  return { data: { ...draft, categories: reinsert(categories, original.categories, before) } };
}
