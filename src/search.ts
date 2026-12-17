// Pure matching for the Reference picker. Tested.

export interface PageHit {
  title: string;
  uid: string;
}

export function searchWords(query: string): string[] {
  return query.toLowerCase().split(/\s+/).filter(Boolean);
}

export function matchesWords(text: string, words: string[]): boolean {
  const lower = text.toLowerCase();
  return words.every((word) => lower.includes(word));
}

/** Pages whose title holds every word: exact title first, then prefix, then the shortest. */
export function rankPages(pages: PageHit[], query: string, limit: number): PageHit[] {
  const words = searchWords(query);
  if (words.length === 0) return [];
  const whole = query.trim().toLowerCase();
  const rank = (title: string) => {
    const lower = title.toLowerCase();
    return lower === whole ? 0 : lower.startsWith(whole) ? 1 : lower.includes(whole) ? 2 : 3;
  };
  return pages
    .filter((page) => matchesWords(page.title, words))
    .map((page) => ({ page, rank: rank(page.title) }))
    .sort((a, b) => a.rank - b.rank || a.page.title.length - b.page.title.length || a.page.title.localeCompare(b.page.title))
    .slice(0, limit)
    .map((hit) => hit.page);
}

export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
