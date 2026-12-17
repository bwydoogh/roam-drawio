// The Editor: a full-size modal hosting draw.io in an iframe, driven over the
// embed protocol (embed=1&proto=json), autosaving to the block. One Editor at
// a time; the Editor frame itself is created once and parked between sessions
// so the second open is instant.
import { bundledFrameHtml } from "./frameHtml.ts";
import { plainRoamText, refLink, roamLinkFromHref } from "./links.ts";
import { decodeDataUri, dataUriToText, parseEditorEvent, type EditorEvent, type ExportAction, type HostAction, type RefInfo, type SelectionEvent } from "./protocol.ts";
import { closePicker, pickReference } from "./refPicker.ts";
import { insertImageChild, loadDiagram, openInSidebar, pageTitleOfBlock, refsInDiagram, resolveLink, saveDiagram } from "./roam.ts";
import type { DiagramData } from "./schema.ts";
import { AUTOSAVE_DELAY_MS, getSettings, getStored, setStored, type Settings } from "./settings.ts";
import { resolveTheme } from "./theme.ts";

const LOG = "[roam-drawio]";

/** The knobs a frame is created with; changing any of them needs a new frame. */
interface FrameSpec {
  ui: string;
  dark: boolean;
  lang: string;
  /** "Grid on by default"; part of the spec because draw.io reads it at boot. */
  grid: boolean;
}

interface Frame {
  spec: FrameSpec;
  iframe: HTMLIFrameElement;
  origin: string | null;
  ready: Promise<void>;
  listeners: Set<(event: EditorEvent) => void>;
  post(action: HostAction): void;
  dispose(): void;
}

let frame: Frame | null = null;

function frameSpec(settings: Settings): FrameSpec {
  return { ui: settings.editorUi, dark: resolveTheme() === "dark", lang: settings.langCode, grid: settings.gridMode };
}

function sameSpec(a: FrameSpec, b: FrameSpec): boolean {
  return a.ui === b.ui && a.dark === b.dark && a.lang === b.lang && a.grid === b.grid;
}

/** Used only when the Bundled editor cannot be built. */
const ONLINE_EDITOR = "https://embed.diagrams.net/";

function onlineUrl(spec: FrameSpec): string {
  const url = new URL(ONLINE_EDITOR);
  const params: Record<string, string> = {
    embed: "1", proto: "json", configure: "1", spin: "1", libraries: "1",
    ui: spec.ui, dark: spec.dark ? "1" : "0", lang: spec.lang,
    noSaveBtn: "1", noExitBtn: "1", saveAndExit: "0",
  };
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return url.toString();
}

function configureFor(settings: Settings): Record<string, unknown> {
  return {
    compressXml: false,
    settingsName: "roam-drawio",
    autosaveDelay: AUTOSAVE_DELAY_MS,
    suppressNewWindows: true,
    // Only read when draw.io boots, hence `grid` in the FrameSpec: changing
    // the setting rebuilds the frame. A diagram that stores its own grid
    // state keeps it; this is the default for diagrams that do not.
    defaultGridEnabled: settings.gridMode,
    darkColor: "#1e1e1e",
  };
}

/**
 * Moves the frame off-screen. Its geometry is set inline, never left to
 * extension.css: Roam can apply the stylesheet after the frame exists, and an
 * unstyled iframe is 300x150. draw.io clamps its floating windows (Shapes,
 * Format) into the viewport on every resize and never moves them back, so one
 * moment at a small size leaves them piled up in the top-left corner. For the
 * same reason a parked frame keeps the size it last had on screen.
 */
function parkFrame(iframe: HTMLIFrameElement): void {
  iframe.classList.remove("rdi-frame-active");
  iframe.classList.add("rdi-frame-parked");
  const style = iframe.style;
  if (!style.width) {
    style.width = `${Math.max(800, window.innerWidth)}px`;
    style.height = `${Math.max(500, window.innerHeight - 40)}px`;
  }
  Object.assign(style, { position: "fixed", left: "-10000px", top: "0", border: "0", visibility: "hidden", pointerEvents: "none" });
}

