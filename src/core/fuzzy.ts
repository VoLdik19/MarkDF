/** Subsequence fuzzy matcher. Returns null for no match, otherwise a score (higher = better). */
export function fuzzyScore(query: string, text: string): number | null {
  const q = query.toLowerCase().trim();
  if (!q) return 0;
  const t = text.toLowerCase();
  let ti = 0;
  let score = 0;
  let streak = 0;
  for (const ch of q) {
    if (ch === " ") continue;
    const found = t.indexOf(ch, ti);
    if (found === -1) return null;
    const atWordStart = found === 0 || /[\s\-_./\\:]/.test(t[found - 1]!);
    streak = found === ti ? streak + 1 : 0;
    score += 1 + streak * 2 + (atWordStart ? 5 : 0) - Math.min(found - ti, 6) * 0.2;
    ti = found + 1;
  }
  // Prefer shorter texts and exact substring hits.
  if (t.includes(q)) score += 10;
  return score - t.length * 0.01;
}

export function fuzzyFilter<T>(items: T[], query: string, getText: (item: T) => string): T[] {
  if (!query.trim()) return items;
  return items
    .map((item) => ({ item, score: fuzzyScore(query, getText(item)) }))
    .filter((x): x is { item: T; score: number } => x.score !== null)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.item);
}
