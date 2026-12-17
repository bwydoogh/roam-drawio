# Development

roam-drawio is a Roam Depot-ready extension. The public `README.md` is written
for Roam Depot users; this file holds local development, test and release
notes. Vocabulary: `CONTEXT.md`. Decisions: `docs/adr/`.

## Files

- `src/`: TypeScript sources. **Edit these, never the root `extension.js` / `extension.css`.**
- `vendor/drawio.lock.json`: the pinned draw.io tag and the sha256 of every vendored file. Committed.
- `vendor/drawio/`: the vendored files themselves. Gitignored; `npm run vendor` recreates them.
- `tools/vendor-drawio.mjs`: Vendoring.
- `tools/build.mjs`: esbuild bundling; imports the vendored files as text and `src/frame.ts` as an IIFE string.
- `tools/test-logic.mjs`: browser-free checks for the pure modules.
- `tools/harness/`: a fake Roam for the browser (see below).
- `build.sh`: what Roam Depot runs before collecting the two shipped files (`npm ci`, vendor, build).
- `extension.js`, `extension.css`: **generated and committed** — the shipped artifacts.
- `dev-server.mjs`: dependency-free local server with CORS headers.
- `tools/purge-cdn.mjs`: purges jsDelivr's cache for the `@main` URL Roam loads.

### Why the generated files are committed

Roam Depot only publishes `extension.js` and `extension.css`. The Depot
developer-mode folder picker and jsDelivr commit URLs read them straight from
the repo without running `build.sh`, so they must be committed. `npm run check`
fails if they have drifted from `src/`. `.gitattributes` keeps the 11 MB bundle
out of diffs and whitespace checks.

### draw.io version

`package.json` pins the tag in `config.drawioTag`. To bump:

```sh
# edit config.drawioTag, then
npm run vendor -- --update     # refetch, rewrite vendor/drawio.lock.json
npm run build && npm run check
```

Then walk the manual checklist. `src/frame.ts` leans on draw.io internals
(`App.main`, `mxscript`, `urlParams`, `EditorUi.prototype.addEmbedButtons` /
`addBeforeUnloadListener`, `mxStencilRegistry`, and for the Reference icon
`Graph.prototype.createLinkOverlay` / `createSvgImageExport` / `isCustomLink`), and `tools/vendor-drawio.mjs`
on the layout of `stencils.min.js`; both fail loudly when upstream moves.

### Bundle size

About 11.4 MB raw, 2.4 MB gzipped: `app.min.js` 9.7 MB, `shapes-14-6-5.min.js`
1.5 MB, the rest under 200 KB. `extensions.min.js` (3.9 MB) and all but four of
the 204 stencil sets (7.7 MB) are not bundled; the frame fetches them from
jsDelivr on demand. See ADR 0002 for the alternatives.

## Commands

```sh
npm run vendor       # fetch + verify draw.io into vendor/drawio (once, and after a tag bump)
npm run build        # src/ + vendor/ -> extension.js + extension.css (run after every source edit)
npm run check        # typecheck + logic tests + build-drift check
npm run test         # logic tests only
npm run watch        # rebuild on change (unminified)
npm run dev          # serve on http://localhost:8790 with CORS
git diff --check     # required pre-commit whitespace check
```

## The harness

`npm run dev`, then open `http://localhost:8790/tools/harness/`. It loads
`extension.js` against an in-memory fake of `roamAlphaAPI` with two Diagram
blocks (one holding XML but no Preview SVG, like a fresh Import) and shows the
stored string and props below. Everything except Roam's own rendering can be
exercised there: Preview, Editor, autosave, Gallery, dark mode, Insert as image.

Screenshots and devtools cannot see into the sandboxed frame. To look at the
Editor frame itself: `node tools/harness/build-frame.mjs`, then open
`http://localhost:8790/tools/harness/frame.html?sandbox=0` (add `&dark=1`,
`&ui=sketch`). It logs every protocol event to the console.

## Local test in Roam

### Preferred: load from GitHub through jsDelivr

In Roam Depot development mode choose `Load extension from URL`:

```text
https://cdn.jsdelivr.net/gh/bwydoogh/roam-drawio@main/extension.js
```

The loop per change:

```sh
npm run build && npm run check
git commit -am "..."
npm run deploy-dev        # git push + purge jsDelivr's cache for @main
```

Then `View → Reload` in Roam (⌘R). Roam caches an already-imported module for
the session, so a reload is always needed; `View → Force Reload` bypasses
Electron's HTTP cache. A pinned commit can be tested with `@COMMIT_SHA`
instead of `@main`; that URL never needs purging.

### Alternatives

The folder picker (Roam asks again after every app reload), or `npm run dev`
and `Load extension from URL` with `http://localhost:8790/extension.js`.

## Manual test checklist

