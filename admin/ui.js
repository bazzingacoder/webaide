// Small helpers shared by the login and editing screens.
export const $ = id => document.getElementById(id);

let statusTimer;
// Messages share one timer, so a delayed message never replaces a newer one.
export function setStatus(message, delay = 50) {
    clearTimeout(statusTimer);
    // Clear first, so repeating the same message is still announced.
    $("status").textContent = "";
    if (message) statusTimer = setTimeout(() => { $("status").textContent = message; }, delay);
}

export function setError(message) {
    $("error").textContent = message;
}

// Show one view and move focus to its heading, so screen readers announce it.
export function show(name, { focus = true } = {}) {
    document.querySelectorAll("main > section").forEach(section => { section.hidden = section.id !== `view-${name}`; });
    const heading = $(`view-${name}`).querySelector("h1");
    document.title = `${heading.textContent} - Webaide admin`;
    if (focus) heading.focus();
}

// Build an element. Text always goes in as text, never as HTML.
export function el(tag, attributes = {}, ...children) {
    const element = document.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) {
        if (name === "onclick") element.addEventListener("click", value);
        else if (value === true) element.setAttribute(name, "");
        else if (value !== false && value != null) element.setAttribute(name, value);
    }
    element.append(...children.filter(child => child != null));
    return element;
}

export const plural = (count, word, words = `${word}s`) => `${count} ${count === 1 ? word : words}`;

document.querySelectorAll("dialog [data-close]").forEach(button => {
    button.addEventListener("click", () => button.closest("dialog").close());
});

// Ask a yes or no question. Cancel and Escape both mean no.
export function confirmAction({ title, text, yes }) {
    const dialog = $("confirm-dialog");
    $("confirm-title").textContent = title;
    $("confirm-text").textContent = text;
    $("confirm-yes").textContent = yes;
    return new Promise(resolve => {
        let answer = false;
        $("confirm-yes").onclick = () => { answer = true; dialog.close(); };
        dialog.addEventListener("close", () => resolve(answer), { once: true });
        dialog.showModal();
    });
}
