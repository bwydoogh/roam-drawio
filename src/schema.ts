// The on-block storage schema (docs/adr/0001). Pure: no DOM, no Roam API.
// Tested by tools/test-logic.mjs.

export const SCHEMA_VERSION = "1";

const FIELDS = ["instance-id", "xml", "svg", "version"] as const;
type Field = (typeof FIELDS)[number];

const canonicalKey = (field: Field) => `drawio/${field}`;

/** Every spelling under which Roam may hand a props key back to us. */
function keyVariants(field: Field): string[] {
  return [`drawio/${field}`, `:drawio/${field}`, field, `:${field}`];
}

export interface DiagramData {
  instanceId: string;
  /** The full `<mxfile>` document as draw.io saves it; "" for a new block. */
  xml: string;
  /** SVG of the current page exported at save time; "" when empty or unknown. */
  svg: string;
  version: string;
}

function readField(props: Record<string, unknown>, field: Field): unknown {
  for (const key of keyVariants(field)) {
    if (key in props) return props[key];
  }
  return undefined;
}

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** Reads a diagram from a block's props. Missing props yield an empty diagram. */
export function readDiagram(props: Record<string, unknown> | null | undefined): DiagramData {
  const p = props ?? {};
  return {
    instanceId: str(readField(p, "instance-id")),
    xml: str(readField(p, "xml")),
    svg: str(readField(p, "svg")),
    version: str(readField(p, "version")) || SCHEMA_VERSION,
  };
}

export function hasDiagramProps(props: Record<string, unknown> | null | undefined): boolean {
  return props != null && readField(props, "xml") !== undefined;
}

/**
 * Merges a diagram into an existing props map. Roam replaces the whole map on
 * write, so unrelated props (image sizes, other components) are carried over,
 * and every spelling of our own keys is dropped before the canonical ones go in.
 */
export function mergeDiagramProps(
  existing: Record<string, unknown> | null | undefined,
  diagram: DiagramData,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const ours = new Set(FIELDS.flatMap(keyVariants));
  for (const [key, value] of Object.entries(existing ?? {})) {
    if (!ours.has(key)) out[key] = value;
  }
  out[canonicalKey("instance-id")] = diagram.instanceId;
  out[canonicalKey("xml")] = diagram.xml;
  out[canonicalKey("svg")] = diagram.svg;
  out[canonicalKey("version")] = diagram.version || SCHEMA_VERSION;
  return out;
}
