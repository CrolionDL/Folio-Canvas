/**
 * Kanban cards (`folio.kind: "kanban"`): the card's Markdown text is the
 * board. Each `## Column` heading starts a column and the list items under it are its cards
 * (`- [ ] item`, `- [x] done`, or `- item` without a box); an indented line continues the card
 * above. Items before the first heading form an untitled first column.
 *
 * Every edit here rewrites only the lines it touches, so the rest of the Markdown keeps its
 * bytes: other text under a column, blank lines and bullet styles stay as they were.
 */

const HEADING = /^#{1,6}\s+(.*)$/;
const ITEM = /^(\s*[-*+]\s+)(?:\[([ xX])\]\s*)?(.*)$/;
const CONTINUATION = /^\s{2,}\S/;

/** @typedef {import("./types").CanvasNode} CanvasNode */
/** @typedef {import("./types").CardUi} CardUi */

/**
 * @typedef {object} KanbanItem
 * @property {number} start First line of the card (inclusive).
 * @property {number} end Line after the card (exclusive).
 * @property {string} prefix The bullet and whitespace before the box.
 * @property {boolean | null} done Checked state; null when the item has no box.
 * @property {string} text The card's text (continuation lines joined with "\n").
 */

/**
 * @typedef {object} KanbanColumn
 * @property {string} title The heading text; "" for an untitled first column.
 * @property {number} head Line of the heading; -1 when the column has none.
 * @property {number} start First line of the column (inclusive).
 * @property {number} end Line after the column (exclusive).
 * @property {KanbanItem[]} items
 */

/**
 * @typedef {object} KanbanBoard
 * @property {string[]} lines The source split into lines.
 * @property {KanbanColumn[]} columns
 */

/** @param {string | null | undefined} text
 * @returns {KanbanBoard}
 */
function parseKanban(text) {
  const lines = String(text ?? "").split("\n");
  /** @type {KanbanColumn[]} */
  const columns = [];
  /** @type {KanbanColumn | null} */
  let column = null;
  /** @type {KanbanItem | null} */
  let item = null;
  lines.forEach((line, index) => {
    const heading = HEADING.exec(line);
    if (heading) {
      if (column) column.end = index;
      column = { title: heading[1].trim(), head: index, start: index, end: lines.length, items: [] };
      columns.push(column);
      item = null;
      return;
    }
    const entry = ITEM.exec(line);
    if (entry) {
      if (!column) {
        column = { title: "", head: -1, start: 0, end: lines.length, items: [] };
        columns.push(column);
      }
      item = {
        start: index, end: index + 1, prefix: entry[1],
        done: entry[2] === undefined ? null : entry[2] !== " ",
        text: entry[3],
      };
      column.items.push(item);
      return;
    }
    if (item && CONTINUATION.test(line)) {
      item.text += "\n" + line.trim();
      item.end = index + 1;
      return;
    }
    // Any other line (a blank, a paragraph) ends the current card but stays in the column.
    item = null;
  });
  return { lines, columns };
}

/** @param {string[]} lines */
const join = (lines) => lines.join("\n");

/** The lines of a card: its first line keeps the bullet and box, the rest are indented.
 * @param {string} prefix
 * @param {boolean | null} done
 * @param {string} text
 * @returns {string[]}
 */
function itemLines(prefix, done, text) {
  const [first, ...rest] = String(text).split("\n");
  const box = done === null ? "" : done ? "[x] " : "[ ] ";
  return [`${prefix}${box}${first}`, ...rest.map((line) => `  ${line}`)];
}

/** @param {string | null | undefined} text
 * @param {number} ci
 * @param {number} ii
 * @returns {{ board: KanbanBoard, column: KanbanColumn | undefined, item: KanbanItem | undefined }}
 */
function locate(text, ci, ii) {
  const board = parseKanban(text);
  const column = board.columns[ci];
  const item = column?.items[ii];
  return { board, column, item };
}

/** @param {string} text
 * @param {number} ci
 * @param {number} ii
 * @returns {string}
 */
function toggleItem(text, ci, ii) {
  const { board, item } = locate(text, ci, ii);
  if (!item || item.done === null) return text;
  const lines = board.lines.slice();
  lines[item.start] = lines[item.start].replace(/\[([ xX])\]/, item.done ? "[ ]" : "[x]");
  return join(lines);
}

/** @param {string} text
 * @param {number} ci
 * @param {number} ii
 * @param {string} value
 * @returns {string}
 */
