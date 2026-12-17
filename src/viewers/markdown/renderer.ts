/** Markdown -> sanitized HTML. GFM, syntax highlighting, KaTeX math, heading ids, task lists. */
import { Marked } from "marked";
import { markedHighlight } from "marked-highlight";
import hljs from "highlight.js/lib/common";
import DOMPurify from "dompurify";
import katex from "katex";
import { escapeHtml, slugify } from "../../core/format";
import { isUrl } from "../../core/path";

export interface Heading {
  level: number;
  text: string;
  id: string;
  /** 0-based source line, when it could be determined. */
  line?: number;
}

export interface RenderResult {
  html: string;
  headings: Heading[];
  frontmatter?: string;
}

export function splitFrontmatter(src: string): { frontmatter?: string; body: string; bodyLineOffset: number } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(src);
  if (!m) return { body: src, bodyLineOffset: 0 };
  return { frontmatter: m[1], body: src.slice(m[0].length), bodyLineOffset: m[0].split("\n").length - 1 };
}

/** 0-based line numbers of headings (ATX + setext), skipping fenced code. */
export function locateHeadingLines(src: string): number[] {
  const lines = src.split(/\r?\n/);
  const out: number[] = [];
  let fence: string | null = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const f = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
    if (f) {
      if (!fence) fence = f[1]![0]!;
      else if (f[1]![0] === fence) fence = null;
      continue;
    }
    if (fence) continue;
    if (/^\s{0,3}#{1,6}(\s|$)/.test(line)) out.push(i);
    else if (line.trim() && /^\s{0,3}(=+|-+)\s*$/.test(lines[i + 1] ?? "") && !/^\s{0,3}[-*+]\s/.test(line)) {
      out.push(i);
      i += 1;
    }
  }
  return out;
}

/** Marks the n-th task checkbox (`- [ ]`) as done/undone in the source. Returns null if not found. */
export function toggleTaskInSource(src: string, index: number): string | null {
  const lines = src.split("\n");
  let fence: string | null = null;
  let n = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const f = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
    if (f) {
      if (!fence) fence = f[1]![0]!;
      else if (f[1]![0] === fence) fence = null;
      continue;
    }
    if (fence) continue;
    const m = /^(\s*(?:[-*+]|\d+[.)])\s+\[)([ xX])(\])/.exec(line);
    if (!m) continue;
    if (n === index) {
      lines[i] = m[1] + (m[2] === " " ? "x" : " ") + m[3] + line.slice(m[0].length);
      return lines.join("\n");
    }
    n += 1;
  }
  return null;
}

function renderMath(tex: string, display: boolean): string {
  try {
    return katex.renderToString(tex, { displayMode: display, throwOnError: false, output: "html" });
  } catch {
    return `<code>${escapeHtml(tex)}</code>`;
  }
}

function createMarked(state: { slugs: Map<string, number>; headings: Heading[]; taskIndex: number }): Marked {
  const marked = new Marked(
    markedHighlight({
      langPrefix: "hljs language-",
      highlight(code, lang) {
        if (lang && hljs.getLanguage(lang)) return hljs.highlight(code, { language: lang }).value;
        return escapeHtml(code);
      },
    }),
    { gfm: true, breaks: false },
  );

  marked.use({
    extensions: [
      {
        name: "mathBlock",
        level: "block",
        start: (src: string) => src.indexOf("$$"),
        tokenizer(src: string) {
          const m = /^\$\$\s*\n?([\s\S]+?)\n?\s*\$\$[ \t]*(?:\n|$)/.exec(src);
          if (m) return { type: "mathBlock", raw: m[0], text: m[1]!.trim() };
          return undefined;
        },
        renderer: (token) => `<div class="math-block">${renderMath(String(token.text), true)}</div>\n`,
      },
      {
        name: "mathInline",
        level: "inline",
        start: (src: string) => src.indexOf("$"),
        tokenizer(src: string) {
          const m = /^\$(?!\s)((?:\\.|[^$\n\\])+?)(?<!\s)\$(?!\d)/.exec(src);
          if (m) return { type: "mathInline", raw: m[0], text: m[1]! };
          return undefined;
        },
        renderer: (token) => renderMath(String(token.text), false),
      },
    ],
    renderer: {
      heading({ tokens, depth, text }) {
        const inner = this.parser.parseInline(tokens);
        const plain = text.replace(/<[^>]+>/g, "");
        const base = slugify(plain);
        const count = state.slugs.get(base) ?? 0;
        state.slugs.set(base, count + 1);
        // Prefixed like GitHub does, so ids can never clobber document properties (e.g. "title").
        const id = `md-${count === 0 ? base : `${base}-${count}`}`;
        state.headings.push({ level: depth, text: plain, id });
        return `<h${depth} id="${id}">${inner}</h${depth}>\n`;
      },
      checkbox({ checked }) {
        const i = state.taskIndex++;
        return `<input type="checkbox" class="task-checkbox" data-task="${i}"${checked ? " checked" : ""}> `;
      },
      image({ href, title, text }) {
        const alt = escapeHtml(text);
        const t = title ? ` title="${escapeHtml(title)}"` : "";
        if (isUrl(href) || href.startsWith("data:")) return `<img src="${escapeHtml(href)}" alt="${alt}"${t} loading="lazy">`;
        return `<img data-local-src="${escapeHtml(href)}" alt="${alt}"${t}>`;
      },
    },
  });
  return marked;
}

export function renderMarkdown(src: string): RenderResult {
  const { frontmatter, body, bodyLineOffset } = splitFrontmatter(src);
  const state = { slugs: new Map<string, number>(), headings: [] as Heading[], taskIndex: 0 };
  const marked = createMarked(state);
  const raw = marked.parse(body, { async: false }) as string;
  const clean = DOMPurify.sanitize(raw, { ADD_ATTR: ["data-local-src", "data-task"], ADD_TAGS: ["input"] });

  const lines = locateHeadingLines(body);
  if (lines.length === state.headings.length) {
    state.headings.forEach((hd, i) => (hd.line = lines[i]! + bodyLineOffset));
  }
  const fm = frontmatter
    ? `<details class="frontmatter"><summary>Front matter</summary><pre>${escapeHtml(frontmatter)}</pre></details>`
    : "";
  return { html: fm + clean, headings: state.headings, frontmatter };
}
