/** @typedef {import("./types").CanvasNode} CanvasNode */
/** @typedef {import("./types").FolioNodeData} FolioNodeData */
/** @typedef {import("./types").CalendarNote} CalendarNote */
/** @typedef {import("./types").CalendarDayStyle} CalendarDayStyle */
/** @typedef {import("./types").CalendarItem} CalendarItem */
/** @typedef {import("./types").CalendarUi} CalendarUi */

/**
 * Calendar cards (`folio.kind: "calendar"`). The calendar's own data
 * lives in `folio`: `notes` ({id, date, text, color?, importance?, done?}), `days` (per-date colour,
 * importance, picture), `title`, `anchor` (the month or week shown), `mode` ("month" or "week";
 * weeks start on Monday) and `locked`. The card text mirrors the notes as a dated list, so core
 * Canvas shows something readable.
 *
 * To-dos in other text cards that carry a due date in the Tasks plugin form
 * (`- [ ] text 📅 2026-10-21`) appear on their day too.
 */

/** @param {number} n */
const pad2 = (n) => String(n).padStart(2, "0");
/** @param {unknown} value */
const isISO = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
const DAY_MS = 86400000;
/** Days since 1970-01-01 for a YYYY-MM-DD date (out-of-range parts roll over, as in Date.UTC). */
/** @param {string} iso */
const dayIndex = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / DAY_MS;
/** @param {number} index */
const dateOfIndex = (index) => new Date(index * DAY_MS).toISOString().slice(0, 10);
/** @param {string} iso @param {number} n */
const addDays = (iso, n) => dateOfIndex(dayIndex(iso) + n);
const todayISO = (now = new Date()) => `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
/** 0 = Monday … 6 = Sunday. */
/** @param {string} iso */
const weekday = (iso) => (new Date(dayIndex(iso) * DAY_MS).getUTCDay() + 6) % 7;
/** @param {string} iso */
const weekStart = (iso) => addDays(iso, -weekday(iso));
/** @param {string} iso */
const monthStart = (iso) => `${iso.slice(0, 7)}-01`;

const IMPORTANCE = ["low", "medium", "high"];
/** @param {unknown} value @returns {value is Record<string, unknown>} */
const plain = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

/** @param {FolioNodeData} [folio] */
function readCalendar(folio = {}) {
  const notes = Array.isArray(folio.notes) ? folio.notes.filter((note) => plain(note) && isISO(note.date)) : [];
  return {
    notes,
    days: plain(folio.days) ? folio.days : {},
    title: typeof folio.title === "string" && folio.title ? folio.title : "日历",
    anchor: isISO(folio.anchor) ? folio.anchor : null,
    mode: folio.mode === "week" ? "week" : "month",
    locked: folio.locked === true,
  };
}

/** The dates a calendar shows: six weeks around its month, or its one week. */
/** @param {string} anchor @param {string} mode */
function visibleDays(anchor, mode) {
  const start = mode === "week" ? weekStart(anchor) : weekStart(monthStart(anchor));
  return Array.from({ length: mode === "week" ? 7 : 42 }, (_, i) => addDays(start, i));
}

/** The anchor one page back or on. */
/** @param {string} anchor @param {string} mode @param {number} step */
function stepAnchor(anchor, mode, step) {
  if (mode === "week") return addDays(anchor, 7 * step);
  return monthStart(addDays(monthStart(anchor), step < 0 ? -1 : 32));
}

/** @param {string} iso */
function monthLabel(iso) {
  return `${Number(iso.slice(0, 4))}年${Number(iso.slice(5, 7))}月`;
}

/** @param {string} iso */
function weekLabel(iso) {
  const start = weekStart(iso);
  const end = addDays(start, 6);
  /** @param {string} day */
  const short = (day) => `${Number(day.slice(5, 7))}月${Number(day.slice(8))}日`;
  return `${short(start)} – ${start.slice(5, 7) === end.slice(5, 7) ? `${Number(end.slice(8))}日` : short(end)}`;
}

/** What core Canvas shows: the notes by date (struck through when done). */
/** @param {string} title @param {CalendarNote[]} notes */
function calendarText(title, notes) {
  let text = "### 📅 " + title;
  for (const note of [...notes].sort(byDate)) {
    const body = note.done ? "~~" + note.text + "~~" : note.text;
    text += "\n- " + note.date + " " + body;
  }
  return text;
}

/** Orders ISO dates oldest first; equal dates keep their order. */
/** @param {{date:string}} a @param {{date:string}} b */
function byDate(a, b) {
  return a.date < b.date ? -1 : a.date > b.date ? 1 : 0;
}

/** @returns {{type:"text",text:string,folio:{kind:"calendar"}}} */
function newCalendarFields() {
  return { type: "text", text: calendarText("日历", []), folio: { kind: "calendar" } };
}

/**
 * Applies `change` to a copy of the calendar's `folio` and returns the node fields to write: the new
 * `folio`, and the text when the notes or title changed. View state (anchor, mode, lock) leaves the
 * text alone.
 */
/** @param {CanvasNode} node @param {(data:FolioNodeData)=>void} change */
function calendarPatch(node, change) {
  const folio = { ...(plain(node.folio) ? node.folio : {}) };
  change(folio);
  const before = readCalendar(node.folio);
  const after = readCalendar(folio);
  const textual = JSON.stringify([before.title, before.notes]) !== JSON.stringify([after.title, after.notes]);
  return textual ? { folio, text: calendarText(after.title, after.notes) } : { folio };
}

function noteId() {
  return (typeof crypto === "object" && crypto.randomUUID?.().replaceAll("-", "").slice(0, 12))
    || `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

