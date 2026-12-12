(() => {
  try {
    const raw = localStorage.getItem("translation-studio-settings-v1");
    const settings = raw ? JSON.parse(raw) : {};
    const mode = settings.theme || "auto";
    const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    const dark = mode === "dark" || (mode === "auto" && prefersDark);
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    document.documentElement.style.colorScheme = dark ? "dark" : "light";
  } catch {
    document.documentElement.dataset.theme = "light";
  }
})();
