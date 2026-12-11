import type { ExtensionAPI } from "./roam-types.d.ts";

export type ThemeSetting = "auto" | "light" | "dark";
export type EditorUi = "min" | "sketch" | "simple" | "kennedy";

export interface Settings {
  maxPreviewHeight: number;
  maxPreviewWidth: number;
  theme: ThemeSetting;
  editorUi: EditorUi;
  langCode: string;
  gridMode: boolean;
}

const DEFAULTS: Settings = {
  maxPreviewHeight: 500,
  maxPreviewWidth: 0,
  theme: "auto",
  editorUi: "min",
  langCode: "en",
  gridMode: true,
};

const EDITOR_UIS: EditorUi[] = ["min", "sketch", "simple", "kennedy"];
/** draw.io UI languages offered in the panel; the first is the default. */
const LANGUAGES = ["en", "nl", "fr", "de", "es", "it", "pt", "ja", "zh"];

/** Wait after the last change before a diagram is written to the graph. */
export const AUTOSAVE_DELAY_MS = 1000;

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
        id: "editorUi",
        name: "Editor layout",
        description: "draw.io UI theme: min (default), sketch, simple or kennedy (classic).",
        action: { type: "select", items: EDITOR_UIS },
      },
      {
        id: "langCode",
        name: "Editor language",
        description: "Language of the draw.io interface. Languages other than English load when you are online.",
        action: { type: "select", items: LANGUAGES },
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

export function getSettings(): Settings {
  const theme = api?.settings.get("theme");
  const ui = api?.settings.get("editorUi");
  const grid = api?.settings.get("gridMode");
  const lang = api?.settings.get("langCode");
  return {
    maxPreviewHeight: number("maxPreviewHeight", DEFAULTS.maxPreviewHeight),
    maxPreviewWidth: number("maxPreviewWidth", DEFAULTS.maxPreviewWidth),
    theme: theme === "light" || theme === "dark" ? theme : "auto",
    editorUi: EDITOR_UIS.includes(ui as EditorUi) ? (ui as EditorUi) : DEFAULTS.editorUi,
    langCode: typeof lang === "string" && LANGUAGES.includes(lang) ? lang : DEFAULTS.langCode,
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