function createFrame(spec: FrameSpec): Frame {
  const iframe = document.createElement("iframe");
  parkFrame(iframe);
  iframe.setAttribute("allow", "clipboard-read; clipboard-write");
  let origin: string | null = null;
  let blobUrl: string | null = null;
  const bundled = bundledFrameHtml({ ui: spec.ui, dark: spec.dark, lang: spec.lang, storage: storageSnapshot() });
  if (bundled) {
    iframe.sandbox.add("allow-scripts", "allow-popups", "allow-modals", "allow-downloads");
    blobUrl = URL.createObjectURL(new Blob([bundled], { type: "text/html" }));
    iframe.src = blobUrl;
  } else {
    const url = onlineUrl(spec);
    console.warn(LOG, "bundled editor unavailable, using", url);
    origin = new URL(url).origin;
    iframe.src = url;
  }
  const listeners = new Set<(event: EditorEvent) => void>();
  let resolveReady: () => void = () => {};
  const ready = new Promise<void>((resolve) => {
    resolveReady = resolve;
  });
  const post = (action: HostAction) => {
    iframe.contentWindow?.postMessage(JSON.stringify(action), origin ?? "*");
  };
  const onMessage = (message: MessageEvent) => {
    if (message.source !== iframe.contentWindow) return;
    if (origin && message.origin !== origin) return;
    const event = parseEditorEvent(message.data);
    if (!event) return;
    if (event.event === "configure") post({ action: "configure", config: configureFor(getSettings()) });
    else if (event.event === "init") {
      if (blobUrl) {
        URL.revokeObjectURL(blobUrl);
        blobUrl = null;
      }
      resolveReady();
    } else if (event.event === "rdi-storage") setStored(event.key, event.value);
    for (const listener of [...listeners]) listener(event);
  };
  window.addEventListener("message", onMessage);
  document.body.append(iframe);
  return {
    spec,
    iframe,
    origin,
    ready,
    listeners,
    post,
    dispose() {
      window.removeEventListener("message", onMessage);
      if (blobUrl) URL.revokeObjectURL(blobUrl);
      iframe.remove();
    },
  };
}

/** draw.io's own preferences (`.roam-drawio-config` etc.) as saved through the shim. */
function storageSnapshot(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of [".roam-drawio-config", ".drawio-config", ".scratchpad", ".configuration"]) {
    const value = getStored(key);
    if (value) out[key] = value;
  }
  return out;
}

function ensureFrame(settings: Settings): Frame {
  const spec = frameSpec(settings);
  if (frame && !sameSpec(frame.spec, spec)) {
    frame.dispose();
    frame = null;
  }
  if (!frame) frame = createFrame(spec);
  return frame;
}

/** Creates the frame ahead of time so the first open does not wait for draw.io to boot. */
export function prewarmEditor(): void {
  try {
    ensureFrame(getSettings());
  } catch (error) {
    console.warn(LOG, "prewarm failed", error);
  }
}

export function disposeEditorFrame(): void {
  frame?.dispose();
  frame = null;
}

// ---------------------------------------------------------------------------

export interface EditorHandlers {
  onSaved(uid: string): void;
}

interface Session {
  uid: string;
  initial: DiagramData;
  handlers: EditorHandlers;
  /** True once draw.io confirmed it loaded our XML; nothing is saved before. */
  loaded: boolean;
  /** Latest XML the user produced since the last persisted save. */
  dirtyXml: string | null;
  timer: number | null;
  saving: Promise<void>;
  exports: Map<string, (event: { data: string; xml?: string }) => void>;
  /** The Roam references the Editor frame knows about, by shape link. */
  refs: Record<string, RefInfo>;
  onSelection: ((event: SelectionEvent) => void) | null;
  status: HTMLElement;
  closed: boolean;
}

interface ActiveEditor {
  uid: string;
  container: HTMLElement;
  close: () => Promise<void>;
  session: Session;
}

let active: ActiveEditor | null = null;

/** Room for the reference icon, which sits just outside its shape's corner. */
const REF_ICON_BORDER = 18;

function setStatus(session: Session, text: string): void {
  session.status.textContent = text;
}

function requestExport(f: Frame, session: Session, action: Omit<ExportAction, "action" | "requestId">): Promise<{ data: string; xml?: string }> {
  const requestId = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      session.exports.delete(requestId);
      reject(new Error("export timed out"));
    }, 60_000);
    session.exports.set(requestId, (event) => {
      window.clearTimeout(timeout);
      session.exports.delete(requestId);
      resolve(event);
    });
    f.post({ action: "export", requestId, ...action });
  });
}

