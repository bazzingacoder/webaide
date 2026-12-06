import { acceptInvite, getUser, handleAuthCallback, login, logout, refreshSession, requestPasswordRecovery, updateUser } from "./identity.js";
import { $, setError, setStatus, show } from "./ui.js";
import { closeEditor, confirmLeaving, openEditor } from "./editor.js";

let inviteToken = null;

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

// Read the data and open the editing screens.
async function showEditor() {
    setStatus("Loading resources…");
    try {
        await openEditor();
        $("logout").hidden = false;
    } catch (error) {
        setStatus("");
        if (error.status === 401) {
            await logout().catch(() => {});
            show("login");
            setError("Your login has expired. Please log in again.");
            return;
        }
        $("logout").hidden = false;
        show("failed");
        setError(error.message);
    }
}

onSubmit("login-form", async () => {
    await login($("login-email").value, $("login-password").value);
    $("login-form").reset();
    await showEditor();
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
    if (inviteToken) {
        // acceptInvite() does not set the cookie our server checks, so log in as well.
        const { email } = await acceptInvite(inviteToken, password);
        inviteToken = null;
        await login(email, password);
    } else {
        await updateUser({ password });
    }
    $("password-form").reset();
    await showEditor();
}, error => statusOf(error) ? "That link has expired or was already used. Ask for a new one." : explain(error));

$("show-forgot").addEventListener("click", () => { setError(""); setStatus(""); show("forgot"); });
$("show-login").addEventListener("click", () => { setError(""); setStatus(""); show("login"); });
$("retry").addEventListener("click", () => { setError(""); showEditor(); });
$("logout").addEventListener("click", async () => {
    setError("");
    if (!(await confirmLeaving())) return;
    try {
        await logout();
        closeEditor();
        $("logout").hidden = true;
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
    if (user) await showEditor();
    else show("login", { focus: false });
}

start();
