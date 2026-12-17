// The Reference picker: a search box over the Editor that finds a Roam page or
// block, or creates a page. It only returns the choice; editor.ts applies it.
import { plainRoamText, roamLinkFromHref, type RoamTarget } from "./links.ts";
import { createPage, listPages, pageUidByTitle, resolveUid, searchBlocks, type BlockHit } from "./roam.ts";
import { rankPages } from "./search.ts";

const LOG = "[roam-drawio]";
const MAX_HITS = 20;
/** Shorter queries match half the graph. */
const MIN_BLOCK_QUERY = 3;
const BLOCK_SEARCH_DELAY_MS = 200;

export type PickerChoice = { target: RoamTarget } | { remove: true } | null;

export interface PickerOptions {
  dark: boolean;
  /** Shown above the search box, e.g. "New shape" or "3 shapes". */
  heading: string;
  /** Description of the link now on the selection; null when there is none. */
  current: string | null;
  /** The Diagram block itself, which is never offered. */
  ownUid: string;
}

interface Row {
  icon: string;
  text: string;
  detail?: string;
  creates?: boolean;
  choose(): RoamTarget | null | Promise<RoamTarget | null>;
}

let dismiss: (() => void) | null = null;

export function closePicker(): void {
  dismiss?.();
}

export function pickReference(options: PickerOptions): Promise<PickerChoice> {
  closePicker();
  return new Promise((resolve) => {
    const pages = listPages();
    const backdrop = document.createElement("div");
    backdrop.className = "rdi-picker-backdrop";
    backdrop.classList.toggle("rdi-dark", options.dark);
    const panel = document.createElement("div");
    panel.className = "rdi-picker";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "Roam reference");
    const heading = document.createElement("div");
    heading.className = "rdi-picker-heading";
    heading.textContent = `Roam reference · ${options.heading}`;
    const input = document.createElement("input");
    input.className = "rdi-picker-input";
    input.type = "text";
    input.placeholder = "Search pages and blocks, or paste ((uid))";
    input.setAttribute("role", "combobox");
    input.setAttribute("aria-expanded", "true");
    input.setAttribute("aria-controls", "rdi-picker-list");
    const list = document.createElement("div");
    list.className = "rdi-picker-list";
    list.id = "rdi-picker-list";
    list.setAttribute("role", "listbox");
    panel.append(heading);

    let timer: number | null = null;
    let done = false;
    const finish = (choice: PickerChoice) => {
      if (done) return;
      done = true;
      if (timer !== null) window.clearTimeout(timer);
      backdrop.remove();
      dismiss = null;
      resolve(choice);
    };
    dismiss = () => finish(null);

    if (options.current !== null) {
      const current = document.createElement("div");
      current.className = "rdi-picker-current";
      const label = document.createElement("span");
      label.textContent = `Now: ${options.current}`;
      const remove = document.createElement("button");
      remove.className = "bp3-button bp3-minimal bp3-small";
      remove.textContent = "Remove";
      remove.onclick = () => finish({ remove: true });
      current.append(label, remove);
      panel.append(current);
    }
    panel.append(input, list);
    backdrop.append(panel);

    let rows: Row[] = [];
    let selected = 0;
    let busy = false;
    let showBlocks: (() => void) | null = null;

    const choose = async (row: Row | undefined) => {
      if (!row || busy) return;
      busy = true;
      try {
        const target = await row.choose();
        if (target) finish({ target });
      } catch (error) {
        console.error(LOG, "reference failed", error);
        heading.textContent = "Could not create the page — see console";
      } finally {
        busy = false;
      }
    };

    const highlight = (index: number) => {
      selected = Math.max(0, Math.min(rows.length - 1, index));
      [...list.querySelectorAll(".rdi-picker-row")].forEach((el, i) => {
        el.setAttribute("aria-selected", String(i === selected));
        if (i !== selected) return;
        el.scrollIntoView({ block: "nearest" });
        input.setAttribute("aria-activedescendant", el.id);
      });
    };

    const show = (next: Row[], empty: string) => {
      rows = next;
      list.replaceChildren();
      if (rows.length === 0) {
        const note = document.createElement("div");
        note.className = "rdi-picker-empty";
        note.textContent = empty;
        list.append(note);
        return;
      }
      rows.forEach((row, index) => {
        const el = document.createElement("div");
        el.className = "rdi-picker-row";
        el.id = `rdi-picker-row-${index}`;
        el.setAttribute("role", "option");
        const icon = document.createElement("span");
        icon.className = `bp3-icon bp3-icon-${row.icon}`;
        const text = document.createElement("span");
        text.className = "rdi-picker-text";
        text.textContent = row.text;
        el.append(icon, text);
        if (row.detail) {
          const detail = document.createElement("span");
          detail.className = "rdi-picker-detail";
          detail.textContent = row.detail;
          el.append(detail);
        }
        // Keep the focus in the search box.
        el.onmousedown = (event) => event.preventDefault();
        el.onmousemove = () => {
          if (selected !== index) highlight(index);
        };
        el.onclick = () => void choose(row);
        list.append(el);
      });
      highlight(Math.min(selected, rows.length - 1));
    };

    const pageRow = (title: string, uid: string): Row => ({
      icon: "document",
      text: title,
      choose: () => ({ uid, kind: "page", text: title }),
    });
    const blockRow = (hit: BlockHit): Row => ({
      icon: "dot",
      text: plainRoamText(hit.string, 160) || hit.string,
      detail: hit.page,
      choose: () => ({ uid: hit.uid, kind: "block", text: hit.string }),
    });

    const update = () => {
      if (timer !== null) window.clearTimeout(timer);
      timer = null;
      showBlocks = null;
      selected = 0;
      let query = input.value.trim();
      const pasted = roamLinkFromHref(query);
      if (pasted?.kind === "block") {
        const target = pasted.target === options.ownUid ? null : resolveUid(pasted.target);
        const row = target && (target.kind === "page" ? pageRow(target.text, target.uid) : blockRow({ uid: target.uid, string: target.text, page: "" }));
        show(row ? [row] : [], "No page or block with that uid");
        return;
      }
      if (pasted?.kind === "page" && query.startsWith("[[")) query = pasted.target;
      if (!query) return show([], "Type to search");

      const pageRows = rankPages(pages, query, MAX_HITS).map((page) => pageRow(page.title, page.uid));
      const create: Row[] = pages.some((page) => page.title === query)
        ? []
        : [{
            icon: "add",
            creates: true,
            text: `New page: ${query}`,
            choose: async () => ({ uid: pageUidByTitle(query) ?? (await createPage(query)), kind: "page", text: query }),
          }];
      show([...pageRows, ...create], "");
      if (query.length < MIN_BLOCK_QUERY) return;
      showBlocks = () => {
        if (timer !== null) window.clearTimeout(timer);
        timer = null;
        showBlocks = null;
        const blocks = searchBlocks(query, MAX_HITS + 1).filter((hit) => hit.uid !== options.ownUid).slice(0, MAX_HITS);
        // With only "New page" on offer the highlight moves on to the first block.
        show([...pageRows, ...blocks.map(blockRow), ...create], "");
      };
      timer = window.setTimeout(showBlocks, BLOCK_SEARCH_DELAY_MS);
    };

    input.oninput = update;
    backdrop.onmousedown = (event) => {
      if (event.target === backdrop) finish(null);
    };
    // Nothing typed here may reach Roam's own shortcuts.
    backdrop.onkeydown = (event) => {
      event.stopPropagation();
      if (event.isComposing) return;
      if (event.key === "Escape") finish(null);
      else if (event.key === "ArrowDown") highlight(selected + 1);
      else if (event.key === "ArrowUp") highlight(selected - 1);
      else if (event.key === "Enter" && event.target === input) {
        // Never create a page before the blocks that match had a chance to show.
        if (showBlocks && rows[selected]?.creates) showBlocks();
        else void choose(rows[selected]);
      }
      else return;
      event.preventDefault();
    };
    document.body.append(backdrop);
    update();
    input.focus();
  });
}