/** Writes the given XML plus a fresh SVG of it to the block. Serialised per session. */
function persist(f: Frame, session: Session, xml: string): Promise<void> {
  session.saving = session.saving
    .then(async () => {
      if (session.closed && session.dirtyXml !== xml) return;
      setStatus(session, "Saving…");
      let svg = "";
      try {
        // No `xml` in the export: draw.io answers one with setFileData, which
        // replaces the whole document and drops a drag that is under way.
        const result = await requestExport(f, session, { format: "svg", embedImages: true, currentPage: true, border: Object.keys(session.refs).length > 0 ? REF_ICON_BORDER : 8 });
        svg = dataUriToText(result.data);
      } catch (error) {
        console.warn(LOG, "svg export failed; saving xml only", error);
      }
      const diagram: DiagramData = { ...session.initial, xml, svg: svg || session.initial.svg };
      await saveDiagram(session.uid, diagram);
      session.initial = diagram;
      if (session.dirtyXml === xml) {
        session.dirtyXml = null;
        f.post({ action: "status", messageKey: "allChangesSaved", modified: false });
      }
      setStatus(session, `Saved ${new Date().toLocaleTimeString()}`);
      session.handlers.onSaved(session.uid);
    })
    .catch((error) => {
      console.error(LOG, "save failed", session.uid, error);
      setStatus(session, "Save failed — see console");
    });
  return session.saving;
}

function scheduleSave(f: Frame, session: Session): void {
  if (session.timer !== null) window.clearTimeout(session.timer);
  session.timer = window.setTimeout(() => {
    session.timer = null;
    if (session.dirtyXml !== null) void persist(f, session, session.dirtyXml);
  }, AUTOSAVE_DELAY_MS);
}

async function flush(f: Frame, session: Session): Promise<void> {
  if (session.timer !== null) {
    window.clearTimeout(session.timer);
    session.timer = null;
  }
  if (session.dirtyXml !== null && session.loaded) await persist(f, session, session.dirtyXml);
  await session.saving;
}

function followLink(session: Session, href: string): void {
  const target = resolveLink(href);
  if (target) openInSidebar(target.uid);
  // Includes a Roam URL into another graph, which does not resolve here.
  else if (/^https?:\/\//i.test(href)) window.open(href, "_blank", "noopener");
  else if (roamLinkFromHref(href)) setStatus(session, "That page or block no longer exists");
}

/** Tells the frame about references it does not know yet (typed, pasted, undone). */
async function syncRefs(f: Frame, session: Session, xml: string): Promise<void> {
  const refs = await refsInDiagram(xml);
  if (session.closed) return;
  const changed = Object.entries(refs).some(([href, ref]) => session.refs[href]?.kind !== ref.kind || session.refs[href]?.title !== ref.title);
  if (!changed && Object.keys(refs).length === Object.keys(session.refs).length) return;
  session.refs = refs;
  if (changed) f.post({ action: "rdi-refs", refs });
}

function askSelection(f: Frame, session: Session): Promise<SelectionEvent> {
  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      session.onSelection = null;
      reject(new Error("the editor did not report its selection"));
    }, 5_000);
    session.onSelection = (event) => {
      window.clearTimeout(timeout);
      session.onSelection = null;
      resolve(event);
    };
    f.post({ action: "rdi-get-selection" });
  });
}

/** "Roam reference": pick a page or block for the selected shapes, or for a new one. */
async function addReference(f: Frame, session: Session, dark: boolean): Promise<void> {
  if (!session.loaded) return;
  const selection = await askSelection(f, session);
  if (session.closed) return;
  if (selection.count > 0 && selection.editable === 0) {
    setStatus(session, "The selected shape is locked");
    return;
  }
  const { editable, links } = selection;
  const describe = (href: string) => {
    if (!roamLinkFromHref(href)) return href;
    const target = resolveLink(href);
    return target ? plainRoamText(target.text) || href : "deleted page or block";
  };
  const choice = await pickReference({
    dark,
    heading: editable === 0 ? "new shape" : editable === 1 ? "selected shape" : `${editable} shapes`,
    current: links.length === 0 ? null : links.length === 1 ? describe(links[0]) : `${links.length} different links`,
    ownUid: session.uid,
  });
  if (session.closed) return;
  if (choice && "target" in choice) {
    const { target } = choice;
    const link = refLink(target.uid);
    session.refs = { ...session.refs, [link]: { kind: target.kind, title: target.text } };
    f.post({ action: "rdi-refs", refs: session.refs });
    f.post({ action: "rdi-set-link", link, label: plainRoamText(target.text) });
  } else if (choice) {
    f.post({ action: "rdi-set-link", link: null, label: "" });
  }
  f.iframe.contentWindow?.focus();
}