/** The fields of a day style the calendar manages. */
const DAY_FIELDS = ["color", "importance", "image"];

/** Stores `value` under `key`, or removes the key when `value` has no fields. */
/** @template {object} T @param {T} target @param {keyof T} key @param {T[keyof T] & object} value */
function setOrRemove(target, key, value) {
  if (Object.keys(value).length === 0) delete target[key];
  else target[key] = value;
}

/** Day style with empty fields dropped; null when nothing is left. */
/** @param {CalendarDayStyle} style */
function cleanDay(style) {
  const out = {};
  if (style.color) out.color = style.color;
  if (style.importance && IMPORTANCE.includes(style.importance)) out.importance = style.importance;
  if (style.image) out.image = style.image;
  return Object.keys(out).length ? out : null;
}

// ── to-dos with a due date, in any text card ────────────────────

/** A list item with a checkbox: the bullet, the box's mark and the spaces after it. */
const CHECKBOX = /^\s*[-*+]\s+\[(.)\]\s+/u;
/** A due date in the Tasks plugin's form, the calendar emoji then YYYY-MM-DD. */
const DUE_DATE = /📅\s*(\d{4}-\d{2}-\d{2})/u;

/** The checkbox mark, the text around the due date, and the date of one line; null if it has none. */
/** @param {string} line */
function dueTask(line) {
  const box = CHECKBOX.exec(line);
  if (!box) return null;
  const body = line.slice(box[0].length);
  const due = DUE_DATE.exec(body);
  if (!due) return null;
  const before = body.slice(0, due.index).trimEnd();
  const after = body.slice(due.index + due[0].length);
  return { mark: box[1], text: before + after, date: due[1] };
}

