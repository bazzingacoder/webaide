import { refreshSession } from "./identity.js";
import { $, confirmAction, el, plural, setError, setStatus, show } from "./ui.js";
import { ICONS, checkData } from "../lib/resource-rules.mjs";
import { deleteCategory, listChanges, mergeCategory, moveCategory, moveResources, newCategoryId, undoChange, upsert } from "../lib/draft.mjs";

const VIEWS = ["resources", "categories", "review"];
const FIELD_NAMES = { "Resource Text": "Title", URL: "Web address", categoryId: "Category", Description: "Description", name: "Name", icon: "Icon", color: "Card glow color" };

let original = null; // what is published
let draft = null; // what is being edited
let versions = null;
let changes = [];
let publishing = false;
const selected = new Set();

//================================================================
// Loading and saving
//================================================================
async function request(options) {
    await refreshSession().catch(() => {});
    let response, body;
    try {
        response = await fetch("/api/admin/resources", options);
        body = await response.json();
    } catch {
        throw Object.assign(new Error("The server could not be reached. Check your connection and try again."), { status: 0 });
    }
    if (!response.ok) throw Object.assign(new Error(body.message), { status: response.status, errors: body.errors });
    return body;
}

function useData(data) {
    original = { resources: data.resources, categories: data.categories };
    draft = original;
    versions = data.versions;
    selected.clear();
}

async function load() {
    const data = await request();
    useData(data);
    $("save-note").hidden = data.canSave;
}

export async function openEditor() {
    await load();
    $("admin-nav").hidden = false;
    $("resource-search").value = "";
    $("resource-filter").value = "";
    render();
    route();
    setStatus(`${plural(draft.resources.length, "resource")} loaded.`);
}

export function closeEditor() {
    original = draft = versions = null;
    changes = [];
    selected.clear();
    $("admin-nav").hidden = true;
    ["resource-rows", "category-rows", "change-list"].forEach(id => $(id).replaceChildren());
    history.replaceState(null, "", location.pathname);
}

export async function confirmLeaving() {
    return !changes.length || confirmAction({
        title: "Log out without publishing?",
        text: `You have ${plural(changes.length, "unpublished change")}. Logging out discards ${changes.length === 1 ? "it" : "them"}.`,
        yes: "Discard and log out",
    });
}

window.addEventListener("beforeunload", event => { if (changes.length) event.preventDefault(); });

function route({ focus = true } = {}) {
    if (!draft) return;
    const name = VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : "resources";
    document.querySelectorAll("#admin-nav a").forEach(link => {
        if (link.hash === `#${name}`) link.setAttribute("aria-current", "page");
        else link.removeAttribute("aria-current");
    });
    setError("");
    showPublished(false);
    show(name, { focus });
}
window.addEventListener("hashchange", () => { setStatus(""); route(); });

// Apply an edit, redraw, then put focus somewhere sensible and say what happened.
function update(next, message, focusKeys = []) {
    draft = next;
    setError("");
    showPublished(false);
    render();
    const target = focusKeys.map(key => document.querySelector(`[data-key="${CSS.escape(key)}"]:not(:disabled)`)).find(Boolean);
    (target || document.querySelector("main > section:not([hidden]) h1")).focus();
    setStatus(message);
}

//================================================================
// Drawing the screens
//================================================================
const categoryName = (id, data = draft) => data.categories.find(category => category.id === id)?.name ?? "Deleted category";
const countIn = id => draft.resources.filter(item => item.categoryId === id).length;
const changeLabel = (type, id) => {
    const change = changes.find(item => item.type === type && item.id === id);
    return change ? { added: "New", edited: "Edited" }[change.action] : "";
};
const option = (value, text) => el("option", { value }, text);

function fillCategories(select, { first, except } = {}) {
    const value = select.value;
    select.replaceChildren(
        ...(first ? [option("", first)] : []),
        ...draft.categories.filter(category => category.id !== except).map(category => option(category.id, category.name))
    );
    select.value = value;
    if (select.selectedIndex < 0) select.selectedIndex = 0;
}

function render() {
    changes = listChanges(original, draft);
    $("change-count").textContent = `(${plural(changes.length, "change")})`;
    fillCategories($("resource-filter"), { first: "All categories" });
    fillCategories($("move-target"), { first: "Choose a category" });
    renderResources();
    renderCategories();
    renderReview();
}

function shownResources() {
    const query = $("resource-search").value.trim().toLowerCase();
    const category = $("resource-filter").value;
    return draft.resources.filter(item =>
        (!category || item.categoryId === category) &&
        (!query || [item["Resource Text"], item.URL, item.Description].some(value => value.toLowerCase().includes(query)))
    );
}

