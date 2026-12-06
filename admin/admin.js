import { acceptInvite, getUser, handleAuthCallback, login, logout, refreshSession, requestPasswordRecovery, updateUser } from "./identity.js";

const $ = id => document.getElementById(id);
const views = ["loading", "login", "forgot", "password", "home"];
let inviteToken = null;

const setStatus = message => { $("status").textContent = message; };
const setError = message => { $("error").textContent = message; };

// Show one view and move focus to its heading, so screen readers announce it.
function show(name, { focus = true } = {}) {
    views.forEach(view => { $(`view-${view}`).hidden = view !== name; });
    const heading = $(`view-${name}`).querySelector("h1");
    document.title = name === "loading" ? "Webaide admin" : `${heading.textContent} - Webaide admin`;
    if (focus) heading.focus();
}

// The login library keeps the server's status code on the original error.
const statusOf = error => error.status ?? error.cause?.status;

function explain(error) {
    const status = statusOf(error);
    if (status === 404) return "Login is not set up for this site yet. Turn on Identity in Netlify.";
    if (status === 400 || status === 401) return "That email and password did not match an account.";
    return "Something went wrong. Check your connection and try again.";
}

// Run a form's action once at a time and report any problem.
function onSubmit(formId, action, describeError = explain) {
    $(formId).addEventListener("submit", async event => {
        event.preventDefault();
        const button = event.target.querySelector("button[type=submit]");
        if (button.getAttribute("aria-disabled") === "true") return;
        button.setAttribute("aria-disabled", "true");
        setError("");
        setStatus("Please wait…");
        try {
            await action();
        } catch (error) {
            setStatus("");
            setError(describeError(error));
        } finally {
            button.removeAttribute("aria-disabled");
        }
    });
}

async function showHome(user) {
    $("user-email").textContent = user.email;
    $("summary").hidden = true;
    show("home");
    setStatus("Loading resources…");
    try {
        await refreshSession();
        const response = await fetch("/api/admin/resources");
        const data = await response.json();
        if (response.status === 401) {
            await logout().catch(() => {});
            show("login");
            setStatus("");
            setError("Your login has expired. Please log in again.");
            return;
        }
        if (!response.ok) throw new Error(data.message);

        const counts = new Map();
        data.resources.forEach(item => counts.set(item.categoryId, (counts.get(item.categoryId) || 0) + 1));
        $("category-rows").replaceChildren(...data.categories.map(category => {
            const row = document.createElement("tr");
            const name = document.createElement("th");
            name.scope = "row";
            name.textContent = category.name;
            const count = document.createElement("td");
            count.textContent = counts.get(category.id) || 0;
            row.append(name, count);
            return row;
        }));
        $("totals").textContent = `${data.resources.length} resources in ${data.categories.length} categories.`;
        $("save-note").textContent = data.canSave ? "" : "This is a preview site. Changes made here are never saved.";
        $("summary").hidden = false;
        setStatus("Resources loaded.");
    } catch (error) {
        setStatus("");
        setError(error instanceof SyntaxError || error instanceof TypeError || !error.message
            ? "The resources could not be loaded. Please try again."
            : error.message);
    }
}

onSubmit("login-form", async () => {
    const user = await login($("login-email").value, $("login-password").value);
    $("login-form").reset();
    await showHome(user);
});

onSubmit("forgot-form", async () => {
    try {
        await requestPasswordRecovery($("forgot-email").value);
    } catch (error) {
        // Give the same answer whether or not the account exists.
        if (![400, 404, 422].includes(statusOf(error))) throw error;
    }
    show("login");
    setStatus("If that email has an account, a reset link is on its way.");
});

onSubmit("password-form", async () => {
    const password = $("new-password").value;
    let user;
    if (inviteToken) {
        // acceptInvite() does not set the cookie our server checks, so log in as well.
        const { email } = await acceptInvite(inviteToken, password);
        inviteToken = null;
        user = await login(email, password);
    } else {
        user = await updateUser({ password });
    }
    $("password-form").reset();
    await showHome(user);
}, error => statusOf(error) ? "That link has expired or was already used. Ask for a new one." : explain(error));

$("show-forgot").addEventListener("click", () => { setError(""); setStatus(""); show("forgot"); });
$("show-login").addEventListener("click", () => { setError(""); setStatus(""); show("login"); });
$("logout").addEventListener("click", async () => {
    setError("");
    try {
        await logout();
        show("login");
        setStatus("You are logged out.");
    } catch {
        setError("Logging out did not work. Please try again.");
    }
});

async function start() {
    try {
        const callback = await handleAuthCallback();
        if (callback?.type === "invite") {
            inviteToken = callback.token;
            return show("password");
        }
        if (callback?.type === "recovery") return show("password");
    } catch {
        history.replaceState(null, "", location.pathname);
        show("login");
        return setError("That link has expired or was already used. Ask for a new one.");
    }
    const user = await getUser().catch(() => null);
    if (user) await showHome(user);
    else show("login", { focus: false });
}

start();
