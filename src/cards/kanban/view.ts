import { t } from "../../i18n/index.ts";
import { trackCardDrag } from "../drag.ts";
import type { CanvasNode } from "../../types/canvas.ts";
import type { CardUi } from "../../types/card.ts";
import {
  addColumn, addItem, clearDone, moveColumn, moveItem, parseKanban, removeColumn, removeItem,
  renameColumn, setItemText, toggleItem, type KanbanColumn,
} from "./model.ts";

// ── card UI ─────────────────────────────────────────────────────

/**
 * Draws a kanban card into `body`. `ui` is the card's toolkit from renderCard: element and control
 * helpers, `armOnPress` (in-card buttons act only once the card is selected), `selected()`,
 * `setText(text)` (one undo step), `panel(type, label, anchor, render)` for menus, `state`
 * (kept across redraws) and `markdown(host, text)` for inline Markdown.
 */
function renderKanban(body: HTMLElement, node: CanvasNode, ui: CardUi) {
  const text = String(node.text ?? "");
  const { columns } = parseKanban(text);
  const doc = body.ownerDocument;
  body.classList.add("folio-kanban");
  const board = ui.el(body, "div", "folio-kb-board");
  const save = (next: string) => {
    if (next !== text) ui.setText(next);
    else ui.redraw();
  };

  columns.forEach((column, ci) => {
    const col = ui.el(board, "section", "folio-kb-col");
    const width = node.folio?.laneWidth;
    if (typeof width === "number" && width >= 140 && width <= 640) col.style.flexBasis = width + "px";
    col.dataset.col = String(ci);
    col.setAttribute("aria-label", column.title || t("widget.untitled"));
    const head = ui.el(col, "header", "folio-kb-head");
    const title = ui.el(head, "div", "folio-kb-title", column.title || t("widget.untitled"));
    if (!column.title) title.classList.add("is-untitled");
    title.addEventListener("dblclick", (event) => {
      if (!ui.selected()) return;
      event.stopPropagation();
      editTitle(title, ci, column.title);
    });
    ui.el(head, "span", "folio-kb-count", String(column.items.length));
    const more = ui.el(head, "button", "folio-kb-more");
    more.type = "button";
    more.setAttribute("aria-label", t("widget.columnActions"));
    more.title = t("widget.columnActions");
    ui.icon(more, "more-horizontal");
    ui.armOnPress(more, () => columnMenu(more, ci, column, columns.length));

    const list = ui.el(col, "div", "folio-kb-list");
    list.dataset.col = String(ci);
    column.items.forEach((item, ii) => {
      const entry = ui.el(list, "div", "folio-kb-item");
      entry.dataset.col = String(ci);
      entry.dataset.item = String(ii);
      if (item.done !== null) {
        const box = ui.control(ui.el(entry, "input", "task-list-item-checkbox folio-kb-check"));
        box.type = "checkbox";
        box.checked = item.done;
        box.setAttribute("aria-label", item.done ? t("widget.markAsIncomplete") : t("widget.markAsDone"));
        entry.classList.toggle("is-done", item.done);
        box.addEventListener("click", (event) => {
          event.stopPropagation();
          event.preventDefault();
          save(toggleItem(text, ci, ii));
        });
      }
      const label = ui.el(entry, "div", "folio-kb-text");
      // Continuation lines are indented under their bullet in the source; render them flush.
      if (item.text.trim()) ui.markdown(label, item.text.replace(/\n[ \t]+/g, "\n"));
      else {
        label.dataset.label = t("widget.emptyCard");
        label.classList.add("is-empty");
      }
      const remove = ui.el(entry, "button", "folio-kb-remove");
      remove.type = "button";
      remove.setAttribute("aria-label", t("widget.deleteCard"));
      remove.title = t("widget.deleteCard");
      ui.icon(remove, "x");
      ui.armOnPress(remove, () => save(removeItem(text, ci, ii)));
      entry.addEventListener("dblclick", (event) => {
        if (!ui.selected()) return;
        event.stopPropagation();
        editItem(entry, label, item.text, (value) => save(value ? setItemText(text, ci, ii, value) : removeItem(text, ci, ii)));
      });
      entry.addEventListener("pointerdown", (event) => dragItem(event, entry, ci, ii));
    });
    const add = ui.el(col, "button", "folio-kb-add");
    add.type = "button";
    ui.icon(add, "plus");
    ui.el(add, "span", null, t("widget.addCard"));
    ui.armOnPress(add, () => {
      const draft = ui.el(list, "div", "folio-kb-item is-draft");
      const label = ui.el(draft, "div", "folio-kb-text");
      editItem(draft, label, "", (value) => {
        if (value) save(addItem(text, ci, value));
        else ui.redraw();
      });
    });
  });

  const addColumnButton = ui.el(board, "button", "folio-kb-addcol");
  addColumnButton.type = "button";
  ui.icon(addColumnButton, "plus");
  ui.el(addColumnButton, "span", null, t("widget.addColumn"));
  ui.armOnPress(addColumnButton, () => {
    ui.state.renameColumn = columns.length;
    save(addColumn(text, t("widget.newColumn")));
  });

  // Columns cut off by the card's edge fade out there, so the cut reads as "more this way".
  const edges = () => {
    const more = [];
    if (board.scrollLeft > 1) more.push("left");
    if (board.scrollLeft + board.clientWidth < board.scrollWidth - 1) more.push("right");
    if (more.length) board.dataset.more = more.join(" ");
    else delete board.dataset.more;
  };
  board.addEventListener("scroll", edges, { passive: true });
  const view = doc.defaultView;
  if (view?.ResizeObserver) new view.ResizeObserver(edges).observe(board);
  else edges();

  // A column just added opens its title for typing.
  if (typeof ui.state.renameColumn === "number" && Number.isInteger(ui.state.renameColumn)) {
    const index = ui.state.renameColumn;
    ui.state.renameColumn = null;
    const title = board.querySelector(`.folio-kb-col[data-col="${index}"] .folio-kb-title`);
    if (title && ui.selected()) editTitle(title, index, columns[index]?.title || "");
  }

  function editItem(entry: HTMLElement, label: HTMLElement, value: string, done: (value: string) => void) {
    const input = ui.control(entry.createEl("textarea", { cls: "folio-kb-input" }));
    input.value = value;
    input.rows = 1;
    input.setAttribute("aria-label", t("widget.cardContent"));
    label.replaceWith(input);
    entry.classList.add("is-editing");
    ui.state.editing = true;
    const grow = () => {
      input.style.removeProperty("height");
      const height = input.scrollHeight;
      input.style.height = height + "px";
    };
    let finished = false;
    const finish = (commit: boolean) => {
      if (finished) return;
      finished = true;
      ui.state.editing = false;
      const next = input.value.replace(/\s+$/, "");
      if (commit && next !== value) done(next);
      else if (!commit && !value && entry.classList.contains("is-draft")) ui.redraw();
      else ui.redraw();
    };
    input.addEventListener("input", grow);
    input.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.isComposing) return;
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        finish(true);
      } else if (event.key === "Escape") {
        event.preventDefault();
        finish(false);
      }
    });
    input.addEventListener("blur", () => finish(true));
    grow();
    input.focus({ preventScroll: true });
    input.setSelectionRange(input.value.length, input.value.length);
  }

  function editTitle(title: Element, ci: number, value: string) {
    if (!title.parentElement) return;
    const input = ui.control(title.parentElement.createEl("input", { type: "text", cls: "folio-kb-title-input" }));
    input.value = value;
    input.setAttribute("aria-label", t("widget.columnName"));
    title.replaceWith(input);
    ui.state.editing = true;
    let finished = false;
    const finish = (commit: boolean) => {
      if (finished) return;
      finished = true;
      ui.state.editing = false;
      const next = input.value.trim();
      if (commit && next && next !== value) save(renameColumn(text, ci, next));
      else ui.redraw();
    };
    input.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.isComposing) return;
      if (event.key === "Enter") finish(true);
      else if (event.key === "Escape") finish(false);
    });
    input.addEventListener("blur", () => finish(true));
    input.focus({ preventScroll: true });
    input.select();
  }

  function columnMenu(anchor: HTMLElement, ci: number, column: KanbanColumn, count: number) {
    ui.panel(`kanban-column-${ci}`, column.title || t("widget.columnActions"), anchor, (drawer) => {
      const action = (label: string, icon: string, run: () => void, danger: boolean = false) => {
        const choice = ui.el(drawer, "button", "folio-type-option folio-menu-option");
        choice.type = "button";
        if (danger) choice.classList.add("is-danger");
        ui.icon(choice, icon);
        ui.el(choice, "span", null, label);
        choice.addEventListener("click", (event) => {
          event.stopPropagation();
          ui.closePanel();
          run();
        });
        return choice;
      };
      const first = action(t("widget.rename"), "pencil", () => {
        const title = board.querySelector(`.folio-kb-col[data-col="${ci}"] .folio-kb-title`);
        if (title) editTitle(title, ci, column.title);
      });
      if (column.head >= 0 && ci > 0 && columns[ci - 1].head >= 0) action(t("widget.moveLeft"), "arrow-left", () => save(moveColumn(text, ci, -1)));
      if (column.head >= 0 && ci < count - 1) action(t("widget.moveRight"), "arrow-right", () => save(moveColumn(text, ci, 1)));
      if (column.items.some((item) => item.done)) action(t("widget.clearCompletedCards"), "check-check", () => save(clearDone(text, ci)));
      action(t("widget.deleteColumn"), "trash-2", () => save(removeColumn(text, ci)), true);
      return first;
    });
  }

  /** Drags a card within its column or to another column (the card must be selected). */
  function dragItem(event: PointerEvent, entry: HTMLElement, ci: number, ii: number) {
    if (event.button !== 0 || ui.state.editing || !ui.selected()) return;
    if ((event.target as Element).closest("input, button, textarea, a")) return;
    event.stopPropagation();
    const startX = event.clientX;
    const startY = event.clientY;
    let ghost: HTMLElement | null = null;
    let target: { col: number, index: number } | null = null;
    const line = ui.el(doc.body, "div", "folio-kb-drop-line");
    line.hidden = true;
    const move = (e: PointerEvent) => {
      if (!ghost) {
        if (Math.hypot(e.clientX - startX, e.clientY - startY) < 4) return;
        ghost = ui.el(doc.body, "div", "folio-kb-ghost", entry.textContent.trim().slice(0, 60) || "…");
        entry.classList.add("is-dragging");
      }
      ghost.style.transform = `translate(${e.clientX + 12}px, ${e.clientY + 8}px)`;
      target = null;
      for (const list of board.querySelectorAll(".folio-kb-list")) {
        const rect = list.closest(".folio-kb-col")?.getBoundingClientRect();
        if (!rect) continue;
        if (e.clientX < rect.left || e.clientX > rect.right) continue;
        const items = [...list.querySelectorAll(".folio-kb-item:not(.is-draft)")];
        const listRect = list.getBoundingClientRect();
        let index = items.length;
        let y = items.length ? (items.at(-1) as Element).getBoundingClientRect().bottom + 3 : listRect.top + 4;
        for (let k = 0; k < items.length; k++) {
          const r = items[k].getBoundingClientRect();
          if (e.clientY < r.top + r.height / 2) {
            index = k;
            y = r.top - 3;
            break;
          }
        }
        target = { col: Number((list as HTMLElement).dataset.col), index };
        Object.assign(line.style, { left: listRect.left + 4 + "px", top: y - 1 + "px", width: listRect.width - 8 + "px" });
        line.hidden = false;
        break;
      }
      if (!target) line.hidden = true;
    };
    trackCardDrag(doc, ui.interactionSignal(), move, () => {
      if (ghost && target) save(moveItem(text, ci, ii, target.col, target.index));
    }, () => {
      line.remove();
      ghost?.remove();
      entry.classList.remove("is-dragging");
    });
  }
}

export { renderKanban };