function renderResources() {
    const shown = shownResources();
    // Only resources on screen can be selected, so nothing hidden gets moved.
    const shownIds = new Set(shown.map(item => item.id));
    [...selected].forEach(id => { if (!shownIds.has(id)) selected.delete(id); });

    $("resource-count").textContent = `Showing ${shown.length} of ${plural(draft.resources.length, "resource")}.`;
    $("resource-rows").replaceChildren(...shown.map(item => {
        const title = item["Resource Text"];
        const checkbox = el("input", { type: "checkbox", "aria-label": `Select ${title}`, "data-id": item.id });
        checkbox.checked = selected.has(item.id);
        return el("tr", {},
            el("td", {}, checkbox),
            el("th", { scope: "row" }, title, el("span", { class: "address" }, item.URL)),
            el("td", {}, categoryName(item.categoryId)),
            el("td", {}, changeLabel("resource", item.id)),
            el("td", {}, el("div", { class: "actions" },
                el("button", { type: "button", class: "secondary", "aria-label": `Edit ${title}`, "data-key": `edit-${item.id}`, onclick: () => editResource(item) }, "Edit"),
                el("button", { type: "button", class: "secondary", "aria-label": `Delete ${title}`, "data-key": `delete-${item.id}`, onclick: () => deleteResource(item) }, "Delete")
            ))
        );
    }));
    renderSelection(shown.length);
}

function renderSelection(shownCount = shownResources().length) {
    $("selected-count").textContent = `${selected.size} selected`;
    $("select-all").checked = shownCount > 0 && selected.size === shownCount;
    $("select-all").indeterminate = selected.size > 0 && selected.size < shownCount;
}

function renderCategories() {
    const last = draft.categories.length - 1;
    $("category-rows").replaceChildren(...draft.categories.map((category, index) => {
        const { id, name } = category;
        const count = countIn(id);
        const button = (key, text, label, onclick, disabled = false) =>
            el("button", { type: "button", class: "secondary", "aria-label": label, "data-key": `${key}-${id}`, onclick, disabled }, text);
        const swatch = el("span", { class: "swatch" });
        swatch.style.backgroundColor = category.color;
        return el("tr", {},
            el("th", { scope: "row" }, swatch, name),
            el("td", {}, String(count)),
            el("td", {}, changeLabel("category", id)),
            el("td", {}, el("div", { class: "actions" },
                button("edit", "Edit", `Edit ${name}`, () => editCategory(category)),
                button("up", "Move up", `Move up: ${name}`, () => reorder(category, -1), index === 0),
                button("down", "Move down", `Move down: ${name}`, () => reorder(category, 1), index === last),
                count > 0
                    ? button("remove", "Merge", `Merge ${name} into another category`, () => openMerge(category), last === 0)
                    : button("remove", "Delete", `Delete ${name}`, () => removeCategory(category), last === 0)
            ))
        );
    }));
}

function describe(change) {
    const { type, action, before, after } = change;
    if (type === "order") return { title: "Category order changed", details: [draft.categories.map(category => category.name).join("; ")] };
    const item = after || before;
    const name = type === "resource" ? item["Resource Text"] : item.name;
    const verb = { added: "Added", edited: "Edited", deleted: "Deleted" }[action];
    const value = (field, record, data) => (field === "categoryId" ? categoryName(record[field], data) : record[field]) || "(empty)";
    const fields = Object.keys(FIELD_NAMES).filter(field => field in item);
    const details = {
        added: () => fields.filter(field => after[field] && field !== "Resource Text" && field !== "name").map(field => `${FIELD_NAMES[field]}: ${value(field, after, draft)}`),
        edited: () => fields.filter(field => before[field] !== after[field]).map(field => `${FIELD_NAMES[field]}: “${value(field, before, original)}” becomes “${value(field, after, draft)}”`),
        deleted: () => (type === "resource" ? [before.URL] : []),
    }[action]();
    return { title: `${verb} ${type}: ${name}`, details };
}

function renderReview() {
    $("review-summary").textContent = changes.length
        ? `You have ${plural(changes.length, "unpublished change")}. The website updates a minute or two after you publish.`
        : "There are no changes to publish.";
    $("publish-actions").hidden = !changes.length;
    $("change-list").replaceChildren(...changes.map((change, index) => {
        const { title, details } = describe(change);
        return el("li", {},
            el("h2", {}, title),
            ...details.map(text => el("p", {}, text)),
            el("button", { type: "button", class: "secondary", "aria-label": `Undo: ${title}`, "data-key": `undo-${index}`, onclick: () => undo(change, index, title) }, "Undo")
        );
    }));
}