function handleEvent(f: Frame, session: Session, event: EditorEvent): void {
  if (session.closed) return;
  switch (event.event) {
    case "load":
      session.loaded = true;
      setStatus(session, "");
      // An imported diagram has XML but no Preview yet: render one now.
      if (session.initial.xml && !session.initial.svg) void persist(f, session, session.initial.xml);
      return;
    case "autosave":
      if (!session.loaded) return;
      session.dirtyXml = event.xml;
      void syncRefs(f, session, event.xml);
      setStatus(session, "Unsaved changes");
      scheduleSave(f, session);
      return;
    case "save":
      if (!session.loaded) return;
      session.dirtyXml = event.xml;
      if (session.timer !== null) window.clearTimeout(session.timer);
      session.timer = null;
      void persist(f, session, event.xml);
      if (event.exit) void closeEditor();
      return;
    case "export": {
      const id = event.message?.requestId;
      const resolver = id ? session.exports.get(id) : undefined;
      if (resolver) resolver(event);
      return;
    }
    case "exit":
      void closeEditor();
      return;
    case "openLink":
      followLink(session, event.href);
      return;
    case "rdi-selection":
      session.onSelection?.(event);
      return;
    default:
      return;
  }
}

async function insertAsImage(f: Frame, session: Session, button: HTMLButtonElement): Promise<void> {
  button.disabled = true;
  try {
    const result = await requestExport(f, session, { format: "png", scale: 2, border: 16, transparent: false, currentPage: true });
    const { bytes } = decodeDataUri(result.data);
    await insertImageChild(session.uid, new Blob([bytes as BlobPart], { type: "image/png" }));
    button.textContent = "Image inserted";
  } catch (error) {
    console.error(LOG, "insert as image failed", error);
    button.textContent = "Insert failed";
  } finally {
    window.setTimeout(() => {
      button.textContent = "Insert as image";
      button.disabled = false;
    }, 2000);
  }
}

/**
 * Keeps Roam's right sidebar visible while the Editor is open: the modal
 * gives up exactly the sidebar's width and follows it as the user resizes or
 * closes it.
 */
const SIDEBAR_SELECTORS = ["#right-sidebar", "#roam-right-sidebar-content", ".rm-sidebar-outline", ".sidebar-content"];

function findSidebar(): HTMLElement | null {
  for (const selector of SIDEBAR_SELECTORS) {
    const el = document.querySelector<HTMLElement>(selector);
    if (el) return el;
  }
  return null;
}

function fitBesideSidebar(container: HTMLElement): () => void {
  let watched: HTMLElement | null = null;
  let resize: ResizeObserver | null = null;
  const apply = () => {
    const sidebar = findSidebar();
    if (sidebar !== watched) {
      resize?.disconnect();
      watched = sidebar;
      if (sidebar) {
        resize = new ResizeObserver(apply);
        resize.observe(sidebar);
      }
    }
    const rect = sidebar?.getBoundingClientRect();
    const width = rect && rect.width > 40 && rect.right > window.innerWidth - 4 ? window.innerWidth - rect.left : 0;
    container.style.right = width > 0 ? `${Math.round(width)}px` : "";
    container.classList.toggle("rdi-beside-sidebar", width > 0);
  };
  const mutation = new MutationObserver(apply);
  mutation.observe(document.body, { childList: true, subtree: false, attributes: true, attributeFilter: ["class", "style"] });
  const app = document.querySelector(".roam-app") ?? document.body;
  const appMutation = new MutationObserver(apply);
  appMutation.observe(app, { childList: true, subtree: true, attributes: true, attributeFilter: ["style", "class"] });
  window.addEventListener("resize", apply);
  apply();
  return () => {
    resize?.disconnect();
    mutation.disconnect();
    appMutation.disconnect();
    window.removeEventListener("resize", apply);
  };
}

export function isEditorOpen(): boolean {
  return active !== null;
}

