// Import and export of .drawio files (plain XML, .drawio.svg, .drawio.png).
import { isMxFile, wrapAsMxFile, xmlFromPng, xmlFromSvg } from "./diagram.ts";
import { loadDiagram, pageTitleOfBlock, saveDiagram } from "./roam.ts";

/** Opens a file picker; resolves with the chosen file or null when cancelled. */
export function pickFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.style.display = "none";
    document.body.append(input);
    let settled = false;
    const finish = (file: File | null) => {
      if (settled) return;
      settled = true;
      input.remove();
      resolve(file);
    };
    input.onchange = () => finish(input.files?.[0] ?? null);
    // Cancel gives no event in every browser; when focus returns with nothing chosen, give up.
    window.addEventListener("focus", () => window.setTimeout(() => finish(input.files?.[0] ?? null), 1000), { once: true });
    input.click();
  });
}

/** Extracts the mxfile from the file's bytes, whatever its container. */
export async function xmlFromFile(file: File): Promise<string | null> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50) return xmlFromPng(bytes);
  const text = new TextDecoder().decode(bytes);
  if (/<svg\b/.test(text)) return xmlFromSvg(text);
  if (isMxFile(text)) return wrapAsMxFile(text);
  return null;
}

/** Replaces the block's diagram with the file's XML. Returns false when the file held none. */
export async function importIntoBlock(uid: string, file: File): Promise<boolean> {
  const xml = await xmlFromFile(file);
  if (!xml) return false;
  const current = loadDiagram(uid);
  // The Preview is rendered by the Editor on its next open (svg is empty).
  await saveDiagram(uid, { ...current, xml, svg: "" });
  return true;
}

export function downloadDiagram(uid: string): boolean {
  const diagram = loadDiagram(uid);
  if (!diagram.xml) return false;
  const title = (pageTitleOfBlock(uid) || "diagram").replace(/[\\/:*?"<>|]+/g, "-").trim();
  const blob = new Blob([diagram.xml], { type: "application/xml" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${title}.drawio`;
  document.body.append(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return true;
}
