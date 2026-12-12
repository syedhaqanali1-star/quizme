export type ThemeMode = "light" | "dark" | "system";

const THEME_STORAGE_KEY = "quizme_theme";

export function readThemePreference(): ThemeMode {
  const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
  return stored === "light" || stored === "dark" || stored === "system" ? stored : "system";
}
