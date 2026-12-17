/** Turns annotation model objects into SVG for the on-screen overlay. */
import { svgEl } from "../../core/dom";
import { bytesToBlobUrl } from "../../core/mime";
import {
  FONT_FAMILY,
  TEXT_LINE_HEIGHT,
  boundsOf,
  isResizable,
  textBaseline,
  textLines,
  type Annotation,
  type HandleName,
} from "./model";

const imageUrls = new WeakMap<Uint8Array, string>();

function imageUrl(data: Uint8Array, mime: string): string {
  let url = imageUrls.get(data);
  if (!url) imageUrls.set(data, (url = bytesToBlobUrl(data, mime)));
  return url;
}

export function renderAnnotation(a: Annotation): SVGElement {
  const g = svgEl("g", { class: `anno anno-${a.type}`, "data-aid": a.id });
  switch (a.type) {
    case "text": {
      if (a.cover && a.w > 0) g.appendChild(svgEl("rect", { x: a.x, y: a.y, width: a.w, height: a.h, fill: "#ffffff" }));
      const t = svgEl("text", {
        x: a.x,
        y: textBaseline(a, 0),
        fill: a.color,
        "font-size": a.size,
        "font-weight": a.bold ? 700 : 400,
        "font-family": FONT_FAMILY,
        "xml:space": "preserve",
        style: "white-space:pre",
      });
      textLines(a).forEach((line, i) => {
        const span = svgEl("tspan", { x: a.x, dy: i === 0 ? 0 : a.size * TEXT_LINE_HEIGHT });
        span.textContent = line || " ";
        t.appendChild(span);
      });
      g.appendChild(t);
      // Invisible hit area so empty space inside the text box is clickable.
      g.appendChild(svgEl("rect", { x: a.x, y: a.y, width: Math.max(a.w, 4), height: Math.max(a.h, a.size), fill: "transparent" }));
      break;
    }
    case "highlight":
      for (const r of a.rects) {
        g.appendChild(svgEl("rect", { x: r.x, y: r.y, width: r.w, height: r.h, fill: a.color, "fill-opacity": 0.4, style: "mix-blend-mode:multiply" }));
      }
      break;
    case "rect":
    case "whiteout":
      g.appendChild(
        svgEl("rect", {
          x: a.x, y: a.y, width: a.w, height: a.h,
          fill: a.type === "whiteout" ? a.fill ?? "#ffffff" : a.fill ?? "none",
          stroke: a.type === "whiteout" || a.width <= 0 ? "none" : a.stroke,
          "stroke-width": a.width,
          "pointer-events": a.fill || a.type === "whiteout" ? "all" : "stroke",
        }),
      );
      break;
    case "ellipse":
      g.appendChild(
        svgEl("ellipse", {
          cx: a.x + a.w / 2, cy: a.y + a.h / 2, rx: a.w / 2, ry: a.h / 2,
          fill: a.fill ?? "none", stroke: a.width > 0 ? a.stroke : "none", "stroke-width": a.width,
          "pointer-events": a.fill ? "all" : "stroke",
        }),
      );
      break;
    case "line":
    case "arrow": {
      const attrs = { stroke: a.color, "stroke-width": a.width, "stroke-linecap": "round", fill: "none" };
      g.appendChild(svgEl("line", { x1: a.x1, y1: a.y1, x2: a.x2, y2: a.y2, ...attrs }));
      if (a.type === "arrow") {
        const angle = Math.atan2(a.y2 - a.y1, a.x2 - a.x1);
        const len = Math.max(8, a.width * 4);
        const pts = [-1, 1].map((s) => {
          const t = angle + Math.PI + (s * Math.PI) / 7;
          return `${a.x2 + Math.cos(t) * len},${a.y2 + Math.sin(t) * len}`;
        });
        g.appendChild(svgEl("polyline", { points: `${pts[0]} ${a.x2},${a.y2} ${pts[1]}`, ...attrs, "stroke-linejoin": "round" }));
      }
      // Wider invisible line makes thin lines easy to click.
      g.appendChild(svgEl("line", { x1: a.x1, y1: a.y1, x2: a.x2, y2: a.y2, stroke: "transparent", "stroke-width": Math.max(a.width, 10) }));
      break;
    }
    case "ink":
      for (const s of a.strokes) {
        g.appendChild(
          svgEl("path", {
            d: s.length === 1 ? `M${s[0]![0]} ${s[0]![1]}h0.01` : "M" + s.map((p) => p.join(" ")).join(" L"),
            fill: "none", stroke: a.color, "stroke-width": a.width, "stroke-linecap": "round", "stroke-linejoin": "round",
          }),
        );
      }
      break;
    case "image":
      g.appendChild(svgEl("image", { x: a.x, y: a.y, width: a.w, height: a.h, href: imageUrl(a.data, a.mime), preserveAspectRatio: "none" }));
      break;
  }
  return g;
}

/** Dashed outline + resize handles (sized in screen pixels, hence the `scale`). */
export function renderSelection(a: Annotation, scale: number): SVGElement {
  const g = svgEl("g", { class: "anno-selection" });
  const b = boundsOf(a);
  const pad = 3 / scale;
  g.appendChild(svgEl("rect", { x: b.x - pad, y: b.y - pad, width: b.w + pad * 2, height: b.h + pad * 2, class: "sel-box", "stroke-width": 1.2 / scale, "stroke-dasharray": `${4 / scale} ${3 / scale}`, fill: "none", "pointer-events": "none" }));
  const size = 9 / scale;
  const handle = (name: string, cx: number, cy: number) =>
    g.appendChild(svgEl("rect", { x: cx - size / 2, y: cy - size / 2, width: size, height: size, class: "sel-handle", "data-handle": name, "stroke-width": 1.2 / scale, rx: 1.5 / scale }));
  if (isResizable(a)) {
    const corners: [HandleName, number, number][] = [["nw", b.x, b.y], ["ne", b.x + b.w, b.y], ["sw", b.x, b.y + b.h], ["se", b.x + b.w, b.y + b.h]];
    corners.forEach(([n, x, y]) => handle(n, x, y));
  } else if (a.type === "line" || a.type === "arrow") {
    handle("p1", a.x1, a.y1);
    handle("p2", a.x2, a.y2);
  }
  return g;
}
export function renderSearchRects(hits: { rect: { x: number; y: number; w: number; h: number }; active: boolean }[]): SVGElement {
  const g = svgEl("g", { class: "search-hits", "pointer-events": "none" });
  for (const { rect: r, active } of hits) g.appendChild(svgEl("rect", { x: r.x, y: r.y, width: r.w, height: r.h, class: active ? "search-hit active" : "search-hit", rx: 1 }));
  return g;
}
