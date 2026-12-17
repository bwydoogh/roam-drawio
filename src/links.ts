// Roam links inside diagrams: a label or a shape link containing `[[Page]]`,
// `#tag` or `((uid))` can be followed from the Editor. Pure; tested.

export interface RoamLink {
  kind: "page" | "block";
  target: string;
}

const PAGE_RE = /\[\[([^\]]+)\]\]|#\[\[([^\]]+)\]\]|#([^\s#\[\]()]+)/g;
// Daily Notes pages have a date as their uid (`12-17-2026`), all else 9 characters.
const UID = "(?:\\d{2}-\\d{2}-\\d{4}|[A-Za-z0-9_-]{9})";
const BLOCK_RE = new RegExp(`\\(\\((${UID})\\)\\)`, "g");
const ROAM_URL_RE = new RegExp(`roamresearch\\.com/#/app/[^/]+/page/(${UID})(?![A-Za-z0-9_-])`);

/** Every Roam link in a piece of text, in order of appearance. */
export function findRoamLinks(text: string): RoamLink[] {
  const links: RoamLink[] = [];
  for (const m of text.matchAll(PAGE_RE)) {
    const title = m[1] ?? m[2] ?? m[3];
    if (title) links.push({ kind: "page", target: title });
  }
  for (const m of text.matchAll(BLOCK_RE)) links.push({ kind: "block", target: m[1] });
  return links;
}

/**
 * The Roam target of a link draw.io asks us to open, or null for an ordinary
 * link. A shape link typed as `[[Page]]` or `((uid))` reaches us resolved
 * against the frame's own URL and percent-encoded
 * (`blob:https://…/%5B%5BPage%5D%5D`), or as draw.io's `data:page/id,…` form.
 * A bare `#tag` only counts when the link is nothing but a fragment of the
 * frame document; `https://site/#section` stays an ordinary link.
 */
export function roamLinkFromHref(href: string): RoamLink | null {
  let text = href;
  try {
    text = decodeURIComponent(href);
  } catch {
    /* keep the raw href */
  }
  const roamUrl = ROAM_URL_RE.exec(text);
  if (roamUrl) return { kind: "block", target: roamUrl[1] };
  const explicit = findRoamLinks(text).find((link) => link.kind === "block" || text.includes(`[[${link.target}]]`));
  if (explicit) return explicit;
  const fragment = /^(?:blob:[^#]*|about:[^#]*|data:page\/id,)?(#[^\s#]+)$/.exec(text)?.[1];
  return fragment ? (findRoamLinks(fragment)[0] ?? null) : null;
}

/** The shape link of a Roam reference. By uid, so it survives a page rename. */
export function refLink(uid: string): string {
  return `((${uid}))`;
}

/**
 * Roam text as a plain label. References lose their markup: the shape link
 * already is the reference, and `[[…]]` or `#tag` left in a label would be
 * mirrored as references of the Diagram to pages the user never picked.
 */
export function plainRoamText(text: string, max = 80): string {
  const plain = text
    .replace(/\{\{-:[\s\S]*?\}\}/g, " ")
    .replace(/\{\{(?:\[\[)?(?:TODO|DONE)(?:\]\])?\}\}/g, " ")
    .replace(/!?\[([^\[\]]*)\]\((?:[^()]|\([^()]*\))*\)/g, "$1")
    .replace(BLOCK_RE, " ")
    .replace(/(^|[\s(])#(?=[^\s#])/g, "$1")
    .replace(/\[\[|\]\]|\*\*|__|\^\^|~~|`/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const chars = [...plain];
  return chars.length <= max ? plain : `${chars.slice(0, max - 1).join("").trimEnd()}…`;
}

/** A Roam reference on a shape, resolved to what it points at right now. */
export interface RoamTarget {
  uid: string;
  kind: "page" | "block";
  /** Page title, or the raw block text. */
  text: string;
}

/** The references the shape links add to the Text mirror, minus those a label already makes. */
export function mirrorRefs(labels: string[], targets: RoamTarget[]): string[] {
  const refs = new Set(targets.map((t) => (t.kind === "page" ? `[[${t.text}]]` : `((${t.uid}))`)));
  const inLabels = new Set(
    labels.flatMap(findRoamLinks).map((link) => (link.kind === "page" ? `[[${link.target}]]` : `((${link.target}))`)),
  );
  return [...refs].filter((ref) => !inLabels.has(ref) && !labels.some((label) => label.includes(ref)));
}
