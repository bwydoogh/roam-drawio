import type { ExtensionAPI } from "./roam-types.d.ts";

export type ThemeSetting = "auto" | "light" | "dark";
export type EditorUi = "min" | "sketch" | "kennedy" | "atlas" | "simple";

export interface Settings {
  maxPreviewHeight: number;
  maxPreviewWidth: number;
  theme: ThemeSetting;
  autosaveDelayMs: number;
  editorUi: EditorUi;
  langCode: string;
  /** "bundled" or a full URL of a draw.io embed page (e.g. https://embed.diagrams.net/). */
  editorSource: string;
  gridMode: boolean;
}

const DEFAULTS: Settings = {
  maxPreviewHeight: 500,
  maxPreviewWidth: 0,
  theme: "auto",
  autosaveDelayMs: 1000,
  editorUi: "min",
  langCode: "en",
  editorSource: "bundled",
  gridMode: true,
};

const EDITOR_UIS: EditorUi[] = ["min", "sketch", "kennedy", "atlas", "simple"];

let api: ExtensionAPI | null = null;

export function initSettings(extensionAPI: ExtensionAPI): void {
  api = extensionAPI;
  extensionAPI.settings.panel.create({
    tabTitle: "Roam Draw.io",
    settings: [
      {
        id: "maxPreviewHeight",
        name: "Maximum preview height (px)",
        description: "Previews use the diagram's natural height up to this limit. Override per block with {{drawio: height=400}}.",
        action: { type: "input", placeholder: String(DEFAULTS.maxPreviewHeight) },
      },
      {
        id: "maxPreviewWidth",
        name: "Maximum preview width (px)",
        description: "Empty or 0 means the block width. Override per block with {{drawio: width=400}}.",
        action: { type: "input", placeholder: "0" },
      },
      {
        id: "theme",
        name: "Theme",
        description: "auto follows Roam's theme.",
        action: { type: "select", items: ["auto", "light", "dark"] },
      },
      {
        id: "autosaveDelayMs",
        name: "Autosave delay (ms)",
        description: "How long to wait after the last change before writing to the graph.",
        action: { type: "input", placeholder: String(DEFAULTS.autosaveDelayMs) },
      },
      {
        id: "editorUi",
        name: "Editor layout",
        description: "draw.io UI theme: min (default), sketch, kennedy, atlas or simple.",
        action: { type: "select", items: EDITOR_UIS },
      },
      {
        id: "langCode",
        name: "Editor language",
        description: "draw.io UI language code, e.g. en, nl, fr, de.",
        action: { type: "input", placeholder: DEFAULTS.langCode },
      },
      {
        id: "editorSource",
        name: "Editor source",
        description: "\"bundled\" runs the draw.io copy shipped with this extension (works offline). A URL such as https://embed.diagrams.net/ loads the online editor instead.",
        action: { type: "input", placeholder: DEFAULTS.editorSource },
      },
      {
        id: "gridMode",
        name: "Grid on by default",
        description: "Open new diagrams with the grid enabled.",
        action: { type: "switch" },
      },
    ],
  });
}

function number(key: keyof Settings, fallback: number): number {
  const raw = api?.settings.get(key);
  const value = typeof raw === "number" ? raw : Number.parseInt(String(raw ?? ""), 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function text(key: keyof Settings, fallback: string): string {
  const raw = api?.settings.get(key);
  return typeof raw === "string" && raw.trim() ? raw.trim() : fallback;
}

export function getSettings(): Settings {
  const theme = api?.settings.get("theme");
  const ui = api?.settings.get("editorUi");
  const grid = api?.settings.get("gridMode");
  return {
    maxPreviewHeight: number("maxPreviewHeight", DEFAULTS.maxPreviewHeight),
    maxPreviewWidth: number("maxPreviewWidth", DEFAULTS.maxPreviewWidth),
    theme: theme === "light" || theme === "dark" ? theme : "auto",
    autosaveDelayMs: number("autosaveDelayMs", DEFAULTS.autosaveDelayMs),
    editorUi: EDITOR_UIS.includes(ui as EditorUi) ? (ui as EditorUi) : DEFAULTS.editorUi,
    langCode: text("langCode", DEFAULTS.langCode),
    editorSource: text("editorSource", DEFAULTS.editorSource),
    gridMode: typeof grid === "boolean" ? grid : DEFAULTS.gridMode,
  };
}

/** Free-form storage for the editor frame's preferences (draw.io's own config). */
const storedKey = (key: string) => `frame_${key.replace(/[^a-z0-9]+/gi, "_")}`;

export function getStored(key: string): string | null {
  const raw = api?.settings.get(storedKey(key));
  return typeof raw === "string" ? raw : null;
}

export function setStored(key: string, value: string | null): void {
  void api?.settings.set(storedKey(key), value ?? "");
}
