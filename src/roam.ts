// Thin wrappers around window.roamAlphaAPI. Every write is read-merge-write:
// the block is pulled fresh right before the transaction.
import type { RoamPullBlock } from "./roam-types.d.ts";
import { mergeDiagramProps, readDiagram, type DiagramData } from "./schema.ts";
import { buildMirror, withMirror } from "./blockString.ts";
import { expandDiagrams, extractLabels, extractLinks } from "./diagram.ts";
import { mirrorRefs, roamLinkFromHref, type RoamTarget } from "./links.ts";
import type { RefInfo } from "./protocol.ts";
import { escapeRegExp, matchesWords, searchWords, type PageHit } from "./search.ts";

const PULL_PATTERN = "[:block/uid :block/string :block/props]";
const LOG = "[roam-drawio]";

export function pullBlock(uid: string): RoamPullBlock | null {
  try {
    return window.roamAlphaAPI.pull(PULL_PATTERN, [":block/uid", uid]);
  } catch (error) {
    console.warn(LOG, "pull failed", uid, error);
    return null;
  }
}

export function blockString(uid: string): string {
  return pullBlock(uid)?.[":block/string"] ?? "";
}

export function loadDiagram(uid: string): DiagramData {
  const diagram = readDiagram(pullBlock(uid)?.[":block/props"]);
  if (!diagram.instanceId) diagram.instanceId = crypto.randomUUID();
  return diagram;
}

/**
 * Persists a diagram: props (merged over the fresh map) plus the Text mirror
 * spliced into the fresh block string. Only the mirror segment of the string
 * is ever rewritten, so concurrent caption edits are never lost.
 */
export async function saveDiagram(uid: string, diagram: DiagramData): Promise<void> {
  const expanded = await expandDiagrams(diagram.xml);
  const labels = extractLabels(expanded);
  // A block that references itself would show up in its own references.
  const targets = extractLinks(expanded).map(resolveLink).filter((t): t is RoamTarget => t !== null && t.uid !== uid);
  const fresh = pullBlock(uid);
  if (!fresh) throw new Error(`block ${uid} no longer exists`);
  const currentString = fresh[":block/string"] ?? "";
  const nextString = withMirror(currentString, buildMirror([...labels, ...mirrorRefs(labels, targets)]));
  const block: { uid: string; string?: string; props: Record<string, unknown> } = {
    uid,
    props: mergeDiagramProps(fresh[":block/props"], diagram),
  };
  if (nextString !== currentString) block.string = nextString;
  await window.roamAlphaAPI.data.block.update({ block });
}

/** Rewrites only the block string, via a transform over the fresh value. */
export async function updateBlockString(uid: string, transform: (current: string) => string): Promise<boolean> {
  const current = blockString(uid);
  const next = transform(current);
  if (next === current) return false;
  await window.roamAlphaAPI.data.block.update({ block: { uid, string: next } });
  return true;
}

export async function createChildBlock(parentUid: string, string: string): Promise<string> {
  const uid = window.roamAlphaAPI.util.generateUID();
  await window.roamAlphaAPI.data.block.create({
    location: { "parent-uid": parentUid, order: "last" },
    block: { uid, string },
  });
  return uid;
}

export function focusedBlockUid(): string | null {
  return window.roamAlphaAPI.ui.getFocusedBlock()?.["block-uid"] ?? null;
}

/** Roam's dark theme adds Blueprint's `bp3-dark` to <body>; some themes add `rm-dark-theme`. */
export function isDarkTheme(): boolean {
  const classes = [...document.body.classList, ...document.documentElement.classList];
  return classes.includes("bp3-dark") || classes.includes("rm-dark-theme");
}

/**
 * The uid of the block a rendered component belongs to. An inline `((ref))`
 * renders inside `.rm-block-ref[data-uid]`, which must win over the containing
 * block; otherwise Roam's containers carry ids like `block-input-<window>-<uid>`
 * where the uid is the last 9 characters.
 */
