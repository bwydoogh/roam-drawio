// Roam links inside diagrams: a label or a shape link containing `[[Page]]`,
// `#tag` or `((uid))` can be followed from the Editor. Pure; tested.

export interface RoamLink {
  kind: "page" | "block";
  target: string;
}

const PAGE_RE = /\[\[([^\]]+)\]\]|#\[\[([^\]]+)\]\]|#([^\s#\[\]()]+)/g;
const BLOCK_RE = /\(\(([A-Za-z0-9_-]{9})\)\)/g;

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
  const roamUrl = /roamresearch\.com\/#\/app\/[^/]+\/page\/([A-Za-z0-9_-]{9})/.exec(text);
  if (roamUrl) return { kind: "block", target: roamUrl[1] };
  const explicit = findRoamLinks(text).find((link) => link.kind === "block" || text.includes(`[[${link.target}]]`));
  if (explicit) return explicit;
  const fragment = /^(?:blob:[^#]*|about:[^#]*|data:page\/id,)?(#[^\s#]+)$/.exec(text)?.[1];
  return fragment ? (findRoamLinks(fragment)[0] ?? null) : null;
}
