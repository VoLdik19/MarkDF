/** RFC 4180-style CSV parser (quotes, escaped quotes, embedded newlines). */

export function detectDelimiter(text: string, filename = ""): string {
  if (filename.toLowerCase().endsWith(".tsv")) return "\t";
  const sample = text.slice(0, 4096).split(/\r?\n/).slice(0, 5).join("\n");
  const counts = [",", ";", "\t", "|"].map((d) => [d, sample.split(d).length - 1] as const);
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0]![1] > 0 ? counts[0]![0] : ",";
}

export function parseCsv(text: string, delimiter = ","): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let i = 0;
  const pushField = () => {
    row.push(field);
    field = "";
  };
  const pushRow = () => {
    pushField();
    rows.push(row);
    row = [];
  };
  while (i < text.length) {
    const c = text[i]!;
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
      } else field += c;
    } else if (c === '"' && field === "") inQuotes = true;
    else if (c === delimiter) pushField();
    else if (c === "\n") pushRow();
    else if (c === "\r") {
      if (text[i + 1] === "\n") i++;
      pushRow();
    } else field += c;
    i++;
  }
  if (field !== "" || row.length > 0) pushRow();
  return rows;
}

/** Compares as numbers when both look numeric, otherwise as locale-aware text. */
export function compareCells(a: string, b: string): number {
  const na = Number(a.replace(/\s/g, "").replace(",", "."));
  const nb = Number(b.replace(/\s/g, "").replace(",", "."));
  if (a.trim() !== "" && b.trim() !== "" && Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
}
