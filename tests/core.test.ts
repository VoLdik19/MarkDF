import { describe, expect, it } from "vitest";
import { basename, dirname, extname, isUrl, relativePath, resolveRelative, samePath, stem, withExtension } from "../src/core/path";
import { fuzzyFilter, fuzzyScore } from "../src/core/fuzzy";
import { formatBytes, relativeTime, slugify } from "../src/core/format";
import { UndoStack } from "../src/domain/undo-stack";
import { TabManager } from "../src/domain/tab-manager";
import { DEFAULT_SETTINGS, sanitizeSettings } from "../src/domain/settings";
import { parseSession } from "../src/services/session-service";
import { matchesBinding, parseBinding } from "../src/commands/keymap";
import { detectKindByName } from "../src/domain/kinds";

describe("path", () => {
  it("handles windows and posix separators", () => {
    expect(basename("C:\\a\\b\\c.md")).toBe("c.md");
    expect(dirname("C:\\a\\b\\c.md")).toBe("C:\\a\\b");
    expect(dirname("/a/b.md")).toBe("/a");
    expect(extname("x/Y.PDF")).toBe("pdf");
    expect(stem("a/b.tar.gz")).toBe("b.tar");
    expect(extname(".gitignore")).toBe("");
  });
  it("resolves relative paths", () => {
    expect(resolveRelative("C:\\docs\\a.md", "img/x.png")).toBe("C:\\docs\\img\\x.png");
    expect(resolveRelative("C:\\docs\\sub\\a.md", "../x.png")).toBe("C:\\docs\\x.png");
    expect(resolveRelative("/d/a.md", "./b%20c.md#top")).toBe("/d/b c.md");
  });
  it("computes relative paths", () => {
    expect(relativePath("C:\\docs\\a.md", "C:\\docs\\img\\x.png")).toBe("img/x.png");
    expect(relativePath("C:\\docs\\sub\\a.md", "C:\\docs\\x.png")).toBe("../x.png");
  });
  it("misc", () => {
    expect(isUrl("https://a.b")).toBe(true);
    expect(isUrl("C:\\a")).toBe(false);
    expect(withExtension("C:\\a\\b.md", "html")).toBe("C:\\a\\b.html");
    expect(samePath("C:/A/b.md", "c:\\a\\B.md")).toBe(true);
  });
});

describe("format & fuzzy", () => {
  it("formats", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(2048)).toBe("2.0 KB");
    expect(slugify("Hello, Wörld! 123")).toBe("hello-world-123");
    expect(slugify("Příliš žluťoučký")).toBe("prilis-zlutoucky");
    expect(relativeTime(1000, 1000 + 10_000)).toBe("just now");
  });
  it("fuzzy matches subsequences and ranks", () => {
    expect(fuzzyScore("xyz", "abc")).toBeNull();
    expect(fuzzyScore("ot", "Open tab")).not.toBeNull();
    const out = fuzzyFilter(["Close tab", "Open tab", "Open file"], "open", (x) => x);
    expect(out[0]).toMatch(/^Open/);
    expect(out).not.toContain("Close tab");
  });
});

describe("UndoStack", () => {
  it("undoes, redoes, and drops redo on push", () => {
    const s = new UndoStack(1);
    s.push(2);
    s.push(3);
    expect(s.undo()).toBe(2);
    expect(s.redo()).toBe(3);
    s.undo();
    s.push(9);
    expect(s.canRedo).toBe(false);
    expect(s.value).toBe(9);
  });
  it("supports transient edits as one step", () => {
    const s = new UndoStack("a");
    s.replaceCurrent("b");
    s.replaceCurrent("c");
    s.pushPast("a");
    expect(s.undo()).toBe("a");
  });
});