/** @param {CanvasNode} node @returns {CalendarItem[]} */
function datedTasks(node) {
  if (node?.type !== "text" || typeof node.text !== "string" || !node.text.includes("📅")) return [];
  const out = [];
  const lines = node.text.split("\n");
  for (let index = 0; index < lines.length; index++) {
    const task = dueTask(lines[index]);
    if (!task || !isISO(task.date)) continue;
    const label = task.text.replace(/[*_`~=]|\[\[|\]\]/g, "").trim() || "未命名";
    out.push({ key: node.id + ":" + index, date: task.date, label, done: task.mark !== " ", color: node.color, task: { nodeId: node.id, line: index } });
  }
  return out;
}

/** @param {string|undefined} text @param {number} line @param {string} date */
function moveTaskDate(text, line, date) {
  const lines = String(text).split("\n");
  const current = lines[line];
  const due = current ? DUE_DATE.exec(current) : null;
  if (due) lines[line] = current.slice(0, due.index) + "📅 " + date + current.slice(due.index + due[0].length);
  return lines.join("\n");
}

/** @param {string|undefined} text @param {number} line */
function toggleTaskLine(text, line) {
  const lines = String(text).split("\n");
  const current = lines[line];
  if (current && /^\s*(?:[-*+]|\d+[.)])\s+\[(.)\]/.test(current))
    lines[line] = current.replace(/\[(.)\]/, (_, mark) => (mark === " " ? "[x]" : "[ ]"));
  return lines.join("\n");
}

/** The source line of each to-do box in rendered order, skipping fenced code. */
/** @param {string|undefined} text */
function taskLines(text) {
  /** @type {number[]} */
  const out = [];
  /** @type {string|null} */
  let fence = null;
  String(text ?? "").split("\n").forEach((line, index) => {
    const marker = /^\s*(`{3,}|~{3,})/.exec(line);
    if (marker) {
      if (!fence) fence = marker[1][0];
      else if (marker[1][0] === fence) fence = null;
      return;
    }
    if (!fence && /^\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+\[(.)\]/.test(line)) out.push(index);
  });
  return out;
}

/** Everything a calendar shows: its notes and the dated to-dos in other cards, by day. */
/** @param {CanvasNode} node @param {CanvasNode[]} [nodes] */
function calendarItems(node, nodes = []) {
  const { notes } = readCalendar(node.folio);
  /** @type {CalendarItem[]} */
  const items = notes.map((note) => ({
    key: note.id, date: note.date, label: note.text || "未命名", color: note.color,
    importance: note.importance, done: note.done === true, note,
  }));
  for (const other of nodes) if (other.id !== node.id) items.push(...datedTasks(other));
  return items.sort((a, b) => byDate(a, b) || a.label.localeCompare(b.label));
}

// ── card UI ─────────────────────────────────────────────────────

const WEEKDAYS = ["一", "二", "三", "四", "五", "六", "日"];
/** @type {Record<string,string>} */
const IMPORTANCE_LABELS = { "": "无", low: "低", medium: "中", high: "高" };
const COLOR_CHOICES = ["", "1", "2", "3", "4", "5", "6"];
const COLOR_NAMES = ["无颜色", "红", "橙", "黄", "绿", "青", "紫"];

/**
 * Draws a calendar card into `body`. Besides the kanban toolkit (see kanban.js), `ui` offers
 * `change(fn)` (edit `folio` as one undo step), `view(fn)` (paging: saved without an undo step),
 * `nodes()`, `patchNode(id, fields)`, `reveal(id)`, `presetColor(c)` and `optionStrip`.
 */
