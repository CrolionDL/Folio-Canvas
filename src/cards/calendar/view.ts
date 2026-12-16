import { t } from "../../i18n/index.ts";
import { trackCardDrag } from "../drag.ts";
import type { CalendarDayStyle, CalendarNote, CanvasNode } from "../../types/canvas.ts";
import type { CalendarItem, CalendarUi } from "../../types/card.ts";
import {
  calendarFormat, weekdayLabels, calendarItems, cleanDay, DAY_FIELDS, IMPORTANCE, isISO, monthLabel, moveTaskDate, noteId, notesOf,
  plain, readCalendar, setOrRemove, stepAnchor, todayISO, toggleTaskLine, visibleDays, weekday,
  weekLabel, withDone, withField,
} from "./model.ts";

// ── card UI ─────────────────────────────────────────────────────

const IMPORTANCE_LABELS = (): Record<string,string> => ({ "": t("widget.none"), low: t("widget.low"), medium: t("widget.medium"), high: t("widget.high") });
const COLOR_CHOICES = ["", "1", "2", "3", "4", "5", "6"];
const COLOR_NAMES = () => [t("widget.noColor"), t("widget.red"), t("widget.orange"), t("widget.yellow"), t("widget.green"), t("widget.teal"), t("widget.purple")];

/**
 * Draws a calendar card into `body`. Besides the kanban toolkit (see kanban/view.ts), `ui` offers
 * `change(fn)` (edit `folio` as one undo step), `view(fn)` (paging: saved without an undo step),
 * `nodes()`, `patchNode(id, fields)`, `reveal(id)`, `presetColor(c)` and `optionStrip`.
 */