describe("TabManager", () => {
  const mk = () => new TabManager();
  it("dedupes by path and activates", () => {
    const t = mk();
    const a = t.open({ path: "C:\\a.md", title: "a", kind: "markdown" });
    t.open({ path: "C:\\b.md", title: "b", kind: "markdown" });
    const again = t.open({ path: "c:/A.md", title: "a", kind: "markdown" });
    expect(again.id).toBe(a.id);
    expect(t.tabs).toHaveLength(2);
    expect(t.active?.id).toBe(a.id);
  });
  it("activates a neighbour on close and remembers closed paths", () => {
    const t = mk();
    const a = t.open({ path: "a", title: "a", kind: "text" });
    const b = t.open({ path: "b", title: "b", kind: "text" });
    t.close(b.id);
    expect(t.active?.id).toBe(a.id);
    expect(t.popClosedPath()).toBe("b");
    t.close(a.id);
    expect(t.active).toBeNull();
  });
  it("keeps pinned tabs first and limits moves", () => {
    const t = mk();
    const a = t.open({ path: "a", title: "a", kind: "text" });
    const b = t.open({ path: "b", title: "b", kind: "text" });
    const c = t.open({ path: "c", title: "c", kind: "text" });
    t.togglePin(c.id);
    expect(t.tabs.map((x) => x.title)).toEqual(["c", "a", "b"]);
    t.move(b.id, 0);
    expect(t.tabs.map((x) => x.title)).toEqual(["c", "b", "a"]);
    t.cycle(1);
    expect(t.active?.id).toBe(b.id);
    expect(t.idsOtherThan(a.id)).toEqual([b.id]);
    expect(t.idsToRightOf(c.id)).toEqual([b.id, a.id]);
  });
  it("patches only on real changes", () => {
    const t = mk();
    const a = t.open({ path: "a", title: "a", kind: "text" });
    let n = 0;
    t.events.on("change", () => n++);
    t.patch(a.id, { dirty: false });
    expect(n).toBe(0);
    t.patch(a.id, { dirty: true });
    expect(n).toBe(1);
  });
});

describe("settings", () => {
  it("sanitizes garbage input", () => {
    const s = sanitizeSettings({ theme: "neon", uiScale: 9999, accent: "red", lineWrap: "yes", tabSize: 4, editorFontSize: 18, bogus: 1 });
    expect(s.theme).toBe(DEFAULT_SETTINGS.theme);
    expect(s.uiScale).toBe(140);
    expect(s.accent).toBe(DEFAULT_SETTINGS.accent);
    expect(s.lineWrap).toBe(true);
    expect(s.tabSize).toBe(4);
    expect(s.editorFontSize).toBe(18);
    expect("bogus" in s).toBe(false);
    expect(sanitizeSettings(null)).toEqual(DEFAULT_SETTINGS);
  });
});

describe("session + keymap + kinds", () => {
  it("parses sessions defensively", () => {
    expect(parseSession("nope").paths).toEqual([]);
    expect(parseSession(JSON.stringify({ paths: ["a", 3], active: "a", sidebarOpen: true })).paths).toEqual(["a"]);
  });
  it("matches key bindings", () => {
    const b = parseBinding("Ctrl+Shift+P");
    expect(matchesBinding({ ctrlKey: true, metaKey: false, shiftKey: true, altKey: false, key: "P", code: "KeyP" }, b)).toBe(true);
    expect(matchesBinding({ ctrlKey: true, metaKey: false, shiftKey: false, altKey: false, key: "p", code: "KeyP" }, b)).toBe(false);
    expect(matchesBinding({ ctrlKey: true, metaKey: false, shiftKey: false, altKey: false, key: "=", code: "Equal" }, parseBinding("Ctrl+="))).toBe(true);
  });
  it("detects kinds like the backend", () => {
    expect(detectKindByName("a/b.MD")).toBe("markdown");
    expect(detectKindByName("x.pdf")).toBe("pdf");
    expect(detectKindByName("x.tsv")).toBe("csv");
    expect(detectKindByName("x.bin")).toBe("unknown");
  });
});