function setItemText(text, ci, ii, value) {
  const { board, item } = locate(text, ci, ii);
  if (!item) return text;
  const lines = board.lines.slice();
  lines.splice(item.start, item.end - item.start, ...itemLines(item.prefix, item.done, value));
  return join(lines);
}

/** @param {string} text
 * @param {number} ci
 * @param {number} ii
 * @returns {string}
 */
function removeItem(text, ci, ii) {
  const { board, item } = locate(text, ci, ii);
  if (!item) return text;
  const lines = board.lines.slice();
  lines.splice(item.start, item.end - item.start);
  return join(lines);
}

/** Where a new card goes in a column: after its last card, else under its heading.
 * @param {KanbanColumn} column
 * @returns {number}
 */
function insertionLine(column) {
  return column.items.length ? /** @type {KanbanItem} */ (column.items.at(-1)).end : column.head + 1;
}

/** Inserts `lines` as card `index` of column `ci` (the end of the column by default).
 * @param {string} text
 * @param {number} ci
 * @param {number} index
 * @param {string[]} entry
 * @returns {string}
 */
function insertLines(text, ci, index, entry) {
  const board = parseKanban(text);
  const column = board.columns[ci];
  if (!column) return text;
  const at = index < column.items.length ? column.items[index].start : insertionLine(column);
  const lines = board.lines.slice();
  lines.splice(at, 0, ...entry);
  return join(lines);
}

/** @param {string} text
 * @param {number} ci
 * @param {string} value
 * @param {number} [index]
 * @returns {string}
 */
function addItem(text, ci, value, index = Infinity) {
  const column = parseKanban(text).columns[ci];
  if (!column) return text;
  // New cards follow the column's own bullet style and always get a box.
  const prefix = (column.items.at(-1)?.prefix ?? "- ").replace(/^\s+/, "");
  return insertLines(text, ci, index, itemLines(prefix, false, value));
}

/** Moves card `ii` of column `ci` to position `index` of column `to` (positions before the move).
 * @param {string} text
 * @param {number} ci
 * @param {number} ii
 * @param {number} to
 * @param {number} index
 * @returns {string}
 */
function moveItem(text, ci, ii, to, index) {
  const { board, item } = locate(text, ci, ii);
  if (!item || !board.columns[to]) return text;
  const moved = board.lines.slice(item.start, item.end);
  const lines = board.lines.slice();
  lines.splice(item.start, item.end - item.start);
  const target = to === ci && index > ii ? index - 1 : index;
  if (to === ci && target === ii) return text;
  // An untitled first column exists only through its cards: moving its last one away removes it.
  const source = board.columns[ci];
  const vanished = source.head < 0 && source.items.length === 1 && to !== ci;
  return insertLines(join(lines), vanished && to > ci ? to - 1 : to, target, moved);
}

/** @param {string} text
 * @param {number} ci
 * @param {string} title
 * @returns {string}
 */
