// Runs INSIDE the Editor frame, before draw.io's app.min.js. It replaces what
// draw.io's bootstrap.js and index.html normally provide: url parameters,
// path globals, the script loader, storage, and the XHR/fetch of resources
// that the sandboxed blob document cannot resolve. Bundled separately by
// tools/build.mjs into a string and inlined by frameHtml.ts.
//
// The frame has an opaque origin (sandbox without allow-same-origin): no
// localStorage, no cookies, no relative URLs. Everything is served from the
// in-memory map below or, when online, from the jsDelivr mirror.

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

  // Called by the frame document once app.min.js, shapes and stencils are in.
  w.__rdiBoot = () => {
    const App = w.App as { main: () => void } | undefined;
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
    App.main();
  };
})();