//================================================================
// Forms
//================================================================
function showFieldErrors(form, errors) {
    let first = null;
    form.querySelectorAll("[data-field]").forEach(input => {
        const message = errors.find(error => error.field === input.dataset.field)?.message ?? "";
        $(`${input.id}-error`).textContent = message;
        if (message) input.setAttribute("aria-invalid", "true");
        else input.removeAttribute("aria-invalid");
        if (message) first ??= input;
    });
    first?.focus();
}

const readForm = form => Object.fromEntries([...form.querySelectorAll("[data-field]")].map(input => [input.dataset.field, input.value.trim()]));

// Open a form for one record. "save" returns a list of problems, or nothing when done.
function openForm(name, { title, values, save }) {
    const dialog = $(`${name}-dialog`);
    const form = $(`${name}-form`);
    $(`${name}-dialog-title`).textContent = title;
    form.querySelectorAll("[data-field]").forEach(input => { input.value = values[input.dataset.field]; });
    showFieldErrors(form, []);
    form.onsubmit = event => {
        event.preventDefault();
        const errors = save(readForm(form));
        if (errors?.length) showFieldErrors(form, errors);
    };
    dialog.showModal();
    form.querySelector("[data-field]").focus();
}

const errorsFor = (data, id) => (checkData(data).errors ?? []).filter(error => error.id === id);

function editResource(existing) {
    let acceptedAddress = existing?.URL;
    fillCategories($("field-category"), { first: "Choose a category" });
    openForm("resource", {
        title: existing ? "Edit resource" : "Add resource",
        values: existing ?? { "Resource Text": "", URL: "", categoryId: $("resource-filter").value, Description: "" },
        save: values => {
            const id = existing?.id ?? `r-${crypto.randomUUID()}`;
            const item = { id, categoryId: values.categoryId, "Resource Text": values["Resource Text"], URL: values.URL, Description: values.Description };
            const next = { ...draft, resources: upsert(draft.resources, item) };
            const errors = errorsFor(next, id);
            if (errors.length) return errors;

            const address = url => url.replace(/\/$/, "").toLowerCase();
            const twin = draft.resources.find(other => other.id !== id && address(other.URL) === address(item.URL));
            if (twin && acceptedAddress !== item.URL) {
                acceptedAddress = item.URL;
                return [{ field: "URL", message: `“${twin["Resource Text"]}” already uses this address. To keep both, save again.` }];
            }
            $("resource-dialog").close();
            update(next, `${existing ? "Updated" : "Added"} ${item["Resource Text"]} in your draft. Not live until you publish.`, [`edit-${id}`]);
        },
    });
}

function editCategory(existing) {
    $("field-icon").replaceChildren(...ICONS.map(icon => option(icon, icon.replace("-", " "))));
    openForm("category", {
        title: existing ? "Edit category" : "Add category",
        values: existing ?? { name: "", icon: ICONS[0], color: "#6366f1" },
        save: values => {
            const id = existing?.id ?? newCategoryId(values.name, [...original.categories, ...draft.categories]);
            const item = { id, name: values.name, icon: values.icon, color: values.color, aliases: existing?.aliases ?? [] };
            const next = { ...draft, categories: upsert(draft.categories, item) };
            // A repeated name is reported on whichever category comes second.
            const errors = errorsFor(next, id);
            if (!errors.length && draft.categories.some(other => other.id !== id && other.name.toLowerCase() === item.name.toLowerCase())) {
                errors.push({ field: "name", message: "Another category already has this name." });
            }
            if (errors.length) return errors;
            $("category-dialog").close();
            update(next, `${existing ? "Updated" : "Added"} ${item.name} in your draft. Not live until you publish.`, [`edit-${id}`]);
        },
    });
}

function openMerge(category) {
    $("merge-dialog-title").textContent = `Merge ${category.name}`;
    $("merge-text").textContent = `This moves ${plural(countIn(category.id), "resource")} and removes the category from your draft. Links shared for it will lead to the new category.`;
    fillCategories($("merge-target"), { except: category.id });
    $("merge-form").onsubmit = event => {
        event.preventDefault();
        const target = $("merge-target").value;
        $("merge-dialog").close();
        update(mergeCategory(draft, category.id, target), `Merged ${category.name} into ${categoryName(target)} in your draft. Not live until you publish.`, [`edit-${target}`]);
    };
    $("merge-dialog").showModal();
}