The pure logic is covered by `npm run test`. Everything below is browser-only
and must be walked through every release, **on Roam web and on Roam desktop**
(the desktop app's Content Security Policy against a sandboxed `blob:` iframe
is the least verified part of this extension).

1. **Render.** Type `{{drawio}}` in a block and leave it. The inert button is
   replaced by an "Empty diagram — click to draw" Preview.
2. **Edit and autosave.** Click the Preview. The Editor opens full-screen with
   draw.io inside. Add a rectangle with the text `Hello`. Within two seconds the
   bar says "Saved …". In the console:
   `window.roamAlphaAPI.pull("[:block/string :block/props]", [":block/uid", "UID"])`
   shows a string ending in `{{-: Text elements in drawing: Hello }}` and props
   `drawio/xml`, `drawio/svg`, `drawio/instance-id`, `drawio/version`.
3. **Caption survives.** Add ` my caption #diagram` after the component, edit
   the diagram again, and confirm the caption and tag are still there.
4. **Search.** Roam search for `Hello` finds the block.
5. **Close and reopen.** "Save & close", then reopen: the diagram is as you left
   it, and the second open is instant (the Editor frame is reused).
6. **Another block.** Open a second Diagram block right after the first: it
   shows its own diagram, never the previous one.
7. **Size overrides.** `{{drawio: height=200}}` clamps the Preview height;
   `width=300` caps its width.
8. **Sidebar and refs.** Open the block in the right sidebar and via `((ref))`
   on another page. Each shows a Preview; editing one refreshes all after save.
9. **Dark theme.** Toggle Roam's theme: Previews switch, and the next Editor
   open is dark.
10. **Reload.** Depot dev mode reload: no duplicated Previews, no leaked
    commands, one Editor frame at most (`document.querySelectorAll("iframe")`),
    and reloading Roam never asks about unsaved changes.
11. **Offline.** Disconnect from the network, reload Roam, open a diagram, draw
    with shapes from General and Flowchart: everything works and saves.
12. **More shapes online.** Reconnect, open "More Shapes", enable AWS: the
    shapes render (fetched from jsDelivr).
13. **Import.** Run "Import .drawio file into this block" with a real `.drawio`,
    a `.drawio.svg` and a `.drawio.png`. The Editor opens on the imported
    diagram and the Preview appears after the first save.
14. **Download.** "Download diagram as .drawio", open the file in draw.io
    desktop or app.diagrams.net: identical diagram, all pages.
15. **Insert as image.** A child block `![](url)` appears showing a PNG.
16. **Roam reference.** In the Editor, with nothing selected, click "Roam
    reference", search a page and press Enter: a shape with its title and a blue
    icon appears, and the Diagram block is in that page's linked references after
    the save. Repeat on a selected shape with a block, with a page that does not
    exist yet, and with `((uid))` pasted. Search is case-insensitive and quick in
    a large graph. Rename the page, reopen the diagram: the link under the shape
    shows the new title. Delete it: the icon turns grey on the next open. The
    Preview shows the icons, "Insert as image" does not.
17. **Links.** Put `[[Some Page]]` in a label: the Diagram block appears in that
    page's linked references. Give a shape the link `[[Some Page]]`, select the
    shape and click the link under it: the page opens in the right sidebar and
    the Editor makes room for it.
18. **Gallery.** Left sidebar → "draw.io diagrams": every diagram with a
    thumbnail; sorting works; a tile opens the Editor.
19. **Multi-page.** Add a second page, draw on it, close: the Preview shows that
    page; the Download holds both.

## Release checklist

1. `npm run check` and `git diff --check` are clean.
2. Walk the manual checklist above in a real graph.
3. Bump `version` in `package.json`, update `CHANGELOG.md`, commit, push.
4. Update `source_commit` in `extensions/bwydoogh/roam-drawio.json` in
   `Roam-Research/roam-depot` and open the PR. Mention ADR 0002 in the PR text:
   the bundle is large because it contains upstream draw.io, fetched by
   `build.sh` at a pinned tag and verified by hash.

Roam Depot metadata:

```json
{
  "name": "Roam Draw.io",
  "short_description": "draw.io diagrams with a sharp inline preview, the full editor with autosave (works offline), and lossless import and export of .drawio files.",
  "author": "Benny Wydooghe",
  "tags": ["drawio", "diagram", "flowchart", "uml"],
  "source_url": "https://github.com/bwydoogh/roam-drawio",
  "source_repo": "https://github.com/bwydoogh/roam-drawio.git",
  "source_commit": "FINAL_COMMIT_SHA",
  "stripe_account": "acct_1TzsHJQdGIF0T8Wk"
}
```

`stripe_account` is the same connected-account id as in the other extensions
(a public identifier, not a secret). Depot runs `build.sh` (`npm ci`, Vendoring,
esbuild; about 12 MB of downloads, well inside its five-minute limit) before
collecting `extension.js` and `extension.css`, and both are committed as well.
