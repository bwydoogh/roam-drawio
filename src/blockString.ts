// Pure string logic for Diagram blocks. No DOM, no Roam API, no draw.io —
// this module is exercised directly by tools/test-logic.mjs.

export const COMPONENT = "drawio";

const COMPONENT_RE = /\{\{drawio(?::\s*([^}]*?))?\s*\}\}/;
// Roam's own Excalidraw block uses this hidden-comment format; reusing it means
// search and backlinks behave identically for diagrams.
const MIRROR_PREFIX = "{{-: Text elements in drawing: ";
const MIRROR_RE = /\s?\{\{-: Text elements in drawing: [\s\S]*?\}\}/;

export interface DiagramBlockOptions {
  /** Preview height override in px, from `{{drawio: height=400}}`. */
  height?: number;
  /** Preview width override in px, from `{{drawio: width=400}}`. */
  width?: number;
}

export function isDiagramBlock(text: string): boolean {
  return COMPONENT_RE.test(text);
}

export function parseOptions(text: string): DiagramBlockOptions {
  const match = COMPONENT_RE.exec(text);
  const options: DiagramBlockOptions = {};
  if (!match?.[1]) return options;
  for (const part of match[1].split(/[,\s]+/)) {
    const [key, value] = part.split("=");
    if (key !== "height" && key !== "width") continue;
    const px = Number.parseInt(value ?? "", 10);
    if (Number.isFinite(px) && px > 0) options[key] = px;
  }
  return options;
}

/**
 * Builds the Text mirror from the diagram's labels. Returns "" when there is
 * no text. Labels are joined with " ; " like Roam's native drawings.
 */
export function buildMirror(labels: string[]): string {
  const texts = labels
    .map((label) => label.replace(/\s+/g, " ").replace(/\}\}/g, "} }").trim())
    .filter((t) => t.length > 0);
  if (texts.length === 0) return "";
  return `${MIRROR_PREFIX}${texts.join(" ; ")} }}`;
}

/**
 * Replaces (or inserts, or removes) the Text mirror in a block string while
 * leaving every other character alone: captions, tags and refs the user typed
 * next to the component survive each autosave.
 */
export function withMirror(text: string, mirror: string): string {
  const stripped = text.replace(MIRROR_RE, "");
  if (!mirror) return stripped;
  const componentMatch = COMPONENT_RE.exec(stripped);
  if (!componentMatch) return `${stripped} ${mirror}`.trim();
  const end = componentMatch.index + componentMatch[0].length;
  return `${stripped.slice(0, end)} ${mirror}${stripped.slice(end)}`;
}