//================================================================
// Other actions
//================================================================
function deleteResource(item) {
    const shown = shownResources();
    const index = shown.findIndex(other => other.id === item.id);
    const neighbour = shown[index + 1] ?? shown[index - 1];
    update(
        { ...draft, resources: draft.resources.filter(other => other.id !== item.id) },
        `Deleted ${item["Resource Text"]} from your draft. Not live until you publish. You can undo this under Review and publish.`,
        neighbour ? [`delete-${neighbour.id}`] : []
    );
}

function removeCategory(category) {
    update(deleteCategory(draft, category.id), `Deleted ${category.name} from your draft. Not live until you publish.`);
}

function reorder(category, offset) {
    const next = moveCategory(draft, category.id, offset);
    const position = next.categories.findIndex(item => item.id === category.id) + 1;
    const keys = [`up-${category.id}`, `down-${category.id}`];
    update(next, `${category.name} is now ${position} of ${next.categories.length}.`, offset < 0 ? keys : keys.reverse());
}

function undo(change, index, title) {
    const result = undoChange(original, draft, change);
    if (result.error) {
        setStatus("");
        setError(result.error);
        return;
    }
    update(result.data, `Undone: ${title}.`, [`undo-${index}`, `undo-${index - 1}`]);
}

// The success message stays until the next edit or a move to another screen.
function showPublished(visible) {
    $("published").hidden = !visible;
    $("review-summary").hidden = visible;
}

async function publish() {
    if (publishing) return;
    publishing = true;
    $("publish").setAttribute("aria-disabled", "true");
    // Nothing can be edited while a save is on its way.
    $("admin-nav").inert = $("change-list").inert = $("discard").inert = true;
    setError("");
    setStatus("Publishing…");
    try {
        const result = await request({
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...draft, versions }),
        });
        if (!result.saved) {
            setStatus(`${result.message} Your changes passed every check.`);
            return;
        }
        const count = changes.length;
        useData(result);
        render();
        // Focus the message itself, so it is seen and read out straight away.
        setStatus("");
        $("published-text").textContent = `Success. ${plural(count, "change was", "changes were")} saved. The website will update in a minute or two.`;
        showPublished(true);
        $("published-title").focus();
    } catch (error) {
        setStatus("");
        if (error.status === 401) setError("Your login has expired. Your changes are still here. Open this page in a new tab, log in there, then come back and publish again.");
        else if (error.status === 409) setError("The published resources changed since you opened this page, so nothing was saved. Note down your changes below, then choose Discard all changes to load the latest version.");
        else if (error.status === 0) setError("The server did not answer, so your changes may or may not have been published. Check the website in a few minutes before trying again.");
        else setError([error.message, ...(error.errors ?? []).map(item => item.message)].join(" "));
    } finally {
        publishing = false;
        $("publish").removeAttribute("aria-disabled");
        $("admin-nav").inert = $("change-list").inert = $("discard").inert = false;
    }
}

async function discard() {
    const yes = await confirmAction({
        title: "Discard all changes?",
        text: `This removes ${plural(changes.length, "unpublished change")} and loads the latest published version. It cannot be undone.`,
        yes: "Discard changes",
    });
    if (!yes) return;
    try {
        await load();
        update(draft, "Changes discarded. You have the latest published version.");
    } catch (error) {
        setError(error.message);
    }
}

//================================================================
// Events
//================================================================
$("add-resource").addEventListener("click", () => editResource());
$("add-category").addEventListener("click", () => editCategory());
$("publish").addEventListener("click", publish);
$("discard").addEventListener("click", discard);

function filterChanged() {
    renderResources();
    // Wait for a pause in typing before announcing the count.
    setStatus($("resource-count").textContent, 600);
}
$("resource-search").addEventListener("input", filterChanged);
$("resource-filter").addEventListener("change", filterChanged);

$("resource-rows").addEventListener("change", event => {
    const { id } = event.target.dataset;
    if (!id) return;
    if (event.target.checked) selected.add(id);
    else selected.delete(id);
    renderSelection();
});
$("select-all").addEventListener("change", event => {
    selected.clear();
    if (event.target.checked) shownResources().forEach(item => selected.add(item.id));
    $("resource-rows").querySelectorAll("input[type=checkbox]").forEach(box => { box.checked = event.target.checked; });
    renderSelection();
    setStatus(`${selected.size} selected.`);
});
$("move-form").addEventListener("submit", event => {
    event.preventDefault();
    const target = $("move-target").value;
    if (!selected.size || !target) {
        setStatus("");
        setError(selected.size ? "Choose a category to move the selected resources to." : "Select at least one resource to move.");
        return;
    }
    const ids = [...selected];
    selected.clear();
    $("move-target").value = "";
    update(moveResources(draft, ids, target), `Moved ${plural(ids.length, "resource")} to ${categoryName(target)} in your draft. Not live until you publish.`);
});
