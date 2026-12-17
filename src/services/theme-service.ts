import type { Settings } from "../domain/settings";

export type ResolvedTheme = "dark" | "light";

export function resolveTheme(theme: Settings["theme"], systemDark: boolean): ResolvedTheme {
  return theme === "system" ? (systemDark ? "dark" : "light") : theme;
}

/** Converts #rrggbb to "r g b" so CSS can build translucent variants. */
export function hexToRgbTriplet(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  return `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`;
}

/** Applies appearance settings to <html> as data attributes / CSS variables. */
export function applyAppearance(settings: Settings, root = document.documentElement): ResolvedTheme {
  const systemDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  const theme = resolveTheme(settings.theme, systemDark);
  root.dataset.theme = theme;
  root.style.setProperty("--accent-rgb", hexToRgbTriplet(settings.accent));
  root.style.setProperty("--editor-font", `"${settings.editorFontFamily}", "Cascadia Code", Consolas, monospace`);
  root.style.setProperty("--editor-size", `${settings.editorFontSize}px`);
  root.style.setProperty("--md-width", `${settings.markdownWidth}px`);
  root.dataset.mdFont = settings.markdownFont;
  root.dataset.pdfInvert = String(settings.pdfDarkMode && theme === "dark");
  root.dataset.statusbar = String(settings.showStatusBar);
  return theme;
}
