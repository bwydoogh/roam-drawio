# roam-drawio — Context

Glossary for the Roam Depot extension "Roam Draw.io". Terms only, no implementation details.

## Terms

- **Diagram**: a draw.io document (one or more pages) that lives on exactly one Roam block.
- **Diagram block**: the Roam block that owns a Diagram. Its text contains `{{drawio}}`.
- **Diagram XML**: the `<mxfile>` document draw.io reads and writes; the lossless form of a Diagram, identical to the content of a `.drawio` file.
- **Preview SVG**: the picture of the Diagram's current page that the Editor exports every time it saves, stored next to the Diagram XML.
- **Text mirror**: the plain-text copy of every label and Roam reference in a Diagram, kept on the Diagram block so Roam search and backlinks can find the Diagram.
- **Roam reference**: a link from a shape or arrow to one Roam page or block. It points at the target itself, so renaming a page does not break it, and it counts as a reference in Roam. Not the same as `[[Page]]` typed in a label, which is text.
- **Reference icon**: the small mark beside a shape that carries a Roam reference, shown in the Editor and the Preview. Never part of the Diagram XML.
- **Reference picker**: the search box that chooses the target of a Roam reference, or creates a page for it.
- **Preview**: the read-only rendering of a Diagram shown inline in the Roam outline; it displays the Preview SVG.
- **Editor**: the full-size draw.io editing surface, opened from a Preview.
- **Editor frame**: the single sandboxed iframe that runs draw.io. It is created once, reused by every Editor session, and parked out of sight in between.
- **Bundled editor**: the copy of draw.io shipped inside `extension.js`, as opposed to draw.io's online embed page, which is only a fallback when the bundle cannot be built.
- **Vendoring**: fetching the pinned draw.io release files that the Bundled editor is built from.
- **Height override / Width override**: per-Diagram-block settings in the block text that size the Preview instead of the global maximum.
- **Gallery**: the overview of every Diagram block in the graph.
- **Import / Download**: replacing a Diagram block's Diagram XML from a `.drawio`, `.drawio.svg` or `.drawio.png` file, and saving it back out as a `.drawio` file.
