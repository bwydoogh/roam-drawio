// roam-drawio — entry point. Roam Depot calls onload/onunload; Depot dev mode
// reloads the module without onunload, so cleanup is idempotent and also
// reachable through window.__roamDrawioCleanup from a previous instance.
import "./styles.css";
import type { ExtensionAPI } from "./roam-types.d.ts";
import { COMPONENT, isDiagramBlock } from "./blockString.ts";
import { closeEditor, disposeEditorFrame, openEditor, prewarmEditor } from "./editor.ts";
import { downloadDiagram, importIntoBlock, pickFile } from "./files.ts";
import { closeGallery, openGallery } from "./gallery.ts";
import { mountPreview, previewClass, refreshAllPreviews, refreshPreviewsFor, sweepPreviews, unmountAllPreviews } from "./preview.ts";
import { blockString, blockUidFromElement, createChildBlock, focusedBlockUid, updateBlockString } from "./roam.ts";
import { initSettings } from "./settings.ts";

const BUTTON_SELECTOR = `button.bp3-button.rm-xparser-default-${COMPONENT}`;
const COMMANDS = {
  insert: "draw.io: Insert diagram here",
  open: "draw.io: Open diagram editor",
  import: "draw.io: Import .drawio file into this block",
  download: "draw.io: Download diagram as .drawio",
  gallery: "draw.io: Show all diagrams (gallery)",
};

let cleanup: (() => void) | null = null;

function toast(message: string): void {
  console.info(`[roam-drawio] ${message}`);
}

const editorHandlers = { onSaved: (uid: string) => refreshPreviewsFor(uid) };
const previewHandlers = { onOpen: (uid: string) => openEditor(uid, editorHandlers) };
const galleryHandlers = { onOpen: (uid: string) => openEditor(uid, editorHandlers) };

function upgradeButton(button: HTMLElement): void {
  if (button.dataset.rdiMounted === "1") return;
  const uid = blockUidFromElement(button);
  if (!uid) return;
  button.dataset.rdiMounted = "1";
  const host = document.createElement("div");
  button.insertAdjacentElement("afterend", host);
  void mountPreview(host, uid, previewHandlers);
}

function scan(root: ParentNode): void {
  root.querySelectorAll<HTMLElement>(BUTTON_SELECTOR).forEach(upgradeButton);
}

const SIDEBAR_ITEM_ID = "rdi-sidebar-gallery";

/** Adds a clickable "draw.io diagrams" row to Roam's left sidebar. Idempotent;
 *  Roam re-renders the sidebar freely, so this is re-run from the observer.
 *  Only top-level nav rows count as anchors: other extensions nest their own
 *  `.log-button` inside widgets. Roam's own rows carry `rm-left-sidebar__*`. */
function ensureSidebarItem(): void {
  if (document.getElementById(SIDEBAR_ITEM_ID)) return;
  const content = document.querySelector<HTMLElement>(".roam-sidebar-content");
  if (!content) return;
  const rows = [...content.querySelectorAll<HTMLElement>(":scope > .log-button")];
  const native = rows.filter((row) => /(^|\s)rm-left-sidebar__/.test(row.className));
  const candidates = native.length > 0 ? native : rows;
  const anchor = candidates[candidates.length - 1] ?? null;

  const item = document.createElement("div");
  item.id = SIDEBAR_ITEM_ID;
  item.className = "log-button rdi-sidebar-item";
  item.setAttribute("role", "button");
  item.tabIndex = 0;
  const icon = document.createElement("span");
  icon.className = "bp3-icon bp3-icon-diagram-tree";
  const text = document.createElement("span");
  text.className = "rdi-sidebar-item-text";
  text.textContent = "draw.io diagrams";
  item.append(icon, text);
  const open = () => openGallery(galleryHandlers);
  item.onclick = open;
  item.onkeydown = (event) => {
    if (event.key === "Enter") open();
  };
  if (anchor) anchor.insertAdjacentElement("afterend", item);
  else content.append(item);
}

