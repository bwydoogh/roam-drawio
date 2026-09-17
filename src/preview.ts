// Inline read-only Preview of a Diagram block: the SVG the Editor exported at
// save time, shown through an <img> so its styles and fonts stay isolated
// from Roam's document. Hosts are tracked per uid so every rendering of the
// block (main view, sidebar, ((ref))) refreshes after a save.
import type { DiagramData } from "./schema.ts";
import { parseOptions } from "./blockString.ts";
import { blockString, loadDiagram, unwatchAllBlocks, unwatchBlock, watchBlock } from "./roam.ts";
import { getSettings } from "./settings.ts";
import { resolveTheme } from "./theme.ts";

const CLASS = "rdi-preview";
const mounted = new Map<string, Set<HTMLElement>>();

export interface SvgInfo {
  url: string;
  width: number;
  height: number;
  /** True when the SVG adapts itself through CSS light-dark() (draw.io >= 26). */
  themable: boolean;
}

/**
 * Wraps a stored SVG for display. Pure of the per-block bookkeeping so the
 * Gallery renders thumbnails through the same path. Null for an empty diagram.
 * Callers must `revokeSvg` the result once the image is gone.
 */
export function svgInfo(diagram: DiagramData): SvgInfo | null {
  const svg = diagram.svg.trim();
  if (!svg) return null;
  const root = /<svg\b[^>]*>/.exec(svg)?.[0] ?? "";
  const size = (attr: string) => Number.parseFloat(/\b(?:width|height)="([\d.]+)/.exec(root.replace(new RegExp(`\\b${attr === "width" ? "height" : "width"}="[^"]*"`), ""))?.[1] ?? "");
  const viewBox = (/\bviewBox="([^"]*)"/.exec(root)?.[1] ?? "").split(/[\s,]+/).map(Number);
  const width = size("width") || viewBox[2] || 0;
  const height = size("height") || viewBox[3] || 0;
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  return { url, width, height, themable: svg.includes("light-dark(") };
}

export function revokeSvg(info: SvgInfo | null): void {
  if (info) URL.revokeObjectURL(info.url);
}

/** Builds the <img> for an SVG: natural size kept, CSS scales it down only. */
export function svgImage(info: SvgInfo, theme: "light" | "dark"): HTMLImageElement {
  const img = document.createElement("img");
  img.src = info.url;
  img.alt = "";
  img.draggable = false;
  img.decoding = "async";
  if (info.width && info.height) {
    img.style.aspectRatio = `${info.width} / ${info.height}`;
    img.style.maxWidth = `min(100%, ${Math.ceil(info.width)}px)`;
  }
  img.style.colorScheme = theme;
  img.classList.toggle("rdi-svg-inverted", theme === "dark" && !info.themable);
  return img;
}

export interface PreviewHandlers {
  onOpen(uid: string): void;
}

export async function mountPreview(host: HTMLElement, uid: string, handlers: PreviewHandlers): Promise<void> {
  host.classList.add(CLASS);
  host.dataset.uid = uid;
  host.tabIndex = 0;
  host.title = "Click to edit diagram";
  host.onclick = (event) => {
    event.preventDefault();
    event.stopPropagation();
    handlers.onOpen(uid);
  };
  host.onkeydown = (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      handlers.onOpen(uid);
    }
  };
  if (!mounted.has(uid)) mounted.set(uid, new Set());
  mounted.get(uid)!.add(host);
  // Edits from another window, device or the sidebar arrive through the
  // pull-watch; our own saves call refreshPreviewsFor directly as well.
  watchBlock(uid, () => scheduleRefresh(uid));
  await refreshPreview(host, uid);
}

const pending = new Map<string, number>();
function scheduleRefresh(uid: string): void {
  const existing = pending.get(uid);
  if (existing !== undefined) window.clearTimeout(existing);
  pending.set(uid, window.setTimeout(() => {
    pending.delete(uid);
    refreshPreviewsFor(uid);
  }, 150));
}

const urls = new WeakMap<HTMLElement, SvgInfo>();

export async function refreshPreview(host: HTMLElement, uid: string): Promise<void> {
  const diagram = loadDiagram(uid);
  const theme = resolveTheme();
  const options = parseOptions(blockString(uid));
  const settings = getSettings();
  const maxHeight = options.height ?? settings.maxPreviewHeight;
  const maxWidth = options.width ?? settings.maxPreviewWidth;
  host.classList.toggle("rdi-dark", theme === "dark");
  host.style.setProperty("--rdi-max-height", `${maxHeight}px`);
  host.style.height = options.height ? `${options.height}px` : "";
  host.style.maxWidth = maxWidth > 0 ? `${maxWidth}px` : "";
  if (!host.isConnected) return;
  revokeSvg(urls.get(host) ?? null);
  urls.delete(host);
  host.replaceChildren();
  const info = svgInfo(diagram);
  if (!info) {
    const empty = document.createElement("div");
    empty.className = "rdi-preview-empty";
    empty.textContent = diagram.xml ? "Diagram preview not rendered yet — click to open" : "Empty diagram — click to draw";
    host.append(empty);
    return;
  }
  urls.set(host, info);
  host.append(svgImage(info, theme));
}

/** Re-renders every mounted Preview of a block; called after each save. */
export function refreshPreviewsFor(uid: string): void {
  const hosts = mounted.get(uid);
  if (!hosts) return;
  for (const host of hosts) {
    if (host.isConnected) void refreshPreview(host, uid);
    else drop(host, hosts);
  }
  if (hosts.size === 0) forget(uid);
}

function drop(host: HTMLElement, hosts: Set<HTMLElement>): void {
  hosts.delete(host);
  revokeSvg(urls.get(host) ?? null);
  urls.delete(host);
}

function forget(uid: string): void {
  mounted.delete(uid);
  unwatchBlock(uid);
}

/** Drops hosts Roam has re-rendered away; called periodically so watches don't leak. */
export function sweepPreviews(): void {
  for (const [uid, hosts] of mounted) {
    for (const host of hosts) if (!host.isConnected) drop(host, hosts);
    if (hosts.size === 0) forget(uid);
  }
}

export function refreshAllPreviews(): void {
  for (const uid of mounted.keys()) refreshPreviewsFor(uid);
}

export function unmountAllPreviews(): void {
  for (const hosts of mounted.values()) {
    for (const host of hosts) {
      drop(host, hosts);
      host.remove();
    }
  }
  mounted.clear();
  unwatchAllBlocks();
}

export function previewClass(): string {
  return CLASS;
}
