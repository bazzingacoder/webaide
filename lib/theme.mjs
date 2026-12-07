// The light and dark theme button, used on every public page. A short script in
// each page's head applies the saved theme before the page is drawn.
export function setUpTheme(button, announce) {
  const root = document.documentElement;
  const show = () => {
    const isDark = root.classList.contains("dark");
    button.setAttribute("aria-label", isDark ? "Switch to light theme" : "Switch to dark theme");
    button.querySelectorAll("[data-theme-icon]").forEach(icon => {
      icon.classList.toggle("hidden", icon.dataset.themeIcon !== (isDark ? "dark" : "light"));
    });
  };
  show();
  button.addEventListener("click", () => {
    const theme = root.classList.toggle("dark") ? "dark" : "light";
    localStorage.setItem("theme", theme);
    show();
    announce(`${theme === "dark" ? "Dark" : "Light"} theme on.`);
  });
}
