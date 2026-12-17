/**
 * Pure text transformations behind the Markdown formatting toolbar.
 * Each returns a change to apply to the document and the selection to restore.
 */

export interface EditChange {
  from: number;
  to: number;
  insert: string;
  selFrom: number;
  selTo: number;
}

/** Wraps (or unwraps, if already wrapped) the selection, e.g. **bold**. */
export function wrapSelection(doc: string, from: number, to: number, before: string, after = before, placeholder = "text"): EditChange {
  const selected = doc.slice(from, to);
  // Already wrapped outside the selection -> unwrap.
  if (from >= before.length && doc.slice(from - before.length, from) === before && doc.slice(to, to + after.length) === after) {
    return { from: from - before.length, to: to + after.length, insert: selected, selFrom: from - before.length, selTo: to - before.length };
  }
  // Selection includes the markers -> unwrap.
  if (selected.length >= before.length + after.length && selected.startsWith(before) && selected.endsWith(after)) {
    const inner = selected.slice(before.length, selected.length - after.length);
    return { from, to, insert: inner, selFrom: from, selTo: from + inner.length };
  }
  const inner = selected || placeholder;
  return { from, to, insert: before + inner + after, selFrom: from + before.length, selTo: from + before.length + inner.length };
}

function lineBounds(doc: string, from: number, to: number): { start: number; end: number } {
  const start = doc.lastIndexOf("\n", from - 1) + 1;
  const nl = doc.indexOf("\n", to);
  return { start, end: nl === -1 ? doc.length : nl };
}

/** Adds/removes a prefix on every selected line. `pattern` detects an existing prefix. */
export function toggleLinePrefix(doc: string, from: number, to: number, pattern: RegExp, make: (index: number) => string): EditChange {
  const { start, end } = lineBounds(doc, from, to);
  const lines = doc.slice(start, end).split("\n");
  const allHave = lines.every((l) => pattern.test(l) || l.trim() === "");
  const nonEmpty = lines.some((l) => l.trim() !== "");
  const out = lines.map((l, i) => {
    if (allHave && nonEmpty) return l.replace(pattern, "");
    if (l.trim() === "" && lines.length > 1) return l;
    return make(i) + l.replace(pattern, "");
  });
  const insert = out.join("\n");
  return { from: start, to: end, insert, selFrom: start, selTo: start + insert.length };
}

export function setHeading(doc: string, from: number, level: number): EditChange {
  const { start, end } = lineBounds(doc, from, from);
  const line = doc.slice(start, end);
  const m = /^(#{1,6})\s+/.exec(line);
  const stripped = line.replace(/^#{1,6}\s+/, "");
  const insert = m && m[1]!.length === level ? stripped : `${"#".repeat(level)} ${stripped}`;
  return { from: start, to: end, insert, selFrom: start + insert.length, selTo: start + insert.length };
}

export function insertLink(doc: string, from: number, to: number): EditChange {
  const text = doc.slice(from, to) || "link text";
  const insert = `[${text}](https://)`;
  const urlStart = from + text.length + 3;
  return { from, to, insert, selFrom: urlStart, selTo: urlStart + "https://".length };
}

export function insertImage(doc: string, from: number, to: number, path = "image.png"): EditChange {
  const alt = doc.slice(from, to) || "alt text";
  const insert = `![${alt}](${path})`;
  const pStart = from + alt.length + 4;
  return { from, to, insert, selFrom: pStart, selTo: pStart + path.length };
}

/** Inserts a block (table, rule, code fence) on its own lines. */
export function insertBlock(doc: string, from: number, to: number, block: string, selectFrom = 0, selectLen = 0): EditChange {
  const before = from > 0 && doc[from - 1] !== "\n" ? "\n\n" : from > 0 && doc[from - 2] !== "\n" ? "\n" : "";
  const after = to < doc.length && doc[to] !== "\n" ? "\n\n" : "\n";
  const insert = before + block + after;
  const base = from + before.length;
  return { from, to, insert, selFrom: base + selectFrom, selTo: base + selectFrom + selectLen };
}

export const TABLE_TEMPLATE = "| Column 1 | Column 2 | Column 3 |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |";

export function codeFence(doc: string, from: number, to: number): EditChange {
  const selected = doc.slice(from, to);
  const block = "```\n" + (selected || "code") + "\n```";
  return insertBlock(doc, from, to, block, 4, (selected || "code").length);
}
