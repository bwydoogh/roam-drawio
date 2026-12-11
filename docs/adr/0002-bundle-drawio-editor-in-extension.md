# 0002 — Bundle the draw.io editor inside extension.js

Date: 2026-09-17
Status: accepted

## Context

draw.io is not an npm package or a component; it is a web application. The
supported way to embed it is an iframe to `https://embed.diagrams.net/` driven
by a postMessage protocol (`embed=1&proto=json`). That needs a network
connection for every edit and depends on a hosted service whose terms allow it
to be withdrawn. Roam Depot ships exactly two files, `extension.js` and
`extension.css`, and jsDelivr serves `.html` as `text/plain`, so the application
cannot be hosted next to the extension either.

## Options considered

1. **Online embed only.** Tiny bundle, always current, no offline editing.
2. **Bundle draw.io** the way the Obsidian plugin does: inline `app.min.js` and
   boot it in an iframe created at runtime.
3. **Custom Ant build** of draw.io with trimmed sidebars (~3 MB instead of
   ~10 MB): owns a fork of draw.io's build for every upgrade.

## Decision

Option 2, with option 1 kept as a setting ("Editor source"). Both speak the
same embed protocol, so the host code has one path.

*Amended 2026-12-11:* the "Editor source" setting was removed. A free-text URL
that receives every Diagram's XML was more risk than use once the Bundled
editor worked. Option 1 survives only as the automatic fallback to
`https://embed.diagrams.net/` when the bundle cannot be built.

- `tools/vendor-drawio.mjs` downloads a pinned tag's `app.min.js`,
  `shapes-14-6-5.min.js`, `stencils.min.js`, `resources/dia.txt`,
  `styles/grapheditor.css` and `mxgraph/css/common.css` from jsDelivr, verifies
  sha256 against `vendor/drawio.lock.json`, and trims the stencils to the four
  sets the default libraries use. `extensions.min.js` (Mermaid, VSDX import,
  ELK layouts) is left out. `build.sh` runs it, so Depot builds from sources.
- `src/frame.ts` replaces draw.io's `bootstrap.js` inside the frame.
- The frame is a `blob:` document in an iframe sandboxed **without**
  `allow-same-origin`: draw.io cannot reach Roam's storage, cookies or DOM.
  Anything not bundled (other stencil sets, other UI languages, Mermaid) is
  fetched from the same pinned jsDelivr path when online.

## Consequences

- `extension.js` is about 11.4 MB raw, about 2.4 MB gzipped as Roam serves it.
  Depot has no size limit but reviewers may ask; the answer is this ADR.
- Upgrading draw.io is `config.drawioTag` in `package.json` plus
  `npm run vendor -- --update`, then the manual checklist: the frame bootstrap
  depends on draw.io internals (`App.main`, `mxscript`, `urlParams`,
  `EditorUi.prototype.addEmbedButtons`, `addBeforeUnloadListener`).
- Offline, shapes outside the default libraries render as empty boxes and the
  UI is English only.
- Roam desktop's Content Security Policy has not been verified against a
  sandboxed blob iframe; if it blocks it, the fallback is the online source.
