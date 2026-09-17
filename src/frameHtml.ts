// The bundled Editor frame: one HTML document with draw.io inlined, built at
// open time from the vendored files (tools/vendor-drawio.mjs) and the frame
// bootstrap (src/frame.ts). Loaded through a blob: URL into a sandboxed iframe.
import appJs from "drawio:app.min.js";
import shapesJs from "drawio:shapes-14-6-5.min.js";
import stencilsJs from "drawio:stencils.js";
import resources from "drawio:dia.txt";
import css from "drawio:grapheditor.css";
import commonCss from "drawio:common.css";
import version from "drawio:VERSION";
import frameJs from "frame:bootstrap";
import type { FrameConfig } from "./frame.ts";

export interface FrameOptions {
  ui: string;
  dark: boolean;
  lang: string;
  /** draw.io's localStorage entries saved through the shim. */
  storage: Record<string, string>;
}

export const DRAWIO_VERSION = version.trim();
const CDN = `https://cdn.jsdelivr.net/gh/jgraph/drawio@${DRAWIO_VERSION}/src/main/webapp`;

/** A `</script>` inside inlined code would end the tag early; JS reads `<\/` as `</`. */
const safe = (code: string) => code.replace(/<\/(script)/gi, "<\\/$1");

export function bundledFrameHtml(options: FrameOptions): string | null {
  const config: FrameConfig = { ...options, resources, cdn: CDN };
  return [
    "<!doctype html>",
    '<html><head><meta charset="utf-8">',
    `<title>draw.io ${DRAWIO_VERSION}</title>`,
    '<meta name="viewport" content="width=device-width, initial-scale=1.0">',
    "<style>", commonCss, "</style>",
    "<style>", css, "</style>",
    "<style>.geBlock{z-index:-3;margin:40px 100px 30px;padding:20px;text-align:center;min-width:50%;font-family:sans-serif;opacity:.5}</style>",
    // Same body classes and status element as draw.io's own index.html; the
    // stylesheet keys its whole layout off `geEditor`.
    '</head><body class="geEditor geClassic">',
    '<div id="geInfo"><div class="geBlock"><h2 id="geStatus">Loading…</h2></div></div>',
    `<script>window.__rdi = ${safe(JSON.stringify(config))};</script>`,
    "<script>", safe(frameJs), "</script>",
    "<script>", safe(appJs), "</script>",
    "<script>", safe(shapesJs), "</script>",
    "<script>", safe(stencilsJs), "</script>",
    "<script>window.__rdiBoot();</script>",
    "</body></html>",
  ].join("\n");
}
