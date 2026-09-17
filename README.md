# draw.io for Roam Research

draw.io (diagrams.net) diagrams inside Roam: a sharp inline preview, the full
draw.io editor with autosave, and lossless import and export of `.drawio`
files. The editor ships inside the extension, so drawing works offline and your
diagrams never leave your graph.

## Usage

- Type `{{drawio}}` in a block, or run **draw.io: Insert diagram here** from the
  command palette. Click the preview to draw.
- Changes are saved automatically while you draw. **Save & close** returns to
  your notes.
- Text in your diagrams is searchable in Roam. A label containing `[[Page]]`,
  `#tag` or `((ref))` is a real Roam reference: the diagram shows up in that
  page's linked references.
- Captions, tags and references typed next to the component are preserved.
- `{{drawio: height=300}}` fixes the preview height for one block; `width=400`
  caps its width. Both can be combined.
- **draw.io: Show all diagrams (gallery)**, also in the left sidebar, lists
  every diagram in the graph.

## In the editor

- **Insert as image** uploads a PNG of the diagram to Roam and adds it as a
  child block.
- Give a shape the link `[[Some Page]]` or `((block-uid))` (Edit link): clicking
  that link in the editor opens the page or block in Roam's right sidebar,
  which stays visible next to the editor.
- Diagrams can have several pages; the preview shows the page you last worked on.

## Files

- **draw.io: Import .drawio file into this block** reads `.drawio`, `.xml`,
  `.drawio.svg` and `.drawio.png` files.
- **draw.io: Download diagram as .drawio** saves the focused diagram; the file
  opens in any draw.io.

## Settings

Maximum preview height and width, theme (auto / light / dark), autosave delay,
editor layout, editor language, grid by default, and editor source.

The default editor source `bundled` runs the draw.io copy shipped with this
extension, with the general, UML, ER, BPMN, flowchart, basic and arrow shape
libraries. Other shape libraries, other interface languages and Mermaid import
are loaded from the jsDelivr mirror of the same draw.io release when you are
online. Set the editor source to `https://embed.diagrams.net/` to use the
online editor instead.

draw.io is © JGraph Ltd / draw.io AG, Apache License 2.0. This extension is not
affiliated with or endorsed by them.

## Development

See `DEVELOPMENT.md`.