function renameColumn(text, ci, title) {
  const board = parseKanban(text);
  const column = board.columns[ci];
  const name = String(title).trim();
  if (!column || !name || name === column.title) return text;
  const lines = board.lines.slice();
  if (column.head < 0) lines.splice(column.start, 0, `## ${name}`, "");
  else lines[column.head] = lines[column.head].replace(/^(#{1,6}\s+).*$/, `$1${name}`);
  return join(lines);
}

/** @param {string} text
 * @param {number} ci
 * @returns {string}
 */
function removeColumn(text, ci) {
  const board = parseKanban(text);
  const column = board.columns[ci];
  if (!column) return text;
  const lines = board.lines.slice();
  lines.splice(column.start, column.end - column.start);
  while (lines.length > 1 && lines.at(-1) === "" && lines.at(-2) === "") lines.pop();
  return join(lines);
}

/** Swaps column `ci` with its neighbour (`step` -1 or 1); an untitled first column stays put.
 * @param {string} text
 * @param {number} ci
 * @param {number} step
 * @returns {string}
 */
function moveColumn(text, ci, step) {
  const board = parseKanban(text);
  const a = board.columns[Math.min(ci, ci + step)];
  const b = board.columns[Math.max(ci, ci + step)];
  if (!a || !b || a.head < 0 || b.head < 0) return text;
  /** @param {KanbanColumn} column */
  const core = (column) => {
    let end = column.end;
    while (end > column.start + 1 && board.lines[end - 1].trim() === "") end--;
    return { lines: board.lines.slice(column.start, end), gap: board.lines.slice(end, column.end) };
  };
  const first = core(a);
  const second = core(b);
  const lines = board.lines.slice();
  // The blank lines between the two columns stay between them.
  const gap = first.gap.length ? first.gap : [""];
  lines.splice(a.start, b.end - a.start, ...second.lines, ...gap, ...first.lines, ...second.gap);
  return join(lines);
}

/** @param {string | null | undefined} text
 * @param {string} title
 * @returns {string}
 */
function addColumn(text, title) {
  const source = String(text ?? "");
  const body = source.replace(/\s+$/, "");
  const tail = source.slice(body.length);
  return (body ? `${body}\n\n` : "") + `## ${title}` + (tail.endsWith("\n") ? "\n" : "");
}

/** @param {string} text
 * @param {number} ci
 * @returns {string}
 */
function clearDone(text, ci) {
  const board = parseKanban(text);
  const column = board.columns[ci];
  if (!column) return text;
  const lines = board.lines.slice();
  for (const item of column.items.slice().reverse())
    if (item.done) lines.splice(item.start, item.end - item.start);
  return join(lines);
}

/** @param {string[]} [titles]
 * @returns {string}
 */
function newKanbanText(titles = ["待办", "进行中", "已完成"]) {
  return titles.map((title) => `## ${title}`).join("\n\n");
}

/** What the card shows when it is drawn small: column names and card counts.
 * @param {string | null | undefined} text
 * @returns {string}
 */
function kanbanSummary(text) {
  return parseKanban(text).columns.map((column) => `${column.title || "未命名"} ${column.items.length}`).join(" · ");
}

// ── card UI ─────────────────────────────────────────────────────

/**
 * Draws a kanban card into `body`. `ui` is the card's toolkit from cards.js: element and control
 * helpers, `armOnPress` (in-card buttons act only once the card is selected), `selected()`,
 * `setText(text)` (one undo step), `panel(type, label, anchor, render)` for menus, `state`
 * (kept across redraws) and `markdown(host, text)` for inline Markdown.
 * @param {HTMLElement} body
 * @param {CanvasNode} node
 * @param {CardUi} ui
 */
function renderKanban(body, node, ui) {
  const text = String(node.text ?? "");
  const { columns } = parseKanban(text);
  const doc = body.ownerDocument;
  body.classList.add("folio-kanban");
  const board = ui.el(body, "div", "folio-kb-board");
  /** @param {string} next */
  const save = (next) => {
    if (next !== text) ui.setText(next);
    else ui.redraw();
  };

  columns.forEach((column, ci) => {
    const col = ui.el(board, "section", "folio-kb-col");
    col.dataset.col = String(ci);
    col.setAttribute("aria-label", column.title || "未命名");
    const head = ui.el(col, "header", "folio-kb-head");
    const title = ui.el(head, "div", "folio-kb-title", column.title || "未命名");
    if (!column.title) title.classList.add("is-untitled");
    title.addEventListener("dblclick", (event) => {
      if (!ui.selected()) return;
      event.stopPropagation();
      editTitle(title, ci, column.title);
    });
    ui.el(head, "span", "folio-kb-count", String(column.items.length));
    const more = ui.el(head, "button", "folio-kb-more");
    more.type = "button";
    more.setAttribute("aria-label", "列操作");
    more.title = "列操作";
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
        box.setAttribute("aria-label", item.done ? "标记为未完成" : "标记为完成");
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
      else label.classList.add("is-empty");
      const remove = ui.el(entry, "button", "folio-kb-remove");
      remove.type = "button";
      remove.setAttribute("aria-label", "删除卡片");
      remove.title = "删除卡片";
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
    ui.el(add, "span", null, "添加卡片");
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
  ui.el(addColumnButton, "span", null, "添加列");
  ui.armOnPress(addColumnButton, () => {
    ui.state.renameColumn = columns.length;
    save(addColumn(text, "新列"));
  });

  // A column just added opens its title for typing.
  if (typeof ui.state.renameColumn === "number" && Number.isInteger(ui.state.renameColumn)) {
    const index = ui.state.renameColumn;
    ui.state.renameColumn = null;
    const title = board.querySelector(`.folio-kb-col[data-col="${index}"] .folio-kb-title`);
    if (title && ui.selected()) editTitle(title, index, columns[index]?.title || "");
  }

  /** @param {HTMLElement} entry @param {HTMLElement} label @param {string} value @param {(value: string) => void} done */
  function editItem(entry, label, value, done) {
    const input = ui.control(doc.createElement("textarea"));
    input.className = "folio-kb-input";
    input.value = value;
    input.rows = 1;
    input.setAttribute("aria-label", "卡片内容");
    label.replaceWith(input);
    entry.classList.add("is-editing");
    ui.state.editing = true;
    const grow = () => {
      input.style.removeProperty("height");
      const height = input.scrollHeight;
      input.style.height = height + "px";
    };
    let finished = false;
    const finish = (/** @type {boolean} */ commit) => {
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

  /** @param {Element} title @param {number} ci @param {string} value */
  function editTitle(title, ci, value) {
    const input = ui.control(doc.createElement("input"));
    input.type = "text";
    input.className = "folio-kb-title-input";
    input.value = value;
    input.setAttribute("aria-label", "列名");
    title.replaceWith(input);
    ui.state.editing = true;
    let finished = false;
    const finish = (/** @type {boolean} */ commit) => {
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

  /** @param {HTMLElement} anchor @param {number} ci @param {KanbanColumn} column @param {number} count */
  function columnMenu(anchor, ci, column, count) {
    ui.panel(`kanban-column-${ci}`, column.title || "列操作", anchor, (drawer) => {
      /** @param {string} label @param {string} icon @param {() => void} run @param {boolean} [danger] */
      const action = (label, icon, run, danger = false) => {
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
      const first = action("重命名", "pencil", () => {
        const title = board.querySelector(`.folio-kb-col[data-col="${ci}"] .folio-kb-title`);
        if (title) editTitle(title, ci, column.title);
      });
      if (column.head >= 0 && ci > 0 && columns[ci - 1].head >= 0) action("左移", "arrow-left", () => save(moveColumn(text, ci, -1)));
      if (column.head >= 0 && ci < count - 1) action("右移", "arrow-right", () => save(moveColumn(text, ci, 1)));
      if (column.items.some((item) => item.done)) action("清除已完成", "check-check", () => save(clearDone(text, ci)));
      action("删除列", "trash-2", () => save(removeColumn(text, ci)), true);
      return first;
    });
  }

  /** Drags a card within its column or to another column (the card must be selected).
   * @param {PointerEvent} event
   * @param {HTMLElement} entry
   * @param {number} ci
   * @param {number} ii
   */
  function dragItem(event, entry, ci, ii) {
    if (event.button !== 0 || ui.state.editing || !ui.selected()) return;
    if (/** @type {Element} */ (event.target).closest("input, button, textarea, a")) return;
    event.stopPropagation();
    const startX = event.clientX;
    const startY = event.clientY;
    /** @type {HTMLElement | null} */
    let ghost = null;
    /** @type {{ col: number, index: number } | null} */
    let target = null;
    const line = ui.el(doc.body, "div", "folio-kb-drop-line");
    line.hidden = true;
    /** @param {PointerEvent} e */
    const move = (e) => {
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
        let y = items.length ? /** @type {Element} */ (items.at(-1)).getBoundingClientRect().bottom + 3 : listRect.top + 4;
        for (let k = 0; k < items.length; k++) {
          const r = items[k].getBoundingClientRect();
          if (e.clientY < r.top + r.height / 2) {
            index = k;
            y = r.top - 3;
            break;
          }
        }
        target = { col: Number(/** @type {HTMLElement} */ (list).dataset.col), index };
        Object.assign(line.style, { left: listRect.left + 4 + "px", top: y - 1 + "px", width: listRect.width - 8 + "px" });
        line.hidden = false;
        break;
      }
      if (!target) line.hidden = true;
    };
    const up = () => {
      doc.removeEventListener("pointermove", move, true);
      doc.removeEventListener("pointerup", up, true);
      doc.removeEventListener("pointercancel", up, true);
      line.remove();
      if (!ghost) return;
      ghost.remove();
      entry.classList.remove("is-dragging");
      if (target) save(moveItem(text, ci, ii, target.col, target.index));
    };
    doc.addEventListener("pointermove", move, true);
    doc.addEventListener("pointerup", up, true);
    doc.addEventListener("pointercancel", up, true);
  }
}

export {
  renderKanban,
  parseKanban, toggleItem, setItemText, removeItem, addItem, moveItem, renameColumn, removeColumn,
  moveColumn, addColumn, clearDone, newKanbanText, kanbanSummary,
};
