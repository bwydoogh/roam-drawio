// Types for the subset of draw.io's embed protocol (embed=1&proto=json) this
// extension uses. Pure; see https://www.drawio.com/doc/faq/embed-mode.

export interface ConfigureAction {
  action: "configure";
  config: Record<string, unknown>;
}

export interface LoadAction {
  action: "load";
  xml: string;
  autosave?: 0 | 1;
  dark?: boolean;
  modified?: string;
  title?: string;
  noSaveBtn?: 0 | 1;
  noExitBtn?: 0 | 1;
  saveAndExit?: 0 | 1;
}

export interface ExportAction {
  action: "export";
  format: "svg" | "xmlsvg" | "png" | "xmlpng" | "xml";
  // Deliberately no `xml`: draw.io would load it with setFileData before
  // exporting, resetting selection, undo history and any gesture in progress.
  // The export always renders what the Editor frame currently holds.
  /** Correlates the matching `export` event; echoed back in `message`. */
  requestId?: string;
  embedImages?: boolean;
  currentPage?: boolean;
  scale?: number;
  border?: number;
  transparent?: boolean;
  background?: string;
  keepTheme?: boolean;
  theme?: "light" | "dark";
  spin?: string;
}

export interface StatusAction {
  action: "status";
  message?: string;
  messageKey?: string;
  modified?: boolean;
}

/** What a shape link points at, for the icon and the link hint in the Editor frame. */
export interface RefInfo {
  kind: "page" | "block" | "missing";
  title: string;
}

// Extension-private actions, answered by frame.ts and never seen by draw.io.
export interface RefsAction { action: "rdi-refs"; refs: Record<string, RefInfo> }
export interface GetSelectionAction { action: "rdi-get-selection" }
/** Puts a link on every selected shape, or on a new one; null removes it. */
export interface SetLinkAction { action: "rdi-set-link"; link: string | null; label: string }

export type HostAction =
  | ConfigureAction
  | LoadAction
  | ExportAction
  | StatusAction
  | RefsAction
  | GetSelectionAction
  | SetLinkAction
  | { action: "exit" };

export interface ConfigureEvent { event: "configure" }
export interface InitEvent { event: "init" }
export interface LoadEvent { event: "load"; xml?: string }
export interface AutosaveEvent { event: "autosave"; xml: string }
export interface SaveEvent { event: "save"; xml: string; exit?: boolean }
export interface ExitEvent { event: "exit"; modified?: boolean }
export interface ExportEvent {
  event: "export";
  format: string;
  /** A data: URI in the requested format. */
  data: string;
  xml?: string;
  message?: Partial<ExportAction>;
}
export interface OpenLinkEvent { event: "openLink"; href: string; target?: string }
/** Extension-private: the frame's localStorage shim mirrors a key to the host. */
export interface StorageEvent { event: "rdi-storage"; key: string; value: string | null }

/** Extension-private: answers `rdi-get-selection`. */
export interface SelectionEvent {
  event: "rdi-selection";
  /** Selected cells, and how many of those may be edited. */
  count: number;
  editable: number;
  /** The distinct links on the editable ones. */
  links: string[];
}

export type EditorEvent =
  | ConfigureEvent
  | InitEvent
  | LoadEvent
  | AutosaveEvent
  | SaveEvent
  | ExitEvent
  | ExportEvent
  | OpenLinkEvent
  | StorageEvent
  | SelectionEvent;

/** Parses a raw postMessage payload; null for anything that is not one of ours. */
export function parseEditorEvent(data: unknown): EditorEvent | null {
  let value: unknown = data;
  if (typeof value === "string") {
    if (!value.startsWith("{")) return null;
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== "object") return null;
  const event = (value as { event?: unknown }).event;
  if (typeof event !== "string") return null;
  return value as EditorEvent;
}

/** Decodes the `data` of an export event into its text (SVG) or bytes (PNG). */
export function decodeDataUri(uri: string): { mime: string; bytes: Uint8Array } {
  const match = /^data:([^;,]+)(;base64)?,(.*)$/s.exec(uri);
  if (!match) throw new Error("not a data: URI");
  const [, mime, b64, payload] = match;
  if (b64) {
    const binary = atob(payload);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return { mime, bytes };
  }
  return { mime, bytes: new TextEncoder().encode(decodeURIComponent(payload)) };
}

export function dataUriToText(uri: string): string {
  return new TextDecoder().decode(decodeDataUri(uri).bytes);
}