export function blockUidFromElement(element: Element): string | null {
  const ref = element.closest<HTMLElement>(".rm-block-ref[data-uid]");
  if (ref?.dataset.uid) return ref.dataset.uid;
  const container = element.closest<HTMLElement>('[id^="block-input-"]');
  const id = container?.id;
  if (!id || id.length < 9) return null;
  return id.slice(-9);
}

type PullWatchCallback = (before: RoamPullBlock | null, after: RoamPullBlock | null) => void;
const watches = new Map<string, PullWatchCallback>();

/** Watches a block's string and props; one watch per uid, idempotent. */
export function watchBlock(uid: string, onChange: () => void): void {
  if (watches.has(uid)) return;
  const callback: PullWatchCallback = () => onChange();
  watches.set(uid, callback);
  try {
    window.roamAlphaAPI.data.addPullWatch(PULL_PATTERN, `[:block/uid "${uid}"]`, callback);
  } catch (error) {
    console.warn(LOG, "addPullWatch failed", uid, error);
    watches.delete(uid);
  }
}

export function unwatchBlock(uid: string): void {
  const callback = watches.get(uid);
  if (!callback) return;
  watches.delete(uid);
  try {
    window.roamAlphaAPI.data.removePullWatch(PULL_PATTERN, `[:block/uid "${uid}"]`, callback);
  } catch (error) {
    console.warn(LOG, "removePullWatch failed", uid, error);
  }
}

export function unwatchAllBlocks(): void {
  for (const uid of [...watches.keys()]) unwatchBlock(uid);
}

export interface DiagramBlockRef {
  uid: string;
  string: string;
  page: string;
  createTime: number;
  editTime: number;
}

/**
 * Every block whose string mentions the component, newest edit first. Runs
 * client-side through `q`. Callers should still filter with `isDiagramBlock`.
 */
export function listDiagramBlocks(): DiagramBlockRef[] {
  try {
    const rows = window.roamAlphaAPI.q(
      `[:find ?uid ?string ?title ?created ?edited
        :where
        [?b :block/string ?string]
        [(clojure.string/includes? ?string "{{drawio")]
        [?b :block/uid ?uid]
        [?b :create/time ?created]
        [?b :edit/time ?edited]
        [?b :block/page ?p]
        [?p :node/title ?title]]`,
    ) as Array<[string, string, string, number, number]>;
    return rows
      .map(([uid, string, page, createTime, editTime]) => ({ uid, string, page, createTime, editTime }))
      .sort((a, b) => b.editTime - a.editTime);
  } catch (error) {
    console.warn(LOG, "listDiagramBlocks failed", error);
    return [];
  }
}

/** Title of the page a block lives on, for the editor title and file names. */
export function pageTitleOfBlock(uid: string): string {
  try {
    const result = window.roamAlphaAPI.q(
      "[:find ?t . :in $ ?u :where [?b :block/uid ?u] [?b :block/page ?p] [?p :node/title ?t]]",
      uid,
    ) as unknown;
    return typeof result === "string" ? result : "";
  } catch {
    return "";
  }
}

export function pageUidByTitle(title: string): string | null {
  try {
    const result = window.roamAlphaAPI.q(
      "[:find ?u . :in $ ?t :where [?p :node/title ?t] [?p :block/uid ?u]]",
      title,
    ) as unknown;
    return typeof result === "string" ? result : null;
  } catch {
    return null;
  }
}

/** What a shape link points at now; null for an ordinary link or a deleted target. */
export function resolveLink(href: string): RoamTarget | null {
  const link = roamLinkFromHref(href);
  if (!link) return null;
  const uid = link.kind === "page" ? pageUidByTitle(link.target) : link.target;
  return uid ? resolveUid(uid) : null;
}

