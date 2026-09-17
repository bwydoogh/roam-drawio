// The bundled Editor frame: a complete HTML document with draw.io inside.
// Filled in by milestone 2; until then the Editor falls back to the online
// embed page.

export interface FrameOptions {
  ui: string;
  dark: boolean;
  lang: string;
  /** draw.io's localStorage entries saved through the shim. */
  storage: Record<string, string>;
}

export function bundledFrameHtml(_options: FrameOptions): string | null {
  return null;
}
