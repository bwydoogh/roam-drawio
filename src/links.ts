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
 * The Roam target of a link draw.io asks us to open: a shape link typed as
 * `[[Page]]` / `((uid))` (draw.io stores those as `data:page/id,<encoded>`),
 * or a Roam URL. Null for ordinary links.
 */
export function roamLinkFromHref(href: string): RoamLink | null {
  let text = href;
  const data = /^data:page\/id,(.*)$/.exec(href);
  if (data) {
    try {
      text = decodeURIComponent(data[1]);
    } catch {
      text = data[1];
    }
  }
  const roamUrl = /roamresearch\.com\/#\/app\/[^/]+\/page\/([A-Za-z0-9_-]{9})/.exec(text);
  if (roamUrl) return { kind: "block", target: roamUrl[1] };
  return findRoamLinks(text)[0] ?? null;
}