/** @param {HTMLElement} body @param {CanvasNode} node @param {CalendarUi} ui */
function renderCalendar(body, node, ui) {
  const data = readCalendar(node.folio);
  const doc = body.ownerDocument;
  const today = todayISO();
  const anchor = data.anchor || today;
  const { mode, locked } = data;
  body.classList.add("folio-calendar");

  const head = ui.el(body, "header", "folio-cal-head");
  const title = ui.el(head, "div", "folio-cal-title", data.title);
  title.addEventListener("dblclick", (event) => {
    if (!ui.selected()) return;
    event.stopPropagation();
    inlineInput(title, typeof node.folio?.title === "string" ? node.folio.title : "", "日历标题", (value) =>
      ui.change((folio) => { if (value) folio.title = value; else delete folio.title; }));
  });
  const period = ui.el(head, "button", "folio-cal-period", mode === "month" ? monthLabel(anchor) : weekLabel(anchor));
  period.type = "button";
  period.title = locked ? "已锁定翻页" : "跳到某月";
  period.disabled = locked;
  ui.armOnPress(period, () => jumpMonth(period));
  ui.el(head, "div", "folio-cal-spacer");
  const nav = ui.el(head, "div", "folio-cal-nav");
  /** @param {string} label @param {string|null} icon @param {string|null} text @param {()=>void} run */
  const navButton = (label, icon, text, run, disabled = false) => {
    const button = ui.el(nav, "button", "folio-cal-btn");
    button.type = "button";
    button.setAttribute("aria-label", label);
    button.title = label;
    if (icon) ui.icon(button, icon);
    if (text) ui.el(button, "span", null, text);
    button.disabled = disabled;
    ui.armOnPress(button, run);
    return button;
  };
  navButton(mode === "month" ? "上个月" : "上一周", "chevron-left", null,
    () => ui.view((folio) => { folio.anchor = stepAnchor(anchor, mode, -1); }), locked);
  navButton("今天", null, "今天", () => ui.view((folio) => { delete folio.anchor; }), locked);
  navButton(mode === "month" ? "下个月" : "下一周", "chevron-right", null,
    () => ui.view((folio) => { folio.anchor = stepAnchor(anchor, mode, 1); }), locked);
  const lock = navButton(locked ? "解除锁定" : "锁定翻页", locked ? "lock" : "lock-open", null,
    () => ui.view((folio) => { if (locked) delete folio.locked; else folio.locked = true; }));
  lock.setAttribute("aria-pressed", String(locked));
  const segment = ui.el(head, "div", "folio-cal-seg");
  segment.setAttribute("role", "group");
  segment.setAttribute("aria-label", "视图");
  for (const [value, label] of [["month", "月"], ["week", "周"]]) {
    const option = ui.el(segment, "button", "folio-cal-segbtn", label);
    option.type = "button";
    option.setAttribute("aria-pressed", String(mode === value));
    ui.armOnPress(option, () => {
      if (value !== mode) ui.view((folio) => { if (value === "week") folio.mode = "week"; else delete folio.mode; });
    });
  }

  const names = ui.el(body, "div", "folio-cal-weekdays");
  WEEKDAYS.forEach((name, i) => ui.el(names, "div", i >= 5 ? "folio-cal-wd is-weekend" : "folio-cal-wd", name));
  const grid = ui.el(body, "div", "folio-cal-grid");
  grid.dataset.mode = mode;
  /** @type {Map<string, CalendarItem[]>} */
  const byDay = new Map();
  for (const item of calendarItems(node, ui.nodes())) {
    const list = byDay.get(item.date) || [];
    list.push(item);
    byDay.set(item.date, list);
  }
  for (const date of visibleDays(anchor, mode)) {
    const cell = ui.el(grid, "div", "folio-cal-cell");
    cell.dataset.date = date;
    if (date === today) cell.classList.add("is-today");
    if (mode === "month" && date.slice(0, 7) !== anchor.slice(0, 7)) cell.classList.add("is-out");
    if (weekday(date) >= 5) cell.classList.add("is-weekend");
    const style = data.days[date];
    if (style?.color) {
      cell.classList.add("has-color");
      cell.style.setProperty("--folio-day-color", ui.presetColor(style.color));
    }
    if (style?.importance && IMPORTANCE.includes(style.importance)) cell.dataset.importance = style.importance;
    if (style?.image) {
      const url = ui.imageUrl?.(style.image);
      if (url) {
        cell.classList.add("has-image");
        cell.style.backgroundImage = `linear-gradient(180deg, rgb(0 0 0 / 4%), rgb(0 0 0 / 52%)), url("${url.replace(/"/g, "%22")}")`;
      }
    }
    const top = ui.el(cell, "div", "folio-cal-top");
    ui.el(top, "span", "folio-cal-daynum", String(Number(date.slice(8))));
    if (mode === "week") ui.el(top, "span", "folio-cal-daymonth", `${Number(date.slice(5, 7))}月`);
    const add = ui.el(top, "button", "folio-cal-add");
    add.type = "button";
    add.setAttribute("aria-label", "添加记事");
    add.title = "添加记事";
    ui.icon(add, "plus");
    ui.armOnPress(add, () => noteEditor(cell, { id: noteId(), date, text: "" }, true));
    cell.addEventListener("contextmenu", (event) => {
      if (/** @type {Element} */ (event.target).closest(".folio-cal-chip")) return;
      event.preventDefault();
      event.stopPropagation();
      ui.select();
      dayMenu(cell, date, style);
    });
    cell.addEventListener("dblclick", (event) => {
      if (!ui.selected() || /** @type {Element} */ (event.target).closest(".folio-cal-chip, button")) return;
      event.stopPropagation();
      noteEditor(cell, { id: noteId(), date, text: "" }, true);
    });

    const items = byDay.get(date) || [];
    const open = ui.state.openDay === date;
    const list = ui.el(cell, "div", "folio-cal-items");
    for (const item of items) chip(list, item);
    const more = ui.el(list, "button", "folio-cal-more", "收起");
    more.type = "button";
    more.hidden = !open;
    ui.armOnPress(more, () => {
      ui.state.openDay = open ? null : date;
      ui.redraw();
    });
    cell.classList.toggle("is-expanded", open);
    if (!open && items.length) fitDay(list, more, items.length, mode === "week" ? Infinity : 3);
  }

  /**
   * Shows as many chips as the day has room for (at most `max`) and counts the rest on the
   * "more" link. A board drawn in a background tab has no layout yet; it keeps `max`.
   */
  /** @param {HTMLElement} list @param {HTMLElement} more @param {number} count @param {number} max */
  function fitDay(list, more, count, max) {
    const chips = /** @type {HTMLElement[]} */ ([...list.querySelectorAll(".folio-cal-chip")]);
    let shown = Math.min(count, max);
    const paint = () => {
      chips.forEach((el, i) => { el.hidden = i >= shown; });
      more.hidden = shown >= count;
      more.textContent = `还有 ${count - shown} 项`;
    };
    paint();
    if (!list.getClientRects().length || !list.clientHeight) return;
    while (shown > 0 && list.scrollHeight > list.clientHeight + 1) {
      shown -= 1;
      paint();
    }
  }

  /** @param {HTMLElement} parent @param {CalendarItem} item */
  function chip(parent, item) {
    const el = ui.el(parent, "div", "folio-cal-chip");
    el.dataset.key = item.key;
    if (item.color) el.style.setProperty("--folio-chip-color", ui.presetColor(item.color));
    if (item.importance) el.dataset.importance = item.importance;
    if (item.done) el.classList.add("is-done");
    if (item.task) {
      el.classList.add("is-task");
      const box = ui.control(ui.el(el, "input", "task-list-item-checkbox folio-cal-check"));
      box.type = "checkbox";
      box.checked = item.done;
      box.setAttribute("aria-label", item.done ? "标记为未完成" : "标记为完成");
      box.addEventListener("click", (event) => {
        event.stopPropagation();
        event.preventDefault();
        const source = ui.nodes().find((n) => n.id === item.task.nodeId);
        if (source) ui.patchNode(source.id, { text: toggleTaskLine(source.text, item.task.line) });
      });
    }
    ui.el(el, "span", "folio-cal-chip-label", item.label);
    el.title = item.task ? `${item.label} · 来自其他卡片` : item.label;
    el.addEventListener("dblclick", (event) => {
      if (!ui.selected()) return;
      event.stopPropagation();
      if (item.note) noteEditor(el.closest(".folio-cal-cell"), item.note, false);
      else ui.reveal(item.task.nodeId);
    });
    el.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      event.stopPropagation();
      ui.select();
      itemMenu(el, item);
    });
    el.addEventListener("pointerdown", (event) => dragChip(event, el, item));
  }

  /** @param {CalendarItem} item @param {string} date */
  function moveItem(item, date) {
    if (!isISO(date) || item.date === date) return;
    if (item.note) ui.change((folio) => { folio.notes = notesOf(folio).map((n) => (n.id === item.note.id ? { ...n, date } : n)); });
    else if (item.task) {
      const source = ui.nodes().find((n) => n.id === item.task.nodeId);
      if (source) ui.patchNode(source.id, { text: moveTaskDate(source.text, item.task.line, date) });
    }
  }

  /** @param {PointerEvent} event @param {HTMLElement} el @param {CalendarItem} item */
  function dragChip(event, el, item) {
    if (event.button !== 0 || !ui.selected() || /** @type {Element} */ (event.target).closest("input")) return;
    event.stopPropagation();
    const startX = event.clientX;
    const startY = event.clientY;
    /** @type {HTMLElement | null} */
    let ghost = null;
    /** @type {HTMLElement | null} */
    let over = null;
    /** @param {PointerEvent} e */
    const move = (e) => {
      if (!ghost) {
        if (Math.hypot(e.clientX - startX, e.clientY - startY) < 4) return;
        ghost = ui.el(doc.body, "div", "folio-cal-ghost", item.label);
        el.classList.add("is-dragging");
      }
      ghost.style.transform = `translate(${e.clientX + 10}px, ${e.clientY + 6}px)`;
      const cell = /** @type {HTMLElement | null} */ (doc.elementFromPoint(e.clientX, e.clientY)?.closest?.(".folio-cal-cell"));
      const target = cell && grid.contains(cell) ? cell : null;
      if (target !== over) {
        over?.classList.remove("is-drop");
        target?.classList.add("is-drop");
        over = target;
      }
    };
    const up = () => {
      doc.removeEventListener("pointermove", move, true);
      doc.removeEventListener("pointerup", up, true);
      doc.removeEventListener("pointercancel", up, true);
      over?.classList.remove("is-drop");
      if (!ghost) return;
      ghost.remove();
      el.classList.remove("is-dragging");
      if (over?.dataset.date) moveItem(item, over.dataset.date);
    };
    doc.addEventListener("pointermove", move, true);
    doc.addEventListener("pointerup", up, true);
    doc.addEventListener("pointercancel", up, true);
  }

  /** @param {HTMLElement} host @param {string} value @param {string} label @param {(value:string)=>void} done */
  function inlineInput(host, value, label, done) {
    const input = ui.control(doc.createElement("input"));
    input.type = "text";
    input.className = "folio-cal-input";
    input.value = value;
    input.setAttribute("aria-label", label);
    host.replaceChildren(input);
    ui.state.editing = true;
    let finished = false;
    /** @param {boolean} commit */
    const finish = (commit) => {
      if (finished) return;
      finished = true;
      ui.state.editing = false;
      if (commit && input.value.trim() !== value) done(input.value.trim());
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

  /** @param {HTMLElement} anchorEl */
  function jumpMonth(anchorEl) {
    ui.panel("calendar-month", "跳到月份", anchorEl, (drawer) => {
      const form = ui.el(drawer, "div", "folio-cal-form");
      const input = ui.control(ui.el(form, "input", "folio-cal-month-input"));
      input.type = "month";
      input.value = anchor.slice(0, 7);
      input.setAttribute("aria-label", "月份");
      const go = () => {
        if (/^\d{4}-\d{2}$/.test(input.value)) {
          ui.closePanel();
          ui.view((folio) => { folio.anchor = `${input.value}-01`; });
        }
      };
      input.addEventListener("change", go);
      input.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          go();
        }
      });
      return input;
    });
  }

  /** @param {HTMLElement} drawer @param {string} label @param {string} icon @param {()=>void} run */
  function menuAction(drawer, label, icon, run, danger = false) {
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
  }

  /** @param {HTMLElement} drawer @param {string} title @param {string|undefined} current @param {(value:string|undefined)=>void} set */
  function colorRow(drawer, title, current, set) {
    ui.el(drawer, "div", "folio-popover-label", title);
    const row = ui.el(drawer, "div", "folio-cal-colors");
    row.setAttribute("role", "group");
    row.setAttribute("aria-label", title);
    COLOR_CHOICES.forEach((value, i) => {
      const dot = ui.el(row, "button", "folio-cal-color");
      dot.type = "button";
      dot.dataset.value = value;
      dot.setAttribute("aria-label", COLOR_NAMES[i]);
      dot.title = COLOR_NAMES[i];
      dot.setAttribute("aria-pressed", String((current || "") === value));
      if (value) dot.style.setProperty("--folio-dot", ui.presetColor(value));
      else dot.classList.add("is-none");
      dot.addEventListener("click", (event) => {
        event.stopPropagation();
        for (const other of row.children) other.setAttribute("aria-pressed", String(other === dot));
        set(value || undefined);
      });
    });
    return row;
  }

  /** @param {HTMLElement} drawer @param {CalendarNote["importance"]} current @param {(value:CalendarNote["importance"])=>void} set */
  function importanceStrip(drawer, current, set) {
    return ui.optionStrip(drawer, {
      title: "重要度", value: current || "", compact: true,
      options: ["", ...IMPORTANCE].map((value) => ({
        value, label: `重要度：${IMPORTANCE_LABELS[value]}`, text: IMPORTANCE_LABELS[value],
        art: (button) => {
          const dot = ui.el(button, "span", "folio-cal-imp-dot");
          dot.dataset.importance = value || "none";
        },
      })),
      onChange: (value) => set(/** @type {CalendarNote["importance"]} */ (value || undefined)),
    });
  }

  /** @param {HTMLElement|null} cell @param {CalendarNote} note @param {boolean} isNew */
  function noteEditor(cell, note, isNew) {
    if (!cell) return;
    ui.panel(`calendar-note-${note.id}`, isNew ? "添加记事" : "编辑记事", cell, (drawer) => {
      const draft = { ...note };
      const text = ui.control(ui.el(drawer, "textarea", "folio-cal-note-text"));
      text.rows = 3;
      text.placeholder = "这一天有什么安排？";
      text.value = draft.text;
      text.setAttribute("aria-label", "记事内容");
      const row = ui.el(drawer, "label", "folio-cal-field");
      ui.el(row, "span", null, "日期");
      const date = ui.control(ui.el(row, "input"));
      date.type = "date";
      date.value = draft.date;
      colorRow(drawer, "颜色", draft.color, (value) => { draft.color = value; });
      importanceStrip(drawer, draft.importance, (value) => { draft.importance = value; });
      /** @type {HTMLInputElement | null} */
      let doneBox = null;
      if (!isNew) {
        const done = ui.el(drawer, "label", "folio-cal-field folio-cal-done");
        doneBox = ui.control(ui.el(done, "input"));
        doneBox.type = "checkbox";
        doneBox.checked = draft.done === true;
        ui.el(done, "span", null, "已完成");
      }
      const actions = ui.el(drawer, "div", "folio-cal-actions");
      const commit = () => {
        const value = text.value.trim();
        if (!value) {
          ui.closePanel();
          return;
        }
        const next = { ...draft, text: value, date: isISO(date.value) ? date.value : draft.date };
        if (!next.color) delete next.color;
        if (!next.importance) delete next.importance;
        if (doneBox?.checked) next.done = true;
        else delete next.done;
        ui.closePanel();
        ui.change((folio) => {
          const notes = notesOf(folio);
          folio.notes = isNew ? [...notes, next] : notes.map((n) => (n.id === note.id ? next : n));
        });
      };
      if (!isNew) {
        const remove = ui.el(actions, "button", "folio-cal-action is-danger", "删除");
        remove.type = "button";
        remove.addEventListener("click", () => {
          ui.closePanel();
          ui.change((folio) => { folio.notes = notesOf(folio).filter((n) => n.id !== note.id); });
        });
      }
      ui.el(actions, "div", "folio-cal-spacer");
      const cancel = ui.el(actions, "button", "folio-cal-action", "取消");
      cancel.type = "button";
      cancel.addEventListener("click", () => ui.closePanel());
      const save = ui.el(actions, "button", "folio-cal-action mod-cta", isNew ? "添加" : "保存");
      save.type = "button";
      save.addEventListener("click", commit);
      text.addEventListener("keydown", (event) => {
        if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
          event.preventDefault();
          commit();
        }
      });
      return text;
    });
  }

  /** Changes one day's style; unknown fields on it are kept, an empty style is removed. */
  /** @param {string} date @param {(style:CalendarDayStyle)=>void} change */
  function patchDay(date, change) {
    ui.change((folio) => {
      const days = { ...(plain(folio.days) ? folio.days : {}) };
      const style = { ...(plain(days[date]) ? days[date] : {}) };
      change(style);
      const extra = Object.fromEntries(Object.entries(style).filter(([key]) => !DAY_FIELDS.includes(key)));
      setOrRemove(days, date, { ...extra, ...(cleanDay(style) || {}) });
      setOrRemove(folio, "days", days);
    });
  }

  /** @param {HTMLElement} cell @param {string} date @param {CalendarDayStyle} style */
  function dayMenu(cell, date, style) {
    ui.panel(`calendar-day-${date}`, `${Number(date.slice(5, 7))}月${Number(date.slice(8))}日`, cell, (drawer) => {
      const first = menuAction(drawer, "添加记事", "plus", () => noteEditor(grid.querySelector(`[data-date="${date}"]`), { id: noteId(), date, text: "" }, true));
      colorRow(drawer, "日期颜色", style?.color, (value) => patchDay(date, (s) => { s.color = value; }));
      importanceStrip(drawer, style?.importance, (value) => patchDay(date, (s) => { s.importance = value; }));
      if (ui.pickImage) menuAction(drawer, style?.image ? "更换日期图片" : "日期图片", "image",
        () => ui.pickImage?.((path) => patchDay(date, (s) => { s.image = path; })));
      if (style?.image) menuAction(drawer, "移除日期图片", "x", () => patchDay(date, (s) => { delete s.image; }));
      if (style && cleanDay(style)) menuAction(drawer, "清除日期样式", "eraser", () => patchDay(date, (s) => { for (const key of DAY_FIELDS) delete s[key]; }));
      return first;
    });
  }

  /** @param {HTMLElement} el @param {CalendarItem} item */
  function itemMenu(el, item) {
    ui.panel(`calendar-item-${item.key}`, item.label, el, (drawer) => {
      const row = ui.el(drawer, "label", "folio-cal-field");
      ui.el(row, "span", null, "改到");
      const date = ui.control(ui.el(row, "input"));
      date.type = "date";
      date.value = item.date;
      date.addEventListener("change", () => {
        if (!isISO(date.value)) return;
        ui.closePanel();
        moveItem(item, date.value);
      });
      if (item.note) {
        const note = item.note;
        menuAction(drawer, "编辑…", "pencil", () => noteEditor(grid.querySelector(`[data-date="${note.date}"]`), note, false));
        menuAction(drawer, note.done ? "标记为未完成" : "标记为完成", "check", () =>
          ui.change((folio) => { folio.notes = notesOf(folio).map((n) => (n.id === note.id ? withDone(n, !note.done) : n)); }));
        colorRow(drawer, "颜色", note.color, (value) =>
          ui.change((folio) => { folio.notes = notesOf(folio).map((n) => (n.id === note.id ? withField(n, "color", value) : n)); }));
        importanceStrip(drawer, note.importance, (value) =>
          ui.change((folio) => { folio.notes = notesOf(folio).map((n) => (n.id === note.id ? withField(n, "importance", value) : n)); }));
        menuAction(drawer, "删除记事", "trash-2", () => {
          ui.state.openDay = note.date;
          ui.change((folio) => { folio.notes = notesOf(folio).filter((n) => n.id !== note.id); });
        }, true);
      } else if (item.task) {
        menuAction(drawer, item.done ? "标记为未完成" : "标记为完成", "check", () => {
          const source = ui.nodes().find((n) => n.id === item.task.nodeId);
          if (source) ui.patchNode(source.id, { text: toggleTaskLine(source.text, item.task.line) });
        });
        menuAction(drawer, "显示所在卡片", "arrow-up-right", () => ui.reveal(item.task.nodeId));
      }
      return date;
    });
  }
}

/** @param {FolioNodeData} folio */
function notesOf(folio) {
  return Array.isArray(folio.notes) ? folio.notes : [];
}

/** @param {CalendarNote} note @param {string} field @param {string|boolean|undefined} value */
function withField(note, field, value) {
  const next = { ...note };
  if (value) next[field] = value;
  else delete next[field];
  return next;
}

/** @param {CalendarNote} note @param {boolean} done */
function withDone(note, done) {
  return withField(note, "done", done ? true : undefined);
}

export {
  renderCalendar,
  isISO, addDays, todayISO, weekday, weekStart, monthStart, visibleDays, stepAnchor, monthLabel, weekLabel,
  readCalendar, calendarText, newCalendarFields, calendarPatch, noteId, cleanDay, IMPORTANCE,
  datedTasks, moveTaskDate, toggleTaskLine, taskLines, calendarItems,
};
