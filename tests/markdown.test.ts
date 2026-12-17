// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { locateHeadingLines, renderMarkdown, splitFrontmatter, toggleTaskInSource } from "../src/viewers/markdown/renderer";
import * as a from "../src/viewers/markdown/edit-actions";

const apply = (doc: string, c: a.EditChange) => doc.slice(0, c.from) + c.insert + doc.slice(c.to);

describe("markdown renderer", () => {
  it("renders GFM, ids and outline", () => {
    const r = renderMarkdown("# Title\n\n## Sub *x*\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n## Sub *x*\n");
    expect(r.html).toContain('<h1 id="md-title">');
    expect(r.html).toContain("<table>");
    expect(r.headings.map((h) => h.id)).toEqual(["md-title", "md-sub-x", "md-sub-x-1"]);
    expect(r.headings.map((h) => h.line)).toEqual([0, 2, 8]);
  });
  it("sanitizes scripts and event handlers", () => {
    const r = renderMarkdown('<script>alert(1)</script><img src=x onerror="alert(1)">\n\n[x](javascript:alert(1))');
    expect(r.html).not.toContain("<script");
    expect(r.html).not.toContain("onerror");
    expect(r.html).not.toContain("javascript:");
  });
  it("renders math, code highlighting and task lists", () => {
    const r = renderMarkdown("Inline $a^2$ and\n\n$$\\frac{1}{2}$$\n\n```js\nconst x = 1;\n```\n\n- [ ] todo\n- [x] done\n");
    expect(r.html).toContain("katex");
    expect(r.html).toContain("hljs");
    expect(r.html).toContain('data-task="0"');
    expect(r.html).toContain('data-task="1"');
  });
  it("marks local images for later loading", () => {
    const r = renderMarkdown("![alt](img/a.png) ![web](https://x.y/z.png)");
    expect(r.html).toContain('data-local-src="img/a.png"');
    expect(r.html).toContain('src="https://x.y/z.png"');
  });
  it("splits front matter", () => {
    const f = splitFrontmatter("---\ntitle: x\n---\n# H\n");
    expect(f.frontmatter).toBe("title: x");
    expect(f.body).toBe("# H\n");
    expect(f.bodyLineOffset).toBe(3);
    expect(renderMarkdown("---\ntitle: x\n---\n# H\n").headings[0]?.line).toBe(3);
  });
  it("locates headings but skips code fences", () => {
    expect(locateHeadingLines("# a\n```\n# not\n```\nSetext\n===\n")).toEqual([0, 4]);
  });
  it("toggles the n-th task, ignoring fenced code", () => {
    const src = "- [ ] a\n```\n- [ ] no\n```\n* [x] b\n";
    expect(toggleTaskInSource(src, 0)).toBe("- [x] a\n```\n- [ ] no\n```\n* [x] b\n");
    expect(toggleTaskInSource(src, 1)).toBe("- [ ] a\n```\n- [ ] no\n```\n* [ ] b\n");
    expect(toggleTaskInSource(src, 2)).toBeNull();
  });
});

describe("markdown edit actions", () => {
  it("wraps, unwraps and uses placeholders", () => {
    expect(apply("hello", a.wrapSelection("hello", 0, 5, "**"))).toBe("**hello**");
    expect(apply("**hello**", a.wrapSelection("**hello**", 2, 7, "**"))).toBe("hello");
    expect(apply("**hello**", a.wrapSelection("**hello**", 0, 9, "**"))).toBe("hello");
    const c = a.wrapSelection("", 0, 0, "*");
    expect(apply("", c)).toBe("*text*");
    expect([c.selFrom, c.selTo]).toEqual([1, 5]);
  });
  it("toggles line prefixes over multiple lines", () => {
    const doc = "one\ntwo\nthree";
    const on = apply(doc, a.toggleLinePrefix(doc, 0, doc.length, /^[-*+]\s/, () => "- "));
    expect(on).toBe("- one\n- two\n- three");
    expect(apply(on, a.toggleLinePrefix(on, 0, on.length, /^[-*+]\s/, () => "- "))).toBe(doc);
    expect(apply(doc, a.toggleLinePrefix(doc, 0, doc.length, /^\d+\.\s/, (i) => `${i + 1}. `))).toBe("1. one\n2. two\n3. three");
  });
  it("sets and toggles headings", () => {
    expect(apply("title", a.setHeading("title", 0, 2))).toBe("## title");
    expect(apply("## title", a.setHeading("## title", 3, 2))).toBe("title");
    expect(apply("# title", a.setHeading("# title", 2, 3))).toBe("### title");
  });
  it("inserts links, blocks and fences", () => {
    expect(apply("see docs", a.insertLink("see docs", 4, 8))).toBe("see [docs](https://)");
    expect(apply("a", a.insertBlock("a", 1, 1, "---"))).toBe("a\n\n---\n");
    expect(apply("", a.codeFence("", 0, 0))).toBe("```\ncode\n```\n");
  });
});