/** The focused block, made into a Diagram block if it is empty; else a new child. */
async function targetDiagramBlock(): Promise<string | null> {
  const uid = focusedBlockUid();
  if (!uid) {
    toast("focus a block first");
    return null;
  }
  const current = blockString(uid);
  if (isDiagramBlock(current)) return uid;
  if (current.trim() === "") {
    await updateBlockString(uid, () => `{{${COMPONENT}}}`);
    return uid;
  }
  return createChildBlock(uid, `{{${COMPONENT}}}`);
}

async function insertDiagramHere(): Promise<void> {
  const target = await targetDiagramBlock();
  if (target) openEditor(target, editorHandlers);
}

function openFocused(): void {
  const uid = focusedBlockUid();
  if (!uid) return toast("focus a block first");
  if (!isDiagramBlock(blockString(uid))) return toast("focused block is not a draw.io diagram");
  openEditor(uid, editorHandlers);
}

async function importFocused(): Promise<void> {
  const uid = focusedBlockUid();
  if (!uid) return toast("focus a block first");
  const existing = isDiagramBlock(blockString(uid));
  const file = await pickFile(".drawio,.xml,.svg,.png,application/xml,image/svg+xml,image/png");
  if (!file) return;
  const target = existing ? uid : await targetDiagramBlock();
  if (!target) return;
  if (await importIntoBlock(target, file)) openEditor(target, editorHandlers);
  else window.alert(`${file.name} does not contain a draw.io diagram.`);
}

function downloadFocused(): void {
  const uid = focusedBlockUid();
  if (!uid) return toast("focus a block first");
  if (!isDiagramBlock(blockString(uid))) return toast("focused block is not a draw.io diagram");
  if (!downloadDiagram(uid)) toast("diagram is empty");
}

function onload({ extensionAPI }: { extensionAPI: ExtensionAPI }): void {
  cleanup?.();
  window.__roamDrawioCleanup?.();

  initSettings(extensionAPI);

  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      for (const node of mutation.addedNodes) {
        if (!(node instanceof HTMLElement)) continue;
        if (node.matches(BUTTON_SELECTOR)) upgradeButton(node);
        else scan(node);
      }
    }
    ensureSidebarItem();
  });
  observer.observe(document.body, { childList: true, subtree: true });
  scan(document.body);
  ensureSidebarItem();

  const themeObserver = new MutationObserver(() => refreshAllPreviews());
  themeObserver.observe(document.body, { attributes: true, attributeFilter: ["class"] });

  const sweep = window.setInterval(sweepPreviews, 30_000);
  const prewarm = window.setTimeout(prewarmEditor, 5_000);

  const palette = window.roamAlphaAPI.ui.commandPalette;
  palette.addCommand({ label: COMMANDS.insert, callback: () => void insertDiagramHere() });
  palette.addCommand({ label: COMMANDS.open, callback: openFocused });
  palette.addCommand({ label: COMMANDS.import, callback: () => void importFocused() });
  palette.addCommand({ label: COMMANDS.download, callback: downloadFocused });
  palette.addCommand({ label: COMMANDS.gallery, callback: () => openGallery(galleryHandlers) });

  cleanup = () => {
    observer.disconnect();
    themeObserver.disconnect();
    window.clearInterval(sweep);
    window.clearTimeout(prewarm);
    for (const label of Object.values(COMMANDS)) palette.removeCommand({ label });
    document.getElementById(SIDEBAR_ITEM_ID)?.remove();
    closeGallery();
    void closeEditor().then(disposeEditorFrame);
    unmountAllPreviews();
    document.querySelectorAll<HTMLElement>(`${BUTTON_SELECTOR}[data-rdi-mounted]`).forEach((b) => delete b.dataset.rdiMounted);
    document.querySelectorAll(`.${previewClass()}`).forEach((n) => n.remove());
    cleanup = null;
    delete window.__roamDrawioCleanup;
  };
  window.__roamDrawioCleanup = cleanup;
}

function onunload(): void {
  cleanup?.();
}

export default { onload, onunload };
