export type ThemeName = "light" | "dark"

const THEME_KEY = "my-money-theme"

export function storedTheme(): ThemeName {
  try {
    const value = localStorage.getItem(THEME_KEY)
    if (value === "light" || value === "dark") return value
  } catch {
    /* Storage can be blocked in a private window. */
  }
  return "dark"
}

export function rememberTheme(theme: ThemeName) {
  try {
    localStorage.setItem(THEME_KEY, theme)
  } catch {
    /* Storage can be blocked in a private window. */
  }
}
