/**
 * Settings model. The UI for the settings page is generated from SETTING_DEFS,
 * so adding a setting means adding one field + one descriptor.
 */

export interface Settings {
  theme: "dark" | "light" | "system";
  accent: string;
  uiScale: number;
  editorFontFamily: string;
  editorFontSize: number;
  tabSize: number;
  lineWrap: boolean;
  lineNumbers: boolean;
  spellcheck: boolean;
  markdownDefaultMode: "preview" | "split" | "source";
  markdownFont: "sans" | "serif";
  markdownWidth: number;
  autoSave: boolean;
  watchExternalChanges: boolean;
  restoreSession: boolean;
  pdfDefaultZoom: "fit-width" | "fit-page" | "100";
  pdfDarkMode: boolean;
  pdfAuthorName: string;
  showStatusBar: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  theme: "dark",
  accent: "#f97316",
  uiScale: 100,
  editorFontFamily: "Cascadia Code",
  editorFontSize: 14,
  tabSize: 2,
  lineWrap: true,
  lineNumbers: true,
  spellcheck: false,
  markdownDefaultMode: "preview",
  markdownFont: "sans",
  markdownWidth: 860,
  autoSave: false,
  watchExternalChanges: true,
  restoreSession: true,
  pdfDefaultZoom: "fit-width",
  pdfDarkMode: false,
  pdfAuthorName: "",
  showStatusBar: true,
};

export type SettingDef = {
  key: keyof Settings;
  label: string;
  description?: string;
  group: string;
} & (
  | { type: "select"; options: { value: string; label: string }[] }
  | { type: "toggle" }
  | { type: "number"; min: number; max: number; step: number; unit?: string }
  | { type: "color"; presets: string[] }
  | { type: "text"; placeholder?: string }
);

const opt = (value: string, label = value) => ({ value, label });

export const SETTING_DEFS: SettingDef[] = [
  { key: "theme", group: "Appearance", label: "Theme", type: "select", options: [opt("dark", "Dark"), opt("light", "Light"), opt("system", "Follow system")] },
  { key: "accent", group: "Appearance", label: "Accent color", type: "color", presets: ["#f97316", "#ef4444", "#ec4899", "#8b5cf6", "#3b82f6", "#06b6d4", "#10b981", "#eab308"] },
  { key: "uiScale", group: "Appearance", label: "Interface zoom", description: "Scales the whole interface.", type: "number", min: 80, max: 140, step: 5, unit: "%" },
  { key: "showStatusBar", group: "Appearance", label: "Show status bar", type: "toggle" },

  { key: "editorFontFamily", group: "Editor", label: "Editor font", type: "select", options: [opt("Cascadia Code"), opt("Consolas"), opt("Courier New"), opt("JetBrains Mono"), opt("Fira Code"), opt("monospace", "System monospace")] },
  { key: "editorFontSize", group: "Editor", label: "Font size", type: "number", min: 10, max: 28, step: 1, unit: "px" },
  { key: "tabSize", group: "Editor", label: "Tab size", type: "select", options: [opt("2"), opt("4"), opt("8")] },
  { key: "lineWrap", group: "Editor", label: "Wrap long lines", type: "toggle" },
  { key: "lineNumbers", group: "Editor", label: "Line numbers", type: "toggle" },
  { key: "spellcheck", group: "Editor", label: "Spell check", description: "Uses the system spell checker while typing.", type: "toggle" },

  { key: "markdownDefaultMode", group: "Markdown", label: "Default view", type: "select", options: [opt("preview", "Preview"), opt("split", "Split (code + preview)"), opt("source", "Code")] },
  { key: "markdownFont", group: "Markdown", label: "Preview font", type: "select", options: [opt("sans", "Sans-serif"), opt("serif", "Serif")] },
  { key: "markdownWidth", group: "Markdown", label: "Preview width", type: "number", min: 520, max: 1400, step: 20, unit: "px" },

  { key: "pdfDefaultZoom", group: "PDF", label: "Default zoom", type: "select", options: [opt("fit-width", "Fit width"), opt("fit-page", "Fit page"), opt("100", "100%")] },
  { key: "pdfDarkMode", group: "PDF", label: "Invert PDF colors in dark theme", description: "Easier on the eyes at night. Does not change the file.", type: "toggle" },
  { key: "pdfAuthorName", group: "PDF", label: "Annotation author", description: "Reserved for annotation metadata.", type: "text", placeholder: "Your name" },

  { key: "autoSave", group: "Files", label: "Auto-save text files", description: "Saves Markdown/code a moment after you stop typing.", type: "toggle" },
  { key: "watchExternalChanges", group: "Files", label: "Reload when file changes on disk", type: "toggle" },
  { key: "restoreSession", group: "Files", label: "Reopen tabs on startup", type: "toggle" },
];

/** Merges untrusted stored values over defaults, dropping unknown keys / wrong types. */
export function sanitizeSettings(raw: unknown): Settings {
  const out: Settings = { ...DEFAULT_SETTINGS };
  if (!raw || typeof raw !== "object") return out;
  const src = raw as Record<string, unknown>;
  for (const def of SETTING_DEFS) {
    const value = src[def.key];
    const fallback = DEFAULT_SETTINGS[def.key];
    if (value === undefined || typeof value !== typeof fallback) continue;
    if (def.type === "select" && !def.options.some((o) => o.value === String(value))) continue;
    if (def.type === "number") {
      const n = Number(value);
      if (!Number.isFinite(n)) continue;
      (out as unknown as Record<string, unknown>)[def.key] = Math.min(def.max, Math.max(def.min, n));
      continue;
    }
    if (def.type === "color" && !/^#[0-9a-f]{6}$/i.test(String(value))) continue;
    (out as unknown as Record<string, unknown>)[def.key] = value;
  }
  // tabSize is a select of strings in the UI but a number in the model
  const tab = Number(src.tabSize);
  out.tabSize = [2, 4, 8].includes(tab) ? tab : DEFAULT_SETTINGS.tabSize;
  return out;
}
