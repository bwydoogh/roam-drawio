# Changelog

## Unreleased

- Roam reference: link shapes to a Roam page or block from a search box in the
  Editor. Linked shapes carry a small icon, the link survives a page rename,
  and links typed on a shape now count as references in Roam too.
- Settings trimmed to six: "Autosave delay" (now fixed at 1 s) and "Editor
  source" are gone; "Editor language" is a list; the `atlas` layout is no
  longer offered.
- Milestone 3: shape links to `[[Page]]` or `((uid))` open in the right sidebar;
  Import of `.drawio` / `.drawio.svg` / `.drawio.png`, Download as `.drawio`,
  Insert as image, Gallery with left-sidebar entry.
- Milestone 2: draw.io v31.4.6 bundled into the extension and run in a
  sandboxed frame, so editing works offline; "Editor source" setting to use an
  online embed page instead; the frame is pre-warmed and reused.
- Milestone 1: `{{drawio}}` block with an inline Preview of the stored SVG,
  full-size Editor over draw.io's embed protocol with debounced autosave, and a
  Text mirror for search and backlinks.
