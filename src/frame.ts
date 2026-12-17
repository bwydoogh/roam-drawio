// Runs INSIDE the Editor frame, before draw.io's app.min.js. It replaces what
// draw.io's bootstrap.js and index.html normally provide: url parameters,
// path globals, the script loader, storage, and the XHR/fetch of resources
// that the sandboxed blob document cannot resolve. Bundled separately by
// tools/build.mjs into a string and inlined by frameHtml.ts.
//
// The frame has an opaque origin (sandbox without allow-same-origin): no
// localStorage, no cookies, no relative URLs. Everything is served from the
// in-memory map below or, when online, from the jsDelivr mirror.

import type { RefInfo } from "./protocol.ts";

export interface FrameConfig {
  ui: string;
  dark: boolean;
  lang: string;
  storage: Record<string, string>;
  /** resources/dia.txt */
  resources: string;
  /** jsDelivr base of the pinned draw.io tag, for anything not bundled. */
  cdn: string;
}

declare global {
  interface Window {
    __rdi: FrameConfig;
    __rdiBoot: () => void;
  }
}

(() => {
  const w = window as unknown as Record<string, unknown> & Window;
  const cfg = w.__rdi;
  const cdn = cfg.cdn.replace(/\/$/, "");
  const post = (message: Record<string, unknown>) => window.parent.postMessage(JSON.stringify(message), "*");

  // --- url parameters (bootstrap.js parses them from location.search) -----
  w.urlParams = {
    embed: "1", proto: "json", configure: "1",
    stealth: "1", pwa: "0", plugins: "0", math: "0",
    ui: cfg.ui, dark: cfg.dark ? "1" : "0", lang: cfg.lang,
    noSaveBtn: "1", noExitBtn: "1", saveAndExit: "0",
    splash: "0", spin: "1", libraries: "1",
  };

  // --- paths and switches --------------------------------------------------
  w.mxLoadResources = false;
  w.mxLoadStylesheets = false;
  // Settings (panel layout, scratchpad, custom libraries) load from and save to
  // the storage shim below, which the host persists in the extension settings.
  w.mxLoadSettings = true;
  w.mxBasePath = "mxgraph";
  w.mxImageBasePath = "mxgraph/images";
  w.DRAWIO_PUBLIC_BUILD = true;
  w.DRAWIO_BASE_URL = cdn;
  w.DRAWIO_SERVER_URL = `${cdn}/`;
  w.DRAWIO_VIEWER_URL = null;
  w.DRAWIO_LIGHTBOX_URL = null;
  w.DRAWIO_LOG_URL = "";
  w.EXPORT_URL = null;
  w.PROXY_URL = null;
  w.NOTIFICATIONS_URL = null;
  w.VSS_CONVERT_URL = null;
  w.ICONSEARCH_PATH = null;
  w.ICON_SERVICE_PATH = null;
  w.DRAW_MATH_URL = `${cdn}/math4`;
  w.DRAWIO_CONFIG = { defaultLibraries: "general;uml;er;bpmn;flowchart;basic;arrows2" };
  w.mxIsElectron = false;

  // --- storage: opaque origins throw on localStorage; keep a mirror instead --
  const store = new Map<string, string>(Object.entries(cfg.storage ?? {}));
  const MAX_MIRRORED = 512 * 1024;
  const shim = {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem(key: string, value: string) {
      value = String(value);
      store.set(key, value);
      if (value.length <= MAX_MIRRORED) post({ event: "rdi-storage", key, value });
    },
    removeItem(key: string) {
      store.delete(key);
      post({ event: "rdi-storage", key, value: null });
    },
    clear() {
      for (const key of [...store.keys()]) shim.removeItem(key);
    },
    key: (index: number) => [...store.keys()][index] ?? null,
    get length() {
      return store.size;
    },
  };
  try {
    Object.defineProperty(window, "localStorage", { value: shim, configurable: true });
  } catch {
    /* fall through: draw.io tolerates a missing storage when isLocalStorage is false */
  }
  w.isLocalStorage = true;
  try {
    Object.defineProperty(document, "cookie", { get: () => "", set: () => {}, configurable: true });
  } catch {
    /* ignore */
  }

  // --- resources served from memory; everything else from the CDN ---------
  const files = new Map<string, string>([["resources/dia.txt", cfg.resources]]);
  const normalize = (url: string) => url.replace(/^\.\//, "").replace(/\?.*$/, "");
  const isAbsolute = (url: string) => /^(https?:|blob:|data:|\/\/)/i.test(url);
  const absolutize = (url: string) => (isAbsolute(url) ? url : `${cdn}/${normalize(url)}`);

  const XHR = XMLHttpRequest.prototype;
  const open = XHR.open;
  const send = XHR.send;
  const SERVED = Symbol("served");
  XHR.open = function (this: XMLHttpRequest & { [SERVED]?: string }, method: string, url: string | URL, ...rest: unknown[]) {
    const key = normalize(String(url));
    if (files.has(key)) {
      this[SERVED] = key;
      return;
    }
    return (open as unknown as (...args: unknown[]) => void).call(this, method, absolutize(String(url)), ...rest);
  } as typeof XHR.open;
  XHR.send = function (this: XMLHttpRequest & { [SERVED]?: string }, body?: Document | XMLHttpRequestBodyInit | null) {
    const key = this[SERVED];
    if (key === undefined) return send.call(this, body);
    const text = files.get(key) ?? "";
    for (const [prop, value] of Object.entries({ readyState: 4, status: 200, statusText: "OK", responseText: text, response: text, responseURL: key })) {
      Object.defineProperty(this, prop, { value, configurable: true });
    }
    // mxXmlRequest only looks at onreadystatechange; fire it on the next tick
    // like a real async request would.
    window.setTimeout(() => {
      this.onreadystatechange?.(new Event("readystatechange"));
      this.onload?.(new ProgressEvent("load"));
    }, 0);
  };
  const realFetch = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    if (typeof input === "string") {
      const key = normalize(input);
      if (files.has(key)) return Promise.resolve(new Response(files.get(key), { status: 200 }));
      return realFetch(absolutize(input), init);
    }
    return realFetch(input, init);
  };

  // --- images: app.min.js inlines nearly all of its icons; the few relative
  // paths left (mxgraph/images/*.gif, images/*.svg) cannot resolve in a blob
  // document. Online they come from the CDN, offline they become invisible
  // instead of a broken-image glyph.
  const BLANK = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";
  const imageUrl = (url: string) => (isAbsolute(url) || url === "" ? url : navigator.onLine ? absolutize(url) : BLANK);
  const srcDescriptor = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src");
  if (srcDescriptor?.set && srcDescriptor.get) {
    const setSrc = srcDescriptor.set;
    Object.defineProperty(HTMLImageElement.prototype, "src", {
      ...srcDescriptor,
      set(this: HTMLImageElement, value: string) {
        const url = imageUrl(String(value));
        // A path the CDN does not have either ends up blank, not broken.
        if (url !== value) this.addEventListener("error", () => setSrc.call(this, BLANK), { once: true });
        setSrc.call(this, url);
      },
    });
    const setAttribute = HTMLImageElement.prototype.setAttribute;
    HTMLImageElement.prototype.setAttribute = function (name: string, value: string) {
      if (name.toLowerCase() === "src") this.src = String(value);
      else setAttribute.call(this, name, value);
    };
  }

  // --- script loader (bootstrap.js's mxscript) ---------------------------
  // The three files App.main loads at boot are inlined before it (shapes,
  // stencils) or deliberately absent (extensions: Mermaid, VSDX, …), so they
  // report success at once. Later lazy loads go to the CDN.
  const PRELOADED = new Set(["js/shapes-14-6-5.min.js", "js/stencils.min.js", "js/extensions.min.js"]);
  w.mxscript = (src: string, onLoad?: () => void, _id?: string, _key?: string, _noWrite?: boolean, onError?: (message: string, error?: unknown) => void) => {
    if (PRELOADED.has(normalize(src))) {
      window.setTimeout(() => onLoad?.(), 0);
      return;
    }
    const script = document.createElement("script");
    script.src = absolutize(src);
    script.onload = () => onLoad?.();
    script.onerror = () => onError?.(`Error loading ${src}`);
    document.head.append(script);
  };
  w.mxinclude = () => {};

  // --- Roam references: shape links of the form ((uid)) or [[Page]] -------
  // They are treated as draw.io "custom links": shown by title, opened by the
  // host, and never resolved against the frame's own URL. draw.io's link icons
  // (off by default) carry the marker; they are overlays, not cells, so they
  // are not part of the Diagram XML.
  type Cell = { value: unknown; overlays?: Array<{ isLinkOverlay?: boolean; rdiHref?: string }> | null };
  type CellState = {
    cell: Cell;
    view: { scale: number };
    overlays?: { visit(visitor: (key: unknown, shape: { overlay: { isLinkOverlay?: boolean; image: { src: string } }; bounds: { x: number; y: number; width: number; height: number } }) => void): void } | null;
  };
  // draw.io is untyped; `any` stays inside this section.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  type Any = any;
  let refs: Record<string, RefInfo> = {};
  let graph: Any = null;
  let markSvg = false;
  const isRef = (href: unknown): href is string => typeof href === "string" && /^(?:\(\([\w-]+\)\)|#?\[\[.+\]\])$/.test(href);

  const REF_COLORS = { page: "#137cbd", block: "#0f9960", missing: "#8a9ba8" };
  const REF_GLYPHS = {
    page: '<path d="M5 3.5h4l2.5 2.5v6.500H5z"/><path d="M8.800 3.500V6.300h2.700"/>',
    block: '<circle cx="5" cy="8" r="1.100" fill="#fff"/><path d="M8 6.500h4M8 9.500h3"/>',
    missing: '<path d="M5.500 5.500l5 5M10.500 5.500l-5 5"/>',
  };
  const refIcon = (kind: RefInfo["kind"]) =>
    `data:image/svg+xml;base64,${btoa(`<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16"><rect x=".5" y=".5" width="15" height="15" rx="4" fill="${REF_COLORS[kind]}"/><g fill="none" stroke="#fff" stroke-width="1.200" stroke-linecap="round" stroke-linejoin="round">${REF_GLYPHS[kind]}</g></svg>`)}`;
  const refInfo = (href: string): RefInfo => refs[href] ?? { kind: href.startsWith("((") ? "block" : "page", title: href };

  /** On the prototype, so draw.io's temporary export graphs behave the same. */
  const patchGraph = (proto: Any) => {
    const { isCustomLink, getAbsoluteUrl, createLinkOverlay, createSvgImageExport } = proto;
    proto.isCustomLink = function (href: string) {
      return isRef(href) || isCustomLink.call(this, href);
    };
    proto.getAbsoluteUrl = function (href: string) {
      return isRef(href) ? href : getAbsoluteUrl.call(this, href);
    };
    proto.createLinkOverlay = function (cell: Cell) {
      const href = this.getLinkForCell(cell);
      if (!isRef(href)) return this.rdiAllLinkIcons ? createLinkOverlay.call(this, cell) : null;
      const overlay = createLinkOverlay.call(this, cell);
      if (overlay) {
        overlay.image = new (w.mxImage as Any)(refIcon(refInfo(href).kind), 16, 16);
        overlay.rdiHref = href;
      }
      return overlay;
    };
    proto.createSvgImageExport = function (...args: unknown[]) {
      const exporter = createSvgImageExport.apply(this, args);
      if (!markSvg) return exporter;
      const draw = exporter.drawCellState;
      exporter.drawCellState = function (state: CellState, canvas: Any) {
        draw.call(this, state, canvas);
        state.overlays?.visit((_key, shape) => {
          if (!shape.overlay.isLinkOverlay || !isRef(graph?.getLinkForCell(state.cell))) return;
          const { x, y, width, height } = shape.bounds;
          const s = state.view.scale;
          canvas.image(x / s, y / s, width / s, height / s, shape.overlay.image.src, true);
        });
      };
      return exporter;
    };
  };

  /** What draw.io sets per instance, after the UI exists. */
  const attachGraph = (instance: Any) => {
    graph = instance;
    // draw.io's own "show link icons" preference still decides for other links.
    graph.rdiAllLinkIcons = graph.showLinkIcons;
    Object.defineProperty(graph, "showLinkIcons", {
      get: () => true,
      set: (value: boolean) => {
        graph.rdiAllLinkIcons = value;
      },
      configurable: true,
    });
    const { getLinkTitle, customLinkClicked } = graph;
    graph.getLinkTitle = (href: string) => (isRef(href) ? refInfo(href).title : getLinkTitle.call(graph, href));
    graph.customLinkClicked = (href: string, cell: Cell) => {
      if (!isRef(href)) return customLinkClicked.call(graph, href, cell);
      post({ event: "openLink", href });
      return true;
    };
    // An undo or the Edit Link dialog can swap one reference for another.
    graph.model.addListener("change", () => {
      const stale = (Object.values(graph.model.cells ?? {}) as Cell[]).some((cell) =>
        cell.overlays?.some((overlay) => overlay.rdiHref !== undefined && overlay.rdiHref !== graph.getLinkForCell(cell)),
      );
      if (stale) redrawRefs();
    });
  };

  /** draw.io only adds or removes link overlays; drop them so they are rebuilt. */
  const redrawRefs = () => {
    if (!graph) return;
    for (const cell of Object.values(graph.model.cells ?? {}) as Cell[]) {
      if (!cell.overlays) continue;
      const others = cell.overlays.filter((overlay) => !overlay.isLinkOverlay);
      cell.overlays = others.length > 0 ? others : null;
    }
    graph.refresh();
  };

  const editableSelection = (): Cell[] => (graph.getSelectionCells() as Cell[]).filter((cell) => !graph.isCellLocked(cell) && graph.isCellEditable(cell));

  const reportSelection = () => {
    // A label still being typed belongs to the shape before we look at it.
    if (graph.isEditing()) graph.stopEditing(false);
    const cells = editableSelection();
    const links = [...new Set(cells.map((cell) => graph.getLinkForCell(cell) as string | null).filter(Boolean))];
    post({ event: "rdi-selection", count: graph.getSelectionCount(), editable: cells.length, links });
  };

  const setLink = (link: string | null, label: string) => {
    let cells = editableSelection();
    const model = graph.model;
    model.beginUpdate();
    try {
      if (cells.length === 0 && link && graph.getSelectionCount() === 0) {
        const at = graph.getCenterInsertPoint(new (w.mxRectangle as Any)(0, 0, 160, 60));
        cells = [graph.insertVertex(graph.getDefaultParent(), null, "", at.x, at.y, 160, 60, "rounded=0;whiteSpace=wrap;html=1;")];
      }
      for (const cell of cells) {
        if (!link && !graph.getLinkForCell(cell)) continue;
        graph.setLinkForCell(cell, link);
        if (!link) continue;
        const text = new DOMParser().parseFromString(String(graph.convertValueToString(cell) ?? ""), "text/html");
        if (text.body.textContent?.trim() || text.querySelector("img")) continue;
        const html = String(graph.getCurrentCellStyle(cell).html ?? "0") === "1";
        graph.cellLabelChanged(cell, html ? (w.mxUtils as Any).htmlEntities(label, false) : label, false);
      }
    } finally {
      model.endUpdate();
    }
    if (cells.length > 0) graph.setSelectionCells(cells);
  };

  // Registered before draw.io's own listener, which rejects unknown actions.
  window.addEventListener("message", (event) => {
    if (event.source !== window.parent || typeof event.data !== "string" || !event.data.startsWith("{")) return;
    let message: { action?: string; format?: string; refs?: Record<string, RefInfo>; link?: string | null; label?: string };
    try {
      message = JSON.parse(event.data);
    } catch {
      return;
    }
    if (message.action === "export") {
      // The Preview SVG carries the icons; a PNG or the user's own export does
      // not. draw.io renders within this event, so the flag is down after it.
      markSvg = message.format === "svg";
      window.setTimeout(() => (markSvg = false), 0);
      return;
    }
    if (!message.action?.startsWith("rdi-")) return;
    event.stopImmediatePropagation();
    if (message.action === "rdi-refs") {
      refs = message.refs ?? {};
      redrawRefs();
    } else if (!graph) return;
    else if (message.action === "rdi-get-selection") reportSelection();
    else if (message.action === "rdi-set-link") setLink(message.link ?? null, message.label ?? "");
  });

  // Called by the frame document once app.min.js, shapes and stencils are in.
  w.__rdiBoot = () => {
    const App = w.App as { main: (onCreated: (ui: Any) => void) => void } | undefined;
    const EditorUi = w.EditorUi as { prototype: Record<string, unknown> } | undefined;
    const registry = w.mxStencilRegistry as { allowEval?: boolean } | undefined;
    if (!App || !EditorUi) {
      post({ event: "rdi-error", message: "draw.io failed to load" });
      return;
    }
    if (registry) registry.allowEval = false;
    // The host's own bar carries Save & close; draw.io's embed buttons stay out.
    EditorUi.prototype.addEmbedButtons = () => {};
    // The host autosaves; draw.io's "all changes will be lost" prompt would
    // otherwise block reloading or leaving Roam while the frame is parked.
    EditorUi.prototype.addBeforeUnloadListener = () => {};
    patchGraph((w.Graph as Any).prototype);
    App.main((ui) => attachGraph(ui.editor.graph));
  };
})();
