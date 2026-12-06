// The rules every saved resource and category must meet.
export const ICONS = ["globe", "monitor", "book", "check-badge", "nodes", "certificate", "list", "people"];

const LIMITS = { title: 200, url: 2000, description: 1000, name: 100 };

const isObject = value => typeof value === "object" && value !== null && !Array.isArray(value);
const text = value => (typeof value === "string" ? value.trim() : "");

export function isWebURL(value) {
  try {
    return ["http:", "https:"].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

// Two addresses with the same key lead to the same page. Ignores http/https,
// "www.", a final slash and tracking codes.
export function addressKey(value) {
  if (!isWebURL(value)) return value;
  const url = new URL(value);
  for (const name of [...url.searchParams.keys()]) {
    if (/^(utm_\w+|fbclid|gclid)$/i.test(name)) url.searchParams.delete(name);
  }
  return url.host.replace(/^www\./, "") + url.pathname.replace(/\/+$/, "") + url.search + url.hash;
}

// Returns cleaned copies holding only the known fields, plus a list of
// problems. Each problem names the record and field so a form can point to it.
export function checkData(input) {
  const errors = [];
  const add = (type, id, field, message) => errors.push({ type, id, field, message });

  if (!isObject(input) || !Array.isArray(input.resources) || !Array.isArray(input.categories)) {
    return { errors: [{ type: "data", message: "The resource list or category list is missing." }] };
  }
  if (![...input.resources, ...input.categories].every(isObject)) {
    return { errors: [{ type: "data", message: "The resource list or category list is damaged." }] };
  }
  if (input.resources.length === 0 || input.categories.length === 0) {
    return { errors: [{ type: "data", message: "The resource list and category list cannot be empty." }] };
  }

  const categories = input.categories.map(item => ({
    id: text(item.id),
    name: text(item.name),
    icon: text(item.icon),
    color: text(item.color).toLowerCase(),
    aliases: Array.isArray(item.aliases) ? [...new Set(item.aliases.map(text).filter(Boolean))] : [],
  }));
  const categoryIds = new Set();
  const categoryNames = new Set();
  for (const { id, name, icon, color } of categories) {
    if (!/^[a-z0-9-]{1,60}$/.test(id) || categoryIds.has(id)) add("category", id, "id", "This category has a missing or repeated ID.");
    if (!name) add("category", id, "name", "Enter a category name.");
    else if (name.length > LIMITS.name) add("category", id, "name", `Keep the name under ${LIMITS.name} characters.`);
    else if (categoryNames.has(name.toLowerCase())) add("category", id, "name", "Another category already has this name.");
    if (!ICONS.includes(icon)) add("category", id, "icon", "Choose an icon from the list.");
    if (!/^#[0-9a-f]{6}$/.test(color)) add("category", id, "color", "Choose a color.");
    categoryIds.add(id);
    categoryNames.add(name.toLowerCase());
  }

  const resources = input.resources.map(item => ({
    id: text(item.id),
    categoryId: text(item.categoryId),
    "Resource Text": text(item["Resource Text"]),
    URL: text(item.URL),
    Description: text(item.Description),
  }));
  const resourceIds = new Set();
  for (const item of resources) {
    const title = item["Resource Text"];
    if (!/^r-[a-z0-9-]{1,60}$/.test(item.id) || resourceIds.has(item.id)) add("resource", item.id, "id", "This resource has a missing or repeated ID.");
    if (!categoryIds.has(item.categoryId)) add("resource", item.id, "categoryId", "Choose a category.");
    if (!title) add("resource", item.id, "Resource Text", "Enter a title.");
    else if (title.length > LIMITS.title) add("resource", item.id, "Resource Text", `Keep the title under ${LIMITS.title} characters.`);
    if (!isWebURL(item.URL) || item.URL.length > LIMITS.url) add("resource", item.id, "URL", "Enter a full web address starting with https://.");
    if (item.Description.length > LIMITS.description) add("resource", item.id, "Description", `Keep the description under ${LIMITS.description} characters.`);
    resourceIds.add(item.id);
  }

  return { errors, resources, categories };
}
