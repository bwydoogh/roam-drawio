// Pure helpers over draw.io's <mxfile> XML. No DOM, no Roam API; tested by
// tools/test-logic.mjs. The async functions use DecompressionStream, which
// both Roam's Chromium and Node 22 provide.

export function isMxFile(text: string): boolean {
  return /^\s*(<\?xml[^>]*>\s*)?<(mxfile|mxGraphModel)[\s>]/.test(text);
}

/** A bare `<mxGraphModel>` becomes a one-page `<mxfile>`; anything else is returned as is. */
export function wrapAsMxFile(text: string): string {
  const trimmed = text.replace(/^\s*<\?xml[^>]*>\s*/, "").trim();
  if (/^<mxGraphModel[\s>]/.test(trimmed)) return `<mxfile><diagram name="Page-1" id="page-1">${trimmed}</diagram></mxfile>`;
  return trimmed;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, body: string) => {
    if (body[0] === "#") {
      const code = body[1] === "x" || body[1] === "X" ? Number.parseInt(body.slice(2), 16) : Number.parseInt(body.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
    }
    return ENTITIES[body.toLowerCase()] ?? whole;
  });
}

/** Turns an (HTML) label into plain text: tags become spaces, entities are decoded. */
export function labelText(raw: string): string {
  const unescaped = decodeEntities(raw);
  const stripped = unescaped.replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, " ");
  return decodeEntities(stripped).replace(/\s+/g, " ").trim();
}

const DIAGRAM_RE = /<diagram\b([^>]*)>([\s\S]*?)<\/diagram>/g;

/** Names of the pages, in order; "Page-N" when a page has no name. */
export function pageNames(xml: string): string[] {
  const names: string[] = [];
  for (const m of xml.matchAll(DIAGRAM_RE)) {
    const name = /\bname="([^"]*)"/.exec(m[1])?.[1];
    names.push(name ? decodeEntities(name) : `Page-${names.length + 1}`);
  }
  return names;
}

async function pipeThrough(bytes: Uint8Array, format: "deflate-raw" | "deflate"): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream(format));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64.replace(/\s+/g, ""));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** draw.io's page compression: base64(deflateRaw(encodeURIComponent(xml))). */
export async function inflateDiagram(compressed: string): Promise<string> {
  const bytes = await pipeThrough(base64ToBytes(compressed), "deflate-raw");
  return decodeURIComponent(new TextDecoder().decode(bytes));
}

/** Rewrites every compressed `<diagram>` body to plain `<mxGraphModel>` XML. */
export async function expandDiagrams(xml: string): Promise<string> {
  const jobs: Array<Promise<string>> = [];
  const parts: string[] = [];
  let last = 0;
  for (const m of xml.matchAll(DIAGRAM_RE)) {
    const body = m[2].trim();
    parts.push(xml.slice(last, m.index));
    last = m.index + m[0].length;
    if (body.length === 0 || body.startsWith("<")) {
      parts.push(m[0]);
      jobs.push(Promise.resolve(""));
      continue;
    }
    const index = parts.length;
    parts.push("");
    const attrs = m[1];
    jobs.push(
      inflateDiagram(body).then(
        (plain) => {
          parts[index] = `<diagram${attrs}>${plain}</diagram>`;
          return "";
        },
        () => {
          parts[index] = m[0];
          return "";
        },
      ),
    );
  }
  parts.push(xml.slice(last));
  await Promise.all(jobs);
  return parts.join("");
}

/**
 * Every visible label in the file, document order. Works on expanded XML;
 * call `expandDiagrams` first when pages may be compressed.
 */
export function extractLabels(xml: string): string[] {
  const labels: string[] = [];
  const re = /<(mxCell|UserObject|object)\b([^>]*)>/g;
  for (const m of xml.matchAll(re)) {
    const attrs = m[2];
    const raw = m[1] === "mxCell" ? /\bvalue="([^"]*)"/.exec(attrs)?.[1] : /\blabel="([^"]*)"/.exec(attrs)?.[1];
    if (!raw) continue;
    // draw.io stores placeholders like %name% in labels; keep them, they are text too.
    const text = labelText(raw);
    if (text) labels.push(text);
  }
  return labels;
}

/** Every distinct shape link in the file, document order. Expanded XML, like `extractLabels`. */
export function extractLinks(xml: string): string[] {
  const links = new Set<string>();
  for (const m of xml.matchAll(/<(?:UserObject|object)\b([^>]*)>/g)) {
    const raw = /\slink="([^"]*)"/.exec(m[1])?.[1];
    if (raw) links.add(decodeEntities(raw));
  }
  return [...links];
}

/** True when no page holds anything beyond draw.io's two default root cells. */
export function isEmptyDiagram(xml: string): boolean {
  if (!xml.trim()) return true;
  let cells = 0;
  for (const m of xml.matchAll(/<mxCell\b/g)) {
    void m;
    cells++;
  }
  if (/<(UserObject|object)\b/.test(xml)) return false;
  const pages = Math.max(1, pageNames(xml).length);
  return cells <= 2 * pages;
}

/** The mxfile embedded in a `.drawio.svg` (root `content` attribute), or null. */
export function xmlFromSvg(svgText: string): string | null {
  const root = /<svg\b[^>]*>/.exec(svgText)?.[0];
  if (!root) return null;
  const content = /\bcontent="([^"]*)"/.exec(root)?.[1];
  if (!content) return null;
  let xml = decodeEntities(content);
  if (xml[0] !== "<" && xml[0] !== "%") {
    try {
      xml = decodeURIComponent(escape(atob(xml)));
    } catch {
      return null;
    }
  }
  if (xml[0] === "%") {
    try {
      xml = decodeURIComponent(xml);
    } catch {
      return null;
    }
  }
  return isMxFile(xml) ? xml : null;
}

/** The mxfile embedded in a `.drawio.png` (tEXt/zTXt chunk keyed `mxfile`), or null. */
export async function xmlFromPng(bytes: Uint8Array): Promise<string | null> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 8 || view.getUint32(0) !== 0x89504e47) return null;
  let offset = 8;
  const latin1 = new TextDecoder("latin1");
  while (offset + 8 <= bytes.length) {
    const length = view.getUint32(offset);
    const type = latin1.decode(bytes.subarray(offset + 4, offset + 8));
    const data = bytes.subarray(offset + 8, offset + 8 + length);
    offset += 12 + length;
    if (type !== "tEXt" && type !== "zTXt") {
      if (type === "IEND") break;
      continue;
    }
    const nul = data.indexOf(0);
    if (nul < 0) continue;
    const keyword = latin1.decode(data.subarray(0, nul));
    if (keyword !== "mxfile" && keyword !== "mxGraphModel") continue;
    let text: string;
    if (type === "tEXt") {
      text = latin1.decode(data.subarray(nul + 1));
    } else {
      const compressed = data.subarray(nul + 2);
      let inflated: Uint8Array;
      try {
        inflated = await pipeThrough(compressed, "deflate");
      } catch {
        try {
          inflated = await pipeThrough(compressed, "deflate-raw");
        } catch {
          continue;
        }
      }
      text = latin1.decode(inflated).replace(/\+/g, " ");
    }
    for (let i = 0; i < 2 && !text.startsWith("<"); i++) {
      try {
        text = decodeURIComponent(text);
      } catch {
        break;
      }
    }
    if (isMxFile(text)) return keyword === "mxGraphModel" ? wrapAsMxFile(text) : text;
  }
  return null;
}