export function resolveUid(uid: string): RoamTarget | null {
  try {
    const entity = window.roamAlphaAPI.pull("[:block/uid :block/string :node/title]", [":block/uid", uid]);
    const title = entity?.[":node/title"];
    if (title !== undefined) return { uid, kind: "page", text: title };
    const string = entity?.[":block/string"];
    return string === undefined ? null : { uid, kind: "block", text: string };
  } catch (error) {
    console.warn(LOG, "resolve failed", uid, error);
    return null;
  }
}

/** The Roam references among a Diagram's shape links, keyed by the link itself. */
export async function refsInDiagram(xml: string): Promise<Record<string, RefInfo>> {
  const refs: Record<string, RefInfo> = {};
  for (const href of extractLinks(await expandDiagrams(xml))) {
    if (!roamLinkFromHref(href)) continue;
    const target = resolveLink(href);
    refs[href] = target ? { kind: target.kind, title: target.text } : { kind: "missing", title: "Deleted page or block" };
  }
  return refs;
}

export function listPages(): PageHit[] {
  try {
    const rows = window.roamAlphaAPI.q("[:find ?title ?uid :where [?p :node/title ?title] [?p :block/uid ?uid]]") as Array<[string, string]>;
    return rows.map(([title, uid]) => ({ title, uid }));
  } catch (error) {
    console.warn(LOG, "listPages failed", error);
    return [];
  }
}

export interface BlockHit {
  uid: string;
  string: string;
  page: string;
}

/** Blocks holding every word of the query, newest edit first. */
export function searchBlocks(query: string, limit: number): BlockHit[] {
  const words = searchWords(query);
  // The database filters on the most selective word, the rest is cheap here.
  const key = words.reduce((a, b) => (b.length > a.length ? b : a), "");
  if (!key) return [];
  const find = (predicate: string, input: string) =>
    window.roamAlphaAPI.q(
      `[:find ?uid ?string ?title ?edited
        :in $ ?key
        :where
        [?b :block/string ?string]
        ${predicate}
        [?b :block/uid ?uid]
        [?b :edit/time ?edited]
        [?b :block/page ?p]
        [?p :node/title ?title]]`,
      input,
    ) as Array<[string, string, string, number]>;
  let rows: Array<[string, string, string, number]>;
  try {
    rows = find("[(re-pattern ?key) ?re] [(re-find ?re ?string)]", `(?i)${escapeRegExp(key)}`);
  } catch (error) {
    console.warn(LOG, "case-insensitive search failed; matching case", error);
    try {
      rows = find("[(clojure.string/includes? ?string ?key)]", query.trim());
    } catch (fallbackError) {
      console.warn(LOG, "searchBlocks failed", fallbackError);
      return [];
    }
  }
  return rows
    .filter(([, string]) => matchesWords(string, words))
    .sort((a, b) => b[3] - a[3])
    .slice(0, limit)
    .map(([uid, string, page]) => ({ uid, string, page }));
}

/** Creates a page and returns its uid (Roam picks its own for a Daily Notes title). */
export async function createPage(title: string): Promise<string> {
  const uid = window.roamAlphaAPI.util.generateUID();
  await window.roamAlphaAPI.data.page.create({ page: { title, uid } });
  return pageUidByTitle(title) ?? uid;
}

export function openInSidebar(uid: string): void {
  void window.roamAlphaAPI.ui.rightSidebar.addWindow({ window: { type: "outline", "block-uid": uid } });
}

export function openInMainWindow(uid: string): void {
  void window.roamAlphaAPI.ui.mainWindow.openBlock({ block: { uid } });
}

/** Uploads a PNG of the diagram and adds it as a child block `![](url)`. */
export async function insertImageChild(parentUid: string, blob: Blob): Promise<string | null> {
  const file = new File([blob], `diagram-${parentUid}.png`, { type: "image/png" });
  const result = await window.roamAlphaAPI.file.upload({ file, toast: { hide: true } });
  const string = typeof result === "string" && result.startsWith("![") ? result : `![](${result})`;
  return createChildBlock(parentUid, string);
}
