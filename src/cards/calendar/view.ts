import { t } from "../../i18n/index.ts";
import { trackCardDrag } from "../drag.ts";
import type { CalendarDayStyle, CalendarNote, CanvasNode } from "../../types/canvas.ts";
import type { CalendarItem, CalendarUi } from "../../types/card.ts";
import {
  addDays, calendarFormat, weekdayLabels, calendarItems, cleanDay, DAY_FIELDS, dayIndex, IMPORTANCE, isISO, monthLabel, moveTaskDate, noteId, notesOf,
  plain, projectCalendarWeeks, readCalendar, setOrRemove, setTaskDate, stepAnchor, todayISO, toggleTaskLine, visibleDays, weekday,
  weekLabel, withDone, withField, type CalendarWeekSpan,
} from "./model.ts";

// ── card UI ─────────────────────────────────────────────────────

const IMPORTANCE_LABELS = (): Record<string,string> => ({ "": t("widget.none"), low: t("widget.low"), medium: t("widget.medium"), high: t("widget.high") });
const COLOR_CHOICES = ["", "1", "2", "3", "4", "5", "6"];
const COLOR_NAMES = () => ["", t("widget.red"), t("widget.orange"), t("widget.yellow"), t("widget.green"), t("widget.teal"), t("widget.purple")];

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
  const days = visibleDays(anchor, mode);
  const weeks = projectCalendarWeeks(calendarItems(node, ui.nodes(), ui.links()), days);
  const weekLayers: HTMLElement[] = [];
  for (const week of weeks) {
    const weekEl = ui.el(grid, "div", "folio-cal-week");
    const dayRow = ui.el(weekEl, "div", "folio-cal-week-days");
    week.days.forEach((date, dayIdx) => {
      const col = dayIdx + 1;
      const cell = ui.el(dayRow, "div", "folio-cal-cell");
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

      const items = week.singles.get(date) || [];
      const open = ui.state.openDay === date;
      const list = ui.el(cell, "div", "folio-cal-items");
      const dayLanes = week.spans.reduce((max, s) => (s.startCol <= col && s.endCol >= col ? Math.max(max, s.lane) : max), 0);
      if (dayLanes && !open) list.style.paddingTop = `${dayLanes * 22}px`;
      for (const item of items) chip(list, item, date);
      const more = ui.el(list, "button", "folio-cal-more", t("widget.collapse"));
      more.type = "button";
      more.hidden = !open;
      ui.armOnPress(more, () => {
        ui.state.openDay = open ? null : date;
        ui.redraw();
      });
      cell.classList.toggle("is-expanded", open);
      if (!open && items.length) fitDay(list, more, items.length, mode === "week" ? Infinity : 3);
    });
    const spanLayer = ui.el(weekEl, "div", "folio-cal-week-spans");
    weekLayers.push(spanLayer);
    for (const span of week.spans) spanBar(spanLayer, weekEl, week.days, span);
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

  function bindChip(el: HTMLElement, item: CalendarItem, fromDate: (event: PointerEvent) => string) {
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
    const rangeSuffix = item.endDate && item.endDate > item.date ? ` (${item.date} ~ ${item.endDate})` : "";
    el.title = (item.task ? t("widget.task", { label: item.label }) : item.label) + rangeSuffix;
    el.addEventListener("dblclick", (event) => {
      if (!ui.selected()) return;
      event.stopPropagation();
      if (item.task) {
        ui.closePanel();
        ui.reveal(item.task.nodeId);
      }
    });
    el.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      event.stopPropagation();
      ui.select();
      itemMenu(el, item);
    });
    el.addEventListener("pointerdown", (event) => dragChip(event, el, item, fromDate(event)));
  }

  function chip(parent: HTMLElement, item: CalendarItem, dayDate: string) {
    const el = ui.el(parent, "div", "folio-cal-chip");
    bindChip(el, item, () => dayDate);
    spanEdge(el, item, "start");
    spanEdge(el, item, "end");
  }

  const shortDate = (iso: string) => iso.slice(5);
  let previewBars: HTMLElement[] = [];
  let hiddenBars: HTMLElement[] = [];
  function clearPreview() {
    for (const bar of previewBars) bar.remove();
    previewBars = [];
    for (const bar of hiddenBars) bar.classList.remove("is-drag-hidden");
    hiddenBars = [];
  }
  function hideOriginalBars(key: string) {
    if (hiddenBars.length) return;
    hiddenBars = [...grid.querySelectorAll<HTMLElement>(`.folio-cal-chip[data-key="${CSS.escape(key)}"]`)];
    for (const bar of hiddenBars) bar.classList.add("is-drag-hidden");
  }
  function previewSpanBars(item: CalendarItem, startDate: string, endDate: string) {
    for (const bar of previewBars) bar.remove();
    previewBars = [];
    hideOriginalBars(item.key);
    const [s, e] = startDate <= endDate ? [startDate, endDate] : [endDate, startDate];
    const rangeText = s === e ? shortDate(s) : `${shortDate(s)} ~ ${shortDate(e)}`;
    const projected = projectCalendarWeeks([{ ...item, date: s, endDate: e > s ? e : undefined }], days);
    projected.forEach((weekRow, wIdx) => {
      const layer = weekLayers[wIdx];
      if (!layer) return;
      const singleIdx = s === e ? weekRow.days.indexOf(s) : -1;
      const spans = weekRow.spans.length
        ? weekRow.spans
        : singleIdx >= 0
          ? [{ item, startCol: singleIdx + 1, endCol: singleIdx + 1, lane: 1, continuesLeft: false, continuesRight: false }]
          : [];
      for (const span of spans) {
        const bar = ui.el(layer, "div", "folio-cal-chip is-span-bar is-span-preview-bar");
        bar.style.gridColumn = `${span.startCol} / ${span.endCol + 1}`;
        bar.style.gridRow = String(span.lane);
        bar.dataset.startCol = String(span.startCol);
        bar.dataset.endCol = String(span.endCol);
        if (span.continuesLeft) bar.dataset.contLeft = "true";
        if (span.continuesRight) bar.dataset.contRight = "true";
        if (item.color) bar.style.setProperty("--folio-chip-color", ui.presetColor(item.color));
        ui.el(bar, "span", "folio-cal-chip-label", `${item.label} · ${rangeText}`);
        previewBars.push(bar);
      }
    });
    return rangeText;
  }

  function spanBar(parent: HTMLElement, weekEl: HTMLElement, weekDays: string[], span: CalendarWeekSpan) {
    const el = ui.el(parent, "div", "folio-cal-chip is-span-bar");
    el.style.gridColumn = `${span.startCol} / ${span.endCol + 1}`;
    el.style.gridRow = String(span.lane);
    el.dataset.startCol = String(span.startCol);
    el.dataset.endCol = String(span.endCol);
    if (span.continuesLeft) el.dataset.contLeft = "true";
    if (span.continuesRight) el.dataset.contRight = "true";
    bindChip(el, span.item, (event) => {
      const rect = weekEl.getBoundingClientRect();
      if (!rect.width) return weekDays[span.startCol - 1];
      const col = Math.max(span.startCol - 1, Math.min(span.endCol - 1, Math.floor(((event.clientX - rect.left) / rect.width) * weekDays.length)));
      return weekDays[col] || weekDays[span.startCol - 1];
    });
    if (!span.continuesLeft) spanEdge(el, span.item, "start");
    if (!span.continuesRight) spanEdge(el, span.item, "end");
  }

  function spanEdge(el: HTMLElement, item: CalendarItem, edge: "start" | "end") {
    const handle = ui.el(el, "span", `folio-cal-span-edge is-${edge === "start" ? "left" : "right"}`);
    handle.dataset.edge = edge;
    handle.addEventListener("pointerdown", (event) => resizeSpanEdge(event, el, item, edge));
  }

  function openItem(el: HTMLElement, item: CalendarItem) {
    if (item.note) noteEditor(el, item.note, false);
    else itemMenu(el, item);
  }

  function resizeSpanEdge(event: PointerEvent, el: HTMLElement, item: CalendarItem, edge: "start" | "end") {
    if (event.button !== 0 || !ui.selected()) return;
    event.stopPropagation();
    event.preventDefault();
    const { clientX: startX, clientY: startY } = event;
    let active = false;
    let over: HTMLElement | null = null;
    const move = (e: PointerEvent) => {
      if (!active && Math.hypot(e.clientX - startX, e.clientY - startY) < 4) return;
      if (!active) {
        active = true;
        el.classList.add("is-resizing");
        previewSpanBars(item, item.date, item.endDate || item.date);
      }
      const cell = (doc.elementsFromPoint(e.clientX, e.clientY).find((node) => node.classList?.contains("folio-cal-cell")) as HTMLElement | undefined) || null;
      const target = cell && grid.contains(cell) ? cell : null;
      if (target !== over) {
        over = target;
        const targetDate = over?.dataset.date;
        if (targetDate && isISO(targetDate)) {
          const nextStart = edge === "start" ? targetDate : item.date;
          const nextEnd = edge === "end" ? targetDate : (item.endDate || item.date);
          previewSpanBars(item, nextStart, nextEnd);
        }
      }
    };
    trackCardDrag(doc, ui.interactionSignal(), move, () => {
      const targetDate = over?.dataset.date;
      if (!active) {
        openItem(el, item);
        return;
      }
      if (!targetDate || !isISO(targetDate)) return;
      const rawStart = edge === "start" ? targetDate : item.date;
      const rawEnd = edge === "end" ? targetDate : (item.endDate || item.date);
      const [nextStart, nextEnd] = rawStart <= rawEnd ? [rawStart, rawEnd] : [rawEnd, rawStart];
      if (item.task) {
        const source = ui.nodes().find((n) => n.id === item.task.nodeId);
        if (source) ui.patchNode(source.id, { text: setTaskDate(source.text, item.task.line, nextStart, nextEnd) });
      } else if (item.note) {
        const noteIdTarget = item.note.id;
        ui.change((folio) => {
          folio.notes = notesOf(folio).map((n) => {
            if (n.id !== noteIdTarget) return n;
            const updated: CalendarNote = { ...n, date: nextStart };
            if (nextEnd > nextStart) updated.endDate = nextEnd;
            else delete updated.endDate;
            return updated;
          });
        });
      }
    }, () => {
      clearPreview();
      el.classList.remove("is-resizing");
    }, true);
  }

  function moveItem(item: CalendarItem, date: string, fromDate?: string) {
    if (!isISO(date)) return;
    if (item.note) {
      const note = item.note;
      const base = fromDate || item.date;
      if (base === date) return;
      const delta = dayIndex(date) - dayIndex(base);
      const nextStart = addDays(item.date, delta);
      const nextEnd = item.endDate && item.endDate > item.date ? addDays(item.endDate, delta) : undefined;
      ui.change((folio) => {
        folio.notes = notesOf(folio).map((n) => {
          if (n.id !== note.id) return n;
          const updated: CalendarNote = { ...n, date: nextStart };
          if (nextEnd) updated.endDate = nextEnd;
          else delete updated.endDate;
          return updated;
        });
      });
    } else if (item.task) {
      const base = fromDate || item.date;
      if (base === date) return;
      const source = ui.nodes().find((n) => n.id === item.task.nodeId);
      if (source) ui.patchNode(source.id, { text: moveTaskDate(source.text, item.task.line, date, base) });
    }
  }

  function dragChip(event: PointerEvent, el: HTMLElement, item: CalendarItem, dayDate: string) {
    if (event.button !== 0 || !ui.selected() || (event.target as Element).closest("input, .folio-cal-span-edge")) return;
    event.stopPropagation();
    const startX = event.clientX;
    const startY = event.clientY;
    const isSpan = Boolean(item.endDate && item.endDate > item.date);
    let dragging = false;
    let ghost: HTMLElement | null = null;
    let over: HTMLElement | null = null;
    const move = (e: PointerEvent) => {
      if (!dragging) {
        if (Math.hypot(e.clientX - startX, e.clientY - startY) < 4) return;
        dragging = true;
        if (isSpan) {
          previewSpanBars(item, item.date, item.endDate as string);
        } else {
          ghost = ui.el(doc.body, "div", "folio-cal-ghost", item.label);
          el.classList.add("is-dragging");
        }
      }
      if (ghost) ghost.style.transform = `translate(${e.clientX + 10}px, ${e.clientY + 6}px)`;
      const cell = (doc.elementsFromPoint(e.clientX, e.clientY).find((node) => node.classList?.contains("folio-cal-cell")) as HTMLElement | undefined) || null;
      const target = cell && grid.contains(cell) ? cell : null;
      if (target !== over) {
        over?.classList.remove("is-drop");
        over = target;
        const targetDate = over?.dataset.date;
        if (targetDate && isISO(targetDate)) {
          if (isSpan) {
            const delta = dayIndex(targetDate) - dayIndex(dayDate);
            previewSpanBars(item, addDays(item.date, delta), addDays(item.endDate as string, delta));
          } else {
            over?.classList.add("is-drop");
            if (ghost) ghost.textContent = `${item.label} · ${shortDate(targetDate)}`;
          }
        }
      }
    };
    trackCardDrag(doc, ui.interactionSignal(), move, () => {
      if (dragging && over?.dataset.date) moveItem(item, over.dataset.date, dayDate);
      else if (!dragging) openItem(el, item);
    }, () => {
      over?.classList.remove("is-drop");
      clearPreview();
      ghost?.remove();
      el.classList.remove("is-dragging");
    }, true);
  }

  function inlineInput(host: HTMLElement, value: string, label: string, done: (value:string)=>void) {
    host.empty();
    const input = ui.control(host.createEl("input", { type: "text", cls: "folio-cal-input" }));
    input.value = value;
    input.setAttribute("aria-label", label);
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

  function colorRow(drawer: HTMLElement, title: string, current: string|undefined, set: (value:string|undefined)=>void, resetLabel = t("widget.noColor")) {
    ui.el(drawer, "div", "folio-popover-label", title);
    const row = ui.el(drawer, "div", "folio-cal-colors");
    row.setAttribute("role", "group");
    row.setAttribute("aria-label", title);
    const names = COLOR_NAMES();
    COLOR_CHOICES.forEach((value, i) => {
      const dot = ui.el(row, "button", "folio-cal-color");
      dot.type = "button";
      dot.dataset.value = value;
      dot.setAttribute("aria-label", value ? names[i] : resetLabel);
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

  function noteEditor(target: HTMLElement|null, note: CalendarNote, isNew: boolean) {
    if (!target) return;
    ui.panel(`calendar-note-${note.id}`, isNew ? t("widget.addEntry") : t("widget.editEntry"), target, (drawer) => {
      const draft = { ...note };
      const text = ui.control(ui.el(drawer, "textarea", "folio-cal-note-text"));
      text.rows = 3;
      text.placeholder = t("widget.whatSPlannedForToday");
      text.value = draft.text;
      text.setAttribute("aria-label", t("widget.entryText"));
      const row = ui.el(drawer, "label", "folio-cal-field");
      ui.el(row, "span", null, t("widget.startDate"));
      const date = ui.control(ui.el(row, "input"));
      date.type = "date";
      date.value = draft.date;
      const endRow = ui.el(drawer, "label", "folio-cal-field");
      ui.el(endRow, "span", null, t("widget.endDate"));
      const endDate = ui.control(ui.el(endRow, "input"));
      endDate.type = "date";
      endDate.value = isISO(draft.endDate) && (draft.endDate as string) > draft.date ? draft.endDate as string : isNew ? "" : draft.date;
      let previousStart = date.value;
      date.addEventListener("change", () => {
        if (endDate.value === previousStart) endDate.value = date.value;
        previousStart = date.value;
      });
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
        const rawStart = isISO(date.value) ? date.value : draft.date;
        const rawEnd = isISO(endDate.value) ? endDate.value : "";
        const [startVal, endVal] = rawEnd && rawEnd !== rawStart
          ? (rawStart <= rawEnd ? [rawStart, rawEnd] : [rawEnd, rawStart])
          : [rawStart, ""];
        const next: CalendarNote = { ...draft, text: value, date: startVal };
        if (endVal) next.endDate = endVal;
        else delete next.endDate;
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
      if (item.note) {
        const note = item.note;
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
        menuAction(drawer, t("widget.edit"), "pencil", () => noteEditor(el, note, false));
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
        return date;
      }
      const task = item.task;
      const startRow = ui.el(drawer, "label", "folio-cal-field");
      ui.el(startRow, "span", null, t("widget.startDate"));
      const startInput = ui.control(ui.el(startRow, "input"));
      startInput.type = "date";
      startInput.value = item.date;
      const endRow = ui.el(drawer, "label", "folio-cal-field");
      ui.el(endRow, "span", null, t("widget.endDate"));
      const endInput = ui.control(ui.el(endRow, "input"));
      endInput.type = "date";
      endInput.value = item.endDate || item.date;
      const style = { color: task.color, importance: item.importance };
      colorRow(drawer, t("widget.color"), style.color, (value) => { style.color = value; }, t("widget.useSourceColor"));
      importanceStrip(drawer, style.importance, (value) => { style.importance = value; });
      let previousStart = startInput.value;
      startInput.addEventListener("change", () => {
        if (endInput.value === previousStart) endInput.value = startInput.value;
        previousStart = startInput.value;
      });
      const applyRange = () => {
        if (!isISO(startInput.value)) return;
        const endVal = isISO(endInput.value) ? endInput.value : null;
        ui.closePanel();
        const source = ui.nodes().find((n) => n.id === task.nodeId);
        if (source) ui.patchNode(source.id, { text: setTaskDate(source.text, task.line, startInput.value, endVal, style) });
      };
      const actions = ui.el(drawer, "div", "folio-cal-actions");
      const clear = ui.el(actions, "button", "folio-cal-action is-danger", t("widget.clearDate"));
      clear.type = "button";
      clear.addEventListener("click", () => {
        ui.closePanel();
        const source = ui.nodes().find((n) => n.id === task.nodeId);
        if (source) ui.patchNode(source.id, { text: setTaskDate(source.text, task.line, null) });
      });
      ui.el(actions, "div", "folio-cal-spacer");
      const save = ui.el(actions, "button", "folio-cal-action mod-cta", t("widget.save"));
      save.type = "button";
      save.addEventListener("click", applyRange);
      menuAction(drawer, item.done ? t("widget.markAsIncomplete") : t("widget.markAsDone"), "check", () => {
        const source = ui.nodes().find((n) => n.id === task.nodeId);
        if (source) ui.patchNode(source.id, { text: toggleTaskLine(source.text, task.line) });
      });
      menuAction(drawer, t("widget.showSourceCard"), "arrow-up-right", () => ui.reveal(task.nodeId));
      return startInput;
    });
  }
}

export { renderCalendar };
