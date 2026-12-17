# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Read `CONTEXT.md` first: it is the glossary (Diagram, Diagram block, Diagram XML, Preview SVG, Text mirror, Preview, Editor, Editor frame, Bundled editor, Vendoring). Use those words in code, comments and commits. Decisions with real trade-offs live in `docs/adr/`.

This is the draw.io sibling of `roam-better-excalidraw`; tooling, conventions and the Roam plumbing are deliberately the same.

## Commands

- `npm run vendor` — download the pinned draw.io files into `vendor/drawio/` (gitignored) and verify them against `vendor/drawio.lock.json`. Needed once before the first build. `npm run vendor -- --update` rewrites the lock after bumping `config.drawioTag` in `package.json`.
- `npm run build` — bundle `src/` plus the vendored draw.io into the root `extension.js` and `extension.css`. **Run after every source edit.**
- `npm run check` — the gate: `tsc --noEmit`, `tools/test-logic.mjs`, and a build-drift check. Runs no browser.
- `npm run test` — logic checks only (Node's built-in test runner, imports `.ts` directly).
- `npm run watch` — rebuild on change (unminified).
- `npm run dev` — serve the repo on `http://localhost:8790` with CORS. `http://localhost:8790/tools/harness/` runs the whole extension against a fake `roamAlphaAPI`; `tools/harness/frame.html` (after `node tools/harness/build-frame.mjs`) shows the Editor frame as a top-level page.
- `npm run deploy-dev` — `git push` plus a jsDelivr cache purge; Roam loads `https://cdn.jsdelivr.net/gh/bwydoogh/roam-drawio@main/extension.js` in dev mode.
- `git diff --check` — required pre-commit whitespace check.

## Architecture

**Edit `src/`, never the root `extension.js` / `extension.css`.** Both are generated, committed, and carry a banner saying so.

### Modules

- `src/blockString.ts` — pure: detect `{{drawio}}`, parse the Height/Width override, build and splice the Text mirror. Tested.
- `src/diagram.ts` — pure: `<mxfile>` helpers — labels, page names, inflating compressed pages, extracting the XML from `.drawio.svg` / `.drawio.png`. Tested.
- `src/schema.ts` — pure props schema (ADR 0001): read a Diagram from any key spelling, merge it back over existing props. Tested.
- `src/protocol.ts` — pure: types and parsing for the subset of draw.io's embed protocol we use. Tested.
- `src/links.ts` — pure: Roam links in text and in the hrefs draw.io asks us to open. Tested.
- `src/search.ts` — pure: ranking for the Reference picker. Tested.
- `src/refPicker.ts` — the Reference picker; returns a choice, `editor.ts` applies it.
- `src/roam.ts` — the only module that touches `window.roamAlphaAPI`. `saveDiagram` is read-merge-write.
- `src/preview.ts` — inline Preview: the Preview SVG through an `<img>`, hosts tracked per uid, pull-watch refresh.
- `src/editor.ts` — the modal Editor, the Editor frame's lifecycle, the protocol client, debounced autosave.
- `src/frame.ts` — runs **inside** the Editor frame before draw.io; bundled separately as an IIFE string. Replaces draw.io's `bootstrap.js`.
- `src/frameHtml.ts` — assembles the frame document from the vendored files and `frame.ts`.
- `src/files.ts` — Import and Download.
- `src/gallery.ts`, `src/settings.ts`, `src/theme.ts` — Gallery, settings panel, theme resolution.
- `src/extension.ts` — onload/onunload, the button observer, command palette, left-sidebar item.
- `tools/build.mjs` — esbuild with two plugins: `drawio:<file>` imports vendored files as text, `frame:bootstrap` bundles `src/frame.ts` to a string.
- `tools/vendor-drawio.mjs` — Vendoring (ADR 0002).

### Things that are easy to get wrong

- **Never move the Editor frame in the DOM.** Re-parenting an iframe reloads its document, and the blob URL it came from is revoked after `init`. The frame is a child of `<body>` for its whole life; the Editor lays it over the modal's canvas with `position: fixed`, and parks it off-screen afterwards.
- **Nothing is saved before draw.io confirms the load.** `session.loaded` flips on the `load` event; `autosave` and `save` events before that are ignored. A parked frame is given an empty diagram, so a stale event can never write one block's XML to another.
- **Props writes replace the whole map.** `saveDiagram` pulls the block fresh and `mergeDiagramProps` carries foreign props over. Never write props from a cached read.
- **Only the Text mirror segment of the block string is rewritten.** Captions, tags and refs next to the component must survive every autosave.
- **Messages are trusted by source, not by content.** `message.source === iframe.contentWindow`, plus an origin check for online sources. The bundled frame has an opaque origin (`"null"`), so its posts use target `"*"`.
- **The frame document must look like draw.io's `index.html`:** `<body class="geEditor geClassic">`, a `#geStatus` element, `grapheditor.css` *and* `mxgraph/css/common.css` (the floating Shapes/Format panels are `mxWindow`s styled there). Without them the UI renders as an unstyled pile.
- **`mxscript` is not part of `app.min.js`.** `bootstrap.js` defines it; `frame.ts` must. `App.main` uses it to load shapes, stencils and extensions; the first two are inlined ahead of it and all three report success immediately.
- **Never pass `offline=1`.** It enables draw.io's service worker. `stealth=1` and `pwa=0` give the no-network behaviour we want.
- **`urlParams` must be a plain writable object.** draw.io writes derived flags into it (`stealth=1` turns the cloud storages off).
- **draw.io's beforeunload prompt is disabled** (`addBeforeUnloadListener` no-op) and every save is acknowledged with a `status` action; otherwise reloading Roam asks about unsaved changes in a frame the user cannot see.
- **An opaque-origin frame has no `localStorage`.** The shim in `frame.ts` mirrors writes to the host, which stores them in the extension settings and hands them back when the next frame is built.
- **Roam references are stored as `link="((uid))"`, for pages too.** The Text mirror needs `[[Title]]` for a page, so `saveDiagram` resolves every link at save time. Daily Notes uids are dates (`12-17-2026`), not 9 characters.
- **The Reference icon is draw.io's own link overlay** (`showLinkIcons`, forced on in `frame.ts`), not a cell, so it stays out of the Diagram XML. draw.io adds and removes these overlays but never updates them; `redrawRefs` drops stale ones. The host sends `rdi-refs` before `load`, because the frame cannot tell a page from a block by uid.
- **`rdi-*` messages are ours.** `frame.ts` handles them in a listener registered before draw.io's and stops propagation; draw.io answers unknown actions with an error.
- **Relative URLs do not resolve in a blob document.** XHR, fetch, script and image URLs are served from memory or rewritten to the pinned jsDelivr path.
- **Custom `{{name}}` components render as an inert `<button class="bp3-button rm-xparser-default-name">`.** The argument (`: height=400`) is not in the DOM; read the block string via the API. The block uid is the last 9 characters of the closest `id^="block-input-"` ancestor, unless the button sits in a `.rm-block-ref[data-uid]`.
- **The MutationObserver must not re-mount.** `upgradeButton` marks the button with `data-rdi-mounted`.
- **Cleanup must be idempotent.** `onload` first calls the module-local `cleanup`, then `window.__roamDrawioCleanup` from a previous module instance. Depot dev mode reloads the module without `onunload`.
- **The Preview is an `<img>`, not inline SVG.** draw.io's SVGs carry `<style>` and `foreignObject` HTML that must not leak into Roam's document. Dark mode works through `color-scheme` on the image (draw.io 26+ exports use `light-dark()`), with a CSS invert fallback for older SVGs.

## Testing

`tools/test-logic.mjs` imports the pure modules directly (Node 22 strips types). Everything that touches Roam's DOM or draw.io is browser-only: use the harness for a fast loop and the manual checklist in `DEVELOPMENT.md` before a release.

## Release

Releases are pinned commits referenced from `extensions/bwydoogh/roam-drawio.json` in the `Roam-Research/roam-depot` repo. The release checklist in `DEVELOPMENT.md` is the source of truth.