function renderCalendar(body: HTMLElement, node: CanvasNode, ui: CalendarUi) {
  const data = readCalendar(node.folio, node.text);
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
    inlineInput(title, data.title, t("widget.calendarTitle"), (value) =>
      ui.change((folio) => { if (value) folio.title = value; else delete folio.title; }));
  });
  const period = ui.el(head, "button", "folio-cal-period", mode === "month" ? monthLabel(anchor) : weekLabel(anchor));
  period.type = "button";
  period.title = locked ? t("widget.navigationLocked") : t("widget.jumpToAMonth");
  period.disabled = locked;
  ui.armOnPress(period, () => jumpMonth(period));
  ui.el(head, "div", "folio-cal-spacer");
  const nav = ui.el(head, "div", "folio-cal-nav");
  const navButton = (label: string, icon: string|null, text: string|null, run: ()=>void, disabled = false) => {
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
  navButton(mode === "month" ? t("widget.previousMonth") : t("widget.previousWeek"), "chevron-left", null,
    () => ui.view((folio) => { folio.anchor = stepAnchor(anchor, mode, -1); }), locked);
  navButton(t("widget.today"), null, t("widget.today"), () => ui.view((folio) => { delete folio.anchor; }), locked);
  navButton(mode === "month" ? t("widget.nextMonth") : t("widget.nextWeek"), "chevron-right", null,
    () => ui.view((folio) => { folio.anchor = stepAnchor(anchor, mode, 1); }), locked);
  const lock = navButton(locked ? t("widget.unlockNavigation") : t("widget.lockNavigation"), locked ? "lock" : "lock-open", null,
    () => ui.view((folio) => { if (locked) delete folio.locked; else folio.locked = true; }));
  lock.setAttribute("aria-pressed", String(locked));
  const segment = ui.el(head, "div", "folio-cal-seg");
  segment.setAttribute("role", "group");
  segment.setAttribute("aria-label", t("widget.view"));
  for (const [value, label] of [["month", t("widget.month")], ["week", t("widget.week")]]) {
    const option = ui.el(segment, "button", "folio-cal-segbtn", label);
    option.type = "button";
    option.setAttribute("aria-pressed", String(mode === value));
    ui.armOnPress(option, () => {
      if (value !== mode) ui.view((folio) => { if (value === "week") folio.mode = "week"; else delete folio.mode; });
    });
  }

  const names = ui.el(body, "div", "folio-cal-weekdays");
  const month = calendarFormat({ month: "short" });
  weekdayLabels().forEach((name, i) => ui.el(names, "div", i >= 5 ? "folio-cal-wd is-weekend" : "folio-cal-wd", name));
  const grid = ui.el(body, "div", "folio-cal-grid");
  grid.dataset.mode = mode;
  const byDay: Map<string, CalendarItem[]> = new Map();
  for (const item of calendarItems(node, ui.nodes(), ui.links())) {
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
    if (mode === "week") ui.el(top, "span", "folio-cal-daymonth", month.format(new Date(date)));
    const add = ui.el(top, "button", "folio-cal-add");
    add.type = "button";
    add.setAttribute("aria-label", t("widget.addEntry"));
    add.title = t("widget.addEntry");
    ui.icon(add, "plus");
    ui.armOnPress(add, () => noteEditor(cell, { id: noteId(), date, text: "" }, true));
    cell.addEventListener("contextmenu", (event) => {
      if ((event.target as Element).closest(".folio-cal-chip")) return;
      event.preventDefault();
      event.stopPropagation();
      ui.select();
      dayMenu(cell, date, style);
    });
    cell.addEventListener("dblclick", (event) => {
      if (!ui.selected() || (event.target as Element).closest(".folio-cal-chip, button")) return;
      event.stopPropagation();
      noteEditor(cell, { id: noteId(), date, text: "" }, true);
    });

    const items = byDay.get(date) || [];
    const open = ui.state.openDay === date;
    const list = ui.el(cell, "div", "folio-cal-items");
    for (const item of items) chip(list, item);
    const more = ui.el(list, "button", "folio-cal-more", t("widget.collapse"));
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
  function fitDay(list: HTMLElement, more: HTMLElement, count: number, max: number) {
    const chips = ([...list.querySelectorAll(".folio-cal-chip")] as HTMLElement[]);
    let shown = Math.min(count, max);
    const paint = () => {
      chips.forEach((el, i) => { el.hidden = i >= shown; });
      more.hidden = shown >= count;
      more.textContent = t("widget.more", { count: count - shown });
    };
    paint();
    if (!list.getClientRects().length || !list.clientHeight) return;
    while (shown > 0 && list.scrollHeight > list.clientHeight + 1) {
      shown -= 1;
      paint();
    }
  }

  function chip(parent: HTMLElement, item: CalendarItem) {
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
      box.setAttribute("aria-label", item.done ? t("widget.markAsIncomplete") : t("widget.markAsDone"));
      box.addEventListener("click", (event) => {
        event.stopPropagation();
        event.preventDefault();
        const source = ui.nodes().find((n) => n.id === item.task.nodeId);
        if (source) ui.patchNode(source.id, { text: toggleTaskLine(source.text, item.task.line) });
      });
    }
    ui.el(el, "span", "folio-cal-chip-label", item.label);
    el.title = item.task ? t("widget.task", { label: item.label }) : item.label;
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

  function moveItem(item: CalendarItem, date: string) {
    if (!isISO(date) || item.date === date) return;
    if (item.note) ui.change((folio) => { folio.notes = notesOf(folio).map((n) => (n.id === item.note.id ? { ...n, date } : n)); });
    else if (item.task) {
      const source = ui.nodes().find((n) => n.id === item.task.nodeId);
      if (source) ui.patchNode(source.id, { text: moveTaskDate(source.text, item.task.line, date) });
    }
  }

  function dragChip(event: PointerEvent, el: HTMLElement, item: CalendarItem) {
    if (event.button !== 0 || !ui.selected() || (event.target as Element).closest("input")) return;
    event.stopPropagation();
    const startX = event.clientX;
    const startY = event.clientY;
    let ghost: HTMLElement | null = null;
    let over: HTMLElement | null = null;
    const move = (e: PointerEvent) => {
      if (!ghost) {
        if (Math.hypot(e.clientX - startX, e.clientY - startY) < 4) return;
        ghost = ui.el(doc.body, "div", "folio-cal-ghost", item.label);
        el.classList.add("is-dragging");
      }
      ghost.style.transform = `translate(${e.clientX + 10}px, ${e.clientY + 6}px)`;
      const cell = (doc.elementFromPoint(e.clientX, e.clientY)?.closest?.(".folio-cal-cell") as HTMLElement | null);
      const target = cell && grid.contains(cell) ? cell : null;
      if (target !== over) {
        over?.classList.remove("is-drop");
        target?.classList.add("is-drop");
        over = target;
      }
    };
    trackCardDrag(doc, ui.interactionSignal(), move, () => {
      if (ghost && over?.dataset.date) moveItem(item, over.dataset.date);
    }, () => {
      over?.classList.remove("is-drop");
      ghost?.remove();
      el.classList.remove("is-dragging");
    });
  }

  function inlineInput(host: HTMLElement, value: string, label: string, done: (value:string)=>void) {
    const input = ui.control(doc.createElement("input"));
    input.type = "text";
    input.className = "folio-cal-input";
    input.value = value;
    input.setAttribute("aria-label", label);
    host.replaceChildren(input);
    ui.state.editing = true;
    let finished = false;
    const finish = (commit: boolean) => {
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

  function jumpMonth(anchorEl: HTMLElement) {
    ui.panel("calendar-month", t("widget.jumpToMonth"), anchorEl, (drawer) => {
      const form = ui.el(drawer, "div", "folio-cal-form");
      const input = ui.control(ui.el(form, "input", "folio-cal-month-input"));
      input.type = "month";
      input.value = anchor.slice(0, 7);
      input.setAttribute("aria-label", t("widget.monthPicker"));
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

  function menuAction(drawer: HTMLElement, label: string, icon: string, run: ()=>void, danger = false) {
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

  function colorRow(drawer: HTMLElement, title: string, current: string|undefined, set: (value:string|undefined)=>void) {
    ui.el(drawer, "div", "folio-popover-label", title);
    const row = ui.el(drawer, "div", "folio-cal-colors");
    row.setAttribute("role", "group");
    row.setAttribute("aria-label", title);
    COLOR_CHOICES.forEach((value, i) => {
      const dot = ui.el(row, "button", "folio-cal-color");
      dot.type = "button";
      dot.dataset.value = value;
      dot.setAttribute("aria-label", COLOR_NAMES()[i]);
      dot.title = COLOR_NAMES()[i];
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

  function importanceStrip(drawer: HTMLElement, current: CalendarNote["importance"], set: (value:CalendarNote["importance"])=>void) {
    return ui.optionStrip(drawer, {
      title: t("widget.priority"), value: current || "", compact: true,
      options: ["", ...IMPORTANCE].map((value) => ({
        value, label: t("widget.priorityValue", { label: IMPORTANCE_LABELS()[value] }), text: IMPORTANCE_LABELS()[value],
        art: (button) => {
          const dot = ui.el(button, "span", "folio-cal-imp-dot");
          dot.dataset.importance = value || "none";
        },
      })),
      onChange: (value) => set(((value || undefined) as CalendarNote["importance"])),
    });
  }

  function noteEditor(cell: HTMLElement|null, note: CalendarNote, isNew: boolean) {
    if (!cell) return;
    ui.panel(`calendar-note-${note.id}`, isNew ? t("widget.addEntry") : t("widget.editEntry"), cell, (drawer) => {
      const draft = { ...note };
      const text = ui.control(ui.el(drawer, "textarea", "folio-cal-note-text"));
      text.rows = 3;
      text.placeholder = t("widget.whatSPlannedForToday");
      text.value = draft.text;
      text.setAttribute("aria-label", t("widget.entryText"));
      const row = ui.el(drawer, "label", "folio-cal-field");
      ui.el(row, "span", null, t("widget.date"));
      const date = ui.control(ui.el(row, "input"));
      date.type = "date";
      date.value = draft.date;
      colorRow(drawer, t("widget.color"), draft.color, (value) => { draft.color = value; });
      importanceStrip(drawer, draft.importance, (value) => { draft.importance = value; });
      let doneBox: HTMLInputElement | null = null;
      if (!isNew) {
        const done = ui.el(drawer, "label", "folio-cal-field folio-cal-done");
        doneBox = ui.control(ui.el(done, "input"));
        doneBox.type = "checkbox";
        doneBox.checked = draft.done === true;
        ui.el(done, "span", null, t("widget.done"));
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
        const remove = ui.el(actions, "button", "folio-cal-action is-danger", t("widget.delete"));
        remove.type = "button";
        remove.addEventListener("click", () => {
          ui.closePanel();
          ui.change((folio) => { folio.notes = notesOf(folio).filter((n) => n.id !== note.id); });
        });
      }
      ui.el(actions, "div", "folio-cal-spacer");
      const cancel = ui.el(actions, "button", "folio-cal-action", t("widget.cancel"));
      cancel.type = "button";
      cancel.addEventListener("click", () => ui.closePanel());
      const save = ui.el(actions, "button", "folio-cal-action mod-cta", isNew ? t("widget.add") : t("widget.save"));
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
  function patchDay(date: string, change: (style:CalendarDayStyle)=>void) {
    ui.change((folio) => {
      const days = { ...(plain(folio.days) ? folio.days : {}) };
      const style = { ...(plain(days[date]) ? days[date] : {}) };
      change(style);
      const extra = Object.fromEntries(Object.entries(style).filter(([key]) => !DAY_FIELDS.includes(key)));
      setOrRemove(days, date, { ...extra, ...(cleanDay(style) || {}) });
      setOrRemove(folio, "days", days);
    });
  }

  function dayMenu(cell: HTMLElement, date: string, style: CalendarDayStyle) {
    ui.panel(`calendar-day-${date}`, calendarFormat({ month: "short", day: "numeric" }).format(new Date(date)), cell, (drawer) => {
      const first = menuAction(drawer, t("widget.addEntry"), "plus", () => noteEditor(grid.querySelector(`[data-date="${date}"]`), { id: noteId(), date, text: "" }, true));
      colorRow(drawer, t("widget.dayColor"), style?.color, (value) => patchDay(date, (s) => { s.color = value; }));
      importanceStrip(drawer, style?.importance, (value) => patchDay(date, (s) => { s.importance = value; }));
      if (ui.pickImage) menuAction(drawer, style?.image ? t("widget.changeDayImage") : t("widget.dayImage"), "image",
        () => ui.pickImage?.((path) => patchDay(date, (s) => { s.image = path; })));
      if (style?.image) menuAction(drawer, t("widget.removeDayImage"), "x", () => patchDay(date, (s) => { delete s.image; }));
      if (style && cleanDay(style)) menuAction(drawer, t("widget.clearDayStyle"), "eraser", () => patchDay(date, (s) => { for (const key of DAY_FIELDS) delete s[key]; }));
      return first;
    });
  }

  function itemMenu(el: HTMLElement, item: CalendarItem) {
    ui.panel(`calendar-item-${item.key}`, item.label, el, (drawer) => {
      const row = ui.el(drawer, "label", "folio-cal-field");
      ui.el(row, "span", null, t("widget.moveTo"));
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
        menuAction(drawer, t("widget.edit"), "pencil", () => noteEditor(grid.querySelector(`[data-date="${note.date}"]`), note, false));
        menuAction(drawer, note.done ? t("widget.markAsIncomplete") : t("widget.markAsDone"), "check", () =>
          ui.change((folio) => { folio.notes = notesOf(folio).map((n) => (n.id === note.id ? withDone(n, !note.done) : n)); }));
        colorRow(drawer, t("widget.color"), note.color, (value) =>
          ui.change((folio) => { folio.notes = notesOf(folio).map((n) => (n.id === note.id ? withField(n, "color", value) : n)); }));
        importanceStrip(drawer, note.importance, (value) =>
          ui.change((folio) => { folio.notes = notesOf(folio).map((n) => (n.id === note.id ? withField(n, "importance", value) : n)); }));
        menuAction(drawer, t("widget.deleteEntry"), "trash-2", () => {
          ui.state.openDay = note.date;
          ui.change((folio) => { folio.notes = notesOf(folio).filter((n) => n.id !== note.id); });
        }, true);
      } else if (item.task) {
        menuAction(drawer, item.done ? t("widget.markAsIncomplete") : t("widget.markAsDone"), "check", () => {
          const source = ui.nodes().find((n) => n.id === item.task.nodeId);
          if (source) ui.patchNode(source.id, { text: toggleTaskLine(source.text, item.task.line) });
        });
        menuAction(drawer, t("widget.showSourceCard"), "arrow-up-right", () => ui.reveal(item.task.nodeId));
      }
      return date;
    });
  }
}

export { renderCalendar };