export function openEditor(uid: string, handlers: EditorHandlers): void {
  if (active) {
    if (active.uid === uid) {
      active.container.focus();
      return;
    }
    void closeEditor().then(() => openEditor(uid, handlers));
    return;
  }

  const settings = getSettings();
  const initial = loadDiagram(uid);
  const theme = resolveTheme();
  const container = document.createElement("div");
  container.className = "rdi-modal";
  container.tabIndex = -1;
  container.classList.toggle("rdi-dark", theme === "dark");

  const bar = document.createElement("div");
  bar.className = "rdi-modal-bar";
  const title = document.createElement("span");
  title.className = "rdi-modal-title";
  const pageTitle = pageTitleOfBlock(uid);
  title.textContent = pageTitle ? `draw.io · ${pageTitle}` : "draw.io";
  title.title = `roam-drawio build ${__BUILD_STAMP__}`;
  const status = document.createElement("span");
  status.className = "rdi-modal-status";
  status.textContent = "Loading editor…";
  title.append(status);
  const actions = document.createElement("div");
  actions.className = "rdi-modal-actions";
  const imageButton = document.createElement("button");
  imageButton.className = "bp3-button bp3-minimal";
  imageButton.textContent = "Insert as image";
  imageButton.title = "Upload a PNG of this diagram and add it as a child block";
  const closeButton = document.createElement("button");
  closeButton.className = "bp3-button bp3-minimal rdi-modal-close";
  closeButton.textContent = "Save & close";
  closeButton.onclick = () => void closeEditor();
  const refButton = document.createElement("button");
  refButton.className = "bp3-button bp3-minimal";
  refButton.textContent = "Roam reference";
  refButton.title = "Link the selected shape, or a new one, to a Roam page or block";
  actions.append(refButton, imageButton, closeButton);
  bar.append(title, actions);

  const canvas = document.createElement("div");
  canvas.className = "rdi-modal-canvas";
  container.append(bar, canvas);
  document.body.append(container);

  // The frame is never re-parented: moving an iframe in the DOM reloads its
  // document. It stays in <body> and is laid over the modal's canvas area.
  const f = ensureFrame(settings);
  const place = () => {
    const rect = canvas.getBoundingClientRect();
    Object.assign(f.iframe.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
  };
  const placer = new ResizeObserver(place);
  placer.observe(canvas);
  window.addEventListener("resize", place);
  place();
  f.iframe.classList.replace("rdi-frame-parked", "rdi-frame-active");
  Object.assign(f.iframe.style, { visibility: "", pointerEvents: "" });

  const session: Session = {
    uid,
    initial,
    handlers,
    loaded: false,
    dirtyXml: null,
    timer: null,
    saving: Promise.resolve(),
    exports: new Map(),
    refs: {},
    onSelection: null,
    status,
    closed: false,
  };
  const listener = (event: EditorEvent) => handleEvent(f, session, event);
  f.listeners.add(listener);
  imageButton.onclick = () => void insertAsImage(f, session, imageButton);
  // The online fallback runs without frame.ts, which is what sets the link.
  refButton.hidden = f.origin !== null;
  refButton.onclick = () => {
    addReference(f, session, theme === "dark").catch((error) => {
      console.error(LOG, "reference failed", error);
      setStatus(session, "Could not add the reference — see console");
    });
  };

  void f.ready.then(async () => {
    // Before the diagram, so its icons are right the first time it is drawn.
    try {
      session.refs = await refsInDiagram(initial.xml);
    } catch (error) {
      console.warn(LOG, "could not read the references", error);
    }
    if (session.closed) return;
    if (f.origin === null) f.post({ action: "rdi-refs", refs: session.refs });
    f.post({
      action: "load",
      xml: initial.xml,
      autosave: 1,
      dark: theme === "dark",
      modified: "unsavedChanges",
      title: pageTitle || "Diagram",
      noSaveBtn: 1,
      noExitBtn: 1,
      saveAndExit: 0,
    });
    f.iframe.contentWindow?.focus();
  });

  const unfit = fitBesideSidebar(container);
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape" && !event.defaultPrevented && event.target === container) {
      void closeEditor();
    }
  };
  container.addEventListener("keydown", onKeyDown);

  active = {
    uid,
    container,
    session,
    close: async () => {
      closePicker();
      unfit();
      container.removeEventListener("keydown", onKeyDown);
      await flush(f, session);
      session.closed = true;
      f.listeners.delete(listener);
      // Park the frame with an empty diagram so the next open starts clean
      // and nothing of this block lingers on screen.
      placer.disconnect();
      window.removeEventListener("resize", place);
      if (frame === f) {
        f.post({ action: "load", xml: "", autosave: 0 });
        parkFrame(f.iframe);
      }
      container.remove();
    },
  };
  container.focus();
}

export async function closeEditor(): Promise<void> {
  const current = active;
  if (!current) return;
  active = null;
  await current.close();
}
