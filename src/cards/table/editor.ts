import { t } from "../../i18n/index.ts";
import type { ViewWindow } from "../../types/host.ts";
import { surfaceColors } from "../../ui/color-controls.ts";
import { positionPopup, type PopupAnchor as MenuAnchor } from "../../ui/popup.ts";
import { adoptTips } from "../../ui/tooltip.ts";
import {
  cellHasMark, deleteColumns, deleteRows, gridFromClipboard, gridToHtml, gridToMarkdown, gridToTsv,
  pasteGrid, readTable, toggleCellMark, type FixedColumns,
} from "./model.ts";
import { DEFAULT_FONT, MAX_FONT, MIN_FONT, tableFitFields, tableSurface } from "./surface.ts";

type TableSection = "all" | "structure" | "format" | "fill";
type CellPoint = {
  row: number;
  col: number;
};
type CellRange = {
  top: number;
  bottom: number;
  left: number;
  right: number;
};

function renderTable(host: HTMLElement, node: import("../../types/canvas.ts").CanvasNode, ctx: import("../../types/card.ts").CardContext) {
  const doc = host.ownerDocument;
  const win = (doc.defaultView as ViewWindow);
  const { make, shell, viewport, table, initialFontSize, drawRows, measure, fit: fitSize } = tableSurface(host, node);
  const handle = make("div", "fc-table-drag");
  const addRow = makeAdder("row", t("widget.addRowBelow"), () => mutate(() => insertRow(model.grid.length)));
  const addColumn = makeAdder("column", t("widget.addColumnOnTheRight"), () => mutate(() => insertColumn(model.align.length)));
  shell.append(handle, addRow, addColumn);

  let model = readTable(node);
  let fontSize = initialFontSize;
  let hasFontSize = node.folio?.fontSize != null;
  let cells: HTMLTableCellElement[][] = [];
  let active = { row: 0, col: 0 };
  let selection: { anchor: CellPoint, focus: CellPoint } | null = null;
  let selected = false;
  let editor: { input: HTMLTextAreaElement, point: CellPoint } | null = null;
  let editNeedsFit = false;
  let fixedColumns: FixedColumns | null = null;
  let pointer: { id:number, x:number, y:number, point:CellPoint, extend:boolean, moved:boolean, shift:boolean, column:boolean, anchor:CellPoint } | null = null;
  let menu: HTMLElement | null = null;
  let menuAnchor: HTMLElement | null = null;
  let cellBar: HTMLElement | null = null;
  let disposed = false;
  const resize = win.ResizeObserver ? new win.ResizeObserver(positionAdders) : null;
  resize?.observe(viewport);
  resize?.observe(table);
  viewport.addEventListener("scroll", positionAdders);

  function makeAdder(axis: string, label: string, run: ()=>void) {
    const button = make("button", "fc-table-add fc-table-add-" + axis);
    button.type = "button";
    button.setAttribute("aria-label", label);
    button.tabIndex = -1;
    button.dataset.canvasControl = "true";
    button.textContent = "+";
    button.addEventListener("pointerdown", event => event.preventDefault());
    button.addEventListener("click", event => {
      event.stopPropagation();
      chooseCard();
      run();
      shell.focus({ preventScroll: true });
    });
    return button;
  }

  function positionAdders() {
    const right = table.offsetWidth - viewport.scrollLeft;
    const bottom = table.offsetHeight - viewport.scrollTop;
    const left = viewport.offsetLeft;
    const top = viewport.offsetTop;
    addRow.hidden = bottom <= 0 || bottom > viewport.clientHeight + 1;
    addColumn.hidden = right <= 0 || right > viewport.clientWidth + 1;
    Object.assign(addRow.style, {
      left: left + "px", top: top + bottom + "px", width: Math.max(0, Math.min(right, viewport.clientWidth)) + "px",
    });
    Object.assign(addColumn.style, {
      left: left + right + "px", top: top + "px", height: Math.max(0, Math.min(bottom, viewport.clientHeight)) + "px",
    });
  }

  function allCells() {
    return { top: 0, left: 0, bottom: model.grid.length - 1, right: model.align.length - 1 };
  }

  function getRange() {
    const anchor = selection?.anchor || active;
    const focus = selection?.focus || active;
    return {
      top: Math.min(anchor.row, focus.row), left: Math.min(anchor.col, focus.col),
      bottom: Math.max(anchor.row, focus.row), right: Math.max(anchor.col, focus.col)
    };
  }

  function includes(range: CellRange, point: CellPoint) {
    return point.row >= range.top && point.row <= range.bottom &&
      point.col >= range.left && point.col <= range.right;
  }

  function clamp(point: CellPoint) {
    return {
      row: Math.max(0, Math.min(point.row, model.grid.length - 1)),
      col: Math.max(0, Math.min(point.col, model.align.length - 1))
    };
  }

  function samePoint(a: CellPoint, b: CellPoint) {
    return a.row === b.row && a.col === b.col;
  }

  function pointAt(target: EventTarget | null) {
    const cell = (target as Element | null)?.closest?.("[data-fc-cell]");
    if (!cell || !table.contains(cell)) return null;
    return { row: Number((cell as HTMLElement).dataset.row), col: Number((cell as HTMLElement).dataset.col) };
  }

  function setSelection(anchor: CellPoint, focus: CellPoint) {
    const next = clamp(focus);
    active = next;
    selection = { anchor: clamp(anchor), focus: next };
    paintSelection();
  }

  function selectRange({ top, left, bottom, right }: CellRange) {
    setSelection({ row: top, col: left }, { row: bottom, col: right });
  }

  function paintSelection() {
    const range = selection && getRange();
    cells.forEach((row, rowIndex) => row.forEach((cell, colIndex) => {
      const point = { row: rowIndex, col: colIndex };
      cell.classList.toggle("is-selected", selected && !!range && includes(range, point));
      cell.classList.toggle("is-active", selected && !!range && samePoint(active, point));
    }));
    updateCellBar();
  }

  function rangeValues(range: CellRange = getRange()) {
    const values = [];
    for (let row = range.top; row <= range.bottom; row++)
      for (let col = range.left; col <= range.right; col++) values.push(model.grid[row][col]);
    return values;
  }

  function hasMark(mark: string) {
    const filled = rangeValues().filter(value => String(value).trim());
    return filled.length > 0 && filled.every(value => cellHasMark(value, mark));
  }

  function toggleMark(mark: string) {
    const on = !hasMark(mark);
    mutate(({ top, bottom, left, right }) => {
      for (let row = top; row <= bottom; row++)
        for (let col = left; col <= right; col++) model.grid[row][col] = toggleCellMark(model.grid[row][col], mark, on);
    });
  }

  function cellBarButton(parent: HTMLElement, label: string, icon: string, run: (anchor:HTMLElement)=>void, fallback?: string) {
    const button = make("button", "fc-cellbar-button");
    button.type = "button";
    button.setAttribute("aria-label", label);
    ctx.icon?.(button, icon);
    if (!button.querySelector("svg")) button.textContent = fallback || label;
    button.addEventListener("pointerdown", event => { event.preventDefault(); event.stopPropagation(); });
    button.addEventListener("click", event => {
      event.stopPropagation();
      run(button);
    });
    parent.append(button);
    return button;
  }

  /**
   * The floating cell bar: formatting for the selected cells, above them, like the text format bar.
   * It shows while cells are selected, and hides while a cell is edited or the pointer is down.
   */
  function updateCellBar() {
    const show = !disposed && selected && !!selection && !editor && !pointer && !menu;
    if (!show) {
      cellBar?.remove();
      cellBar = null;
      return;
    }
    if (!cellBar) {
      cellBar = make("div", "fc-cellbar");
      cellBar.setAttribute("role", "toolbar");
      cellBar.setAttribute("aria-label", t("widget.cellFormatting"));
      cellBar.addEventListener("pointerdown", event => event.stopPropagation());
      doc.body.append(cellBar);
      adoptTips(cellBar, host);
    }
    const range = getRange();
    cellBar.replaceChildren();
    const group = () => {
      const el = make("div", "fc-cellbar-group");
      (cellBar as HTMLElement).append(el);
      return el;
    };
    const marks = group();
    const bold = cellBarButton(marks, t("widget.bold"), "bold", () => toggleMark("**"), "B");
    bold.setAttribute("aria-pressed", String(hasMark("**")));
    const italic = cellBarButton(marks, t("widget.italic"), "italic", () => toggleMark("*"), "I");
    italic.setAttribute("aria-pressed", String(hasMark("*")));
    const aligns = group();
    const columns = model.align.slice(range.left, range.right + 1).map(value => value || "left");
    for (const [value, label] of [["left", t("widget.alignLeft")], ["center", t("widget.center")], ["right", t("widget.alignRight")]]) {
      const button = cellBarButton(aligns, label, "align-" + value,
        () => mutate(({ left, right }) => model.align.fill(value, left, right + 1)), label.slice(1));
      button.setAttribute("aria-pressed", String(columns.every(align => align === value)));
    }
    const fills = group();
    const current = model.background[active.row]?.[active.col];
    const fill = cellBarButton(fills, t("widget.cellBackgroundColor"), "paint-bucket", anchor => toggleCellMenu(anchor, "fill"), t("widget.backgroundColor"));
    fill.classList.add("has-chip");
    const chip = make("span", "fc-cellbar-chip");
    if (current) chip.style.background = current;
    chip.classList.toggle("is-empty", !current);
    fill.append(chip);
    const size = group();
    size.classList.add("fc-cellbar-size");
    const step: (delta:number)=>void = delta => mutate(() => {
      fontSize = Math.max(MIN_FONT, Math.min(MAX_FONT, fontSize + delta));
      hasFontSize = true;
    });
    cellBarButton(size, t("widget.decreaseFontSize"), "minus", () => step(-1), "−");
    const value = make("span", "fc-cellbar-value");
    value.textContent = String(fontSize);
    value.dataset.fcTip = t("widget.tableFontSize");
    size.append(value);
    cellBarButton(size, t("widget.increaseFontSize"), "plus", () => step(1), "+");
    const more = group();
    cellBarButton(more, t("widget.rowsAndColumns"), "table-2", anchor => toggleCellMenu(anchor, "structure"), t("widget.rowsAndColumns"));
    positionCellBar();
  }

  function toggleCellMenu(anchor: HTMLElement, section: TableSection) {
    if (menu && menuAnchor === anchor) return closeMenu();
    openMenu(anchor, section);
    menuAnchor = anchor;
  }

  function positionCellBar() {
    if (!cellBar || !selection) return;
    const range = getRange();
    const first = cells[range.top]?.[range.left]?.getBoundingClientRect();
    const last = cells[range.bottom]?.[range.right]?.getBoundingClientRect();
    if (!first || !last) return;
    const box: CellRange & {width?:number,height?:number} = { left: first.left, top: first.top, right: last.right, bottom: last.bottom };
    box.width = box.right - box.left;
    box.height = box.bottom - box.top;
    const view = host.closest(".fc-view") || host.closest(".fc-stage");
    // Centre over the selection, above it when there is room.
    const anchor = { ...box, left: box.left + box.width / 2 - cellBar.offsetWidth / 2 };
    anchor.right = anchor.left + cellBar.offsetWidth;
    positionPopup(cellBar, anchor, { within: view, side: "above", gap: 8 });
    const stage = host.closest(".fc-stage")?.getBoundingClientRect();
    cellBar.hidden = !!stage && (box.bottom < stage.top || box.top > stage.bottom || box.right < stage.left || box.left > stage.right);
  }

  function revealCell(point: CellPoint) {
    const cellBounds = cells[point.row][point.col].getBoundingClientRect();
    const viewportBounds = viewport.getBoundingClientRect();
    const zoom = ctx.zoom?.() || 1;
    const right = viewportBounds.left + viewport.clientWidth * zoom;
    const bottom = viewportBounds.top + viewport.clientHeight * zoom;
    if (cellBounds.left < viewportBounds.left) viewport.scrollLeft += (cellBounds.left - viewportBounds.left) / zoom;
    else if (cellBounds.right > right) viewport.scrollLeft += (cellBounds.right - right) / zoom;
    if (cellBounds.top < viewportBounds.top) viewport.scrollTop += (cellBounds.top - viewportBounds.top) / zoom;
    else if (cellBounds.bottom > bottom) viewport.scrollTop += (cellBounds.bottom - bottom) / zoom;
  }

  function draw() {
    cells = drawRows(model, fontSize, fixedColumns);
    paintSelection();
    positionAdders();
  }

  function persist(growOnly = false) {
    const folio: import("../../types/canvas.ts").FolioNodeData = { ...node.folio, kind: "table" };
    if (hasFontSize) folio.fontSize = fontSize;
    if (folio.cellBg || model.background.some(row => row.some(Boolean))) folio.cellBg = model.background.map(row => row.slice());
    ctx.patch({ text: gridToMarkdown(model.grid, model.align), folio, ...measure(growOnly) });
  }

  function fit(growOnly: boolean) {
    const fields = measure(growOnly);
    if (Object.keys(fields).length) ctx.patch(fields, { history: false });
  }

  function fitEditor(growCard: boolean) {
    if (!editor) return;
    const { input } = editor;
    // Measured at its natural height: the field's one row, or its text if that is taller.
    input.style.removeProperty("height");
    const scrollHeight = input.scrollHeight;
    input.style.height = Math.max(scrollHeight, fontSize * 1.45) + "px";
    if (growCard) fit(true);
  }

  function freezeColumns() {
    const zoom = ctx.zoom?.() || 1;
    const width = table.getBoundingClientRect().width / zoom;
    if (!width) return;
    fixedColumns = {
      width,
      cols: cells[0].map(cell => cell.getBoundingClientRect().width / zoom)
    };
  }

  function finishEdit(next?: CellPoint|null, options: {defer?:boolean,focus?:boolean} = {}) {
    if (!editor) return;
    const current = editor;
    editor = null;
    const { row, col } = current.point;
    const value = current.input.value;
    const changed = model.grid[row][col] !== value;
    model.grid[row][col] = value;
    if (!next) fixedColumns = null;
    draw();

    if (changed && !options.defer) persist(!!next);
    else if (!next && !options.defer && editNeedsFit) fit(false);
    if (!next) editNeedsFit = false;

    if (next) beginEdit(next);
    else {
      ctx.onEdit?.();
      if (options.focus) shell.focus({ preventScroll: true });
    }
  }

  function beginEdit(point: CellPoint) {
    if (!fixedColumns) {
      freezeColumns();
      if (fixedColumns) draw();
    }
    setSelection(point, point);
    const input = make("textarea", "fc-table-editor");
    input.rows = 1;
    input.cols = 1;
    input.spellcheck = false;
    input.setAttribute("aria-label", t("widget.cell", { row: point.row + 1, col: point.col + 1 }));
    input.value = model.grid[point.row][point.col];
    editor = { input, point };
    updateCellBar();
    const cell = cells[point.row][point.col];
    cell.replaceChildren(input);
    cell.classList.add("has-editor");
    fitEditor(false);
    revealCell(point);
    input.focus({ preventScroll: true });
    input.setSelectionRange(input.value.length, input.value.length);
    ctx.onEdit?.();

    input.addEventListener("input", () => {
      if (editor?.input !== input) return;
      editNeedsFit = true;
      fitEditor(true);
    });
    input.addEventListener("blur", () => {
      queueMicrotask(() => {
        if (disposed || editor?.input !== input || menu?.contains(doc.activeElement)) return;
        finishEdit();
      });
    });
  }

  function chooseCard() {
    ctx.select();
    syncSelection();
  }

  function syncSelection() {
    const next = ctx.isSelected();
    if (selected === next) return;
    selected = next;
    shell.classList.toggle("is-card-selected", selected);
    addRow.tabIndex = addColumn.tabIndex = selected ? 0 : -1;
    if (!selected) {
      selection = null;
      active = { row: 0, col: 0 };
      stopPointer();
      closeMenu();
      finishEdit();
    }
    paintSelection();
  }

  function onPointerDown(event: PointerEvent) {
    if (event.button !== 0 || ctx.boardOwnsPointer?.()) return;
    if (!ctx.isSelected() && (event.shiftKey || event.ctrlKey || event.metaKey)) return;
    event.stopPropagation();
    if ((event.target as Element) === editor?.input || (event.target as Element).closest("button")) return;

    if (!ctx.isSelected()) {
      // The board decides what the press picks (a container holding the table, or the table).
      ctx.move(event);
      syncSelection();
      return;
    }

    const point = pointAt(event.target);
    if (!point) {
      finishEdit();
      ctx.move(event);
      return;
    }

    const cellRange = selection && getRange();
    const extend = event.shiftKey || (!!cellRange && includes(cellRange, point) && !event.ctrlKey && !event.metaKey);
    stopPointer();
    pointer = {
      id: event.pointerId, x: event.clientX, y: event.clientY, point, extend, moved: false,
      shift: event.shiftKey, column: event.ctrlKey || event.metaKey,
      anchor: event.shiftKey ? selection?.anchor || active : point
    };
    doc.addEventListener("pointermove", onPointerMove, true);
    doc.addEventListener("pointerup", onPointerEnd, true);
    doc.addEventListener("pointercancel", onPointerEnd, true);
    updateCellBar();
    // ⌘/Ctrl picks a column here; handed to the board it would toggle the card out of the selection.
    if (extend || pointer.column) event.preventDefault();
    else ctx.move(event);
  }

  function onPointerMove(event: PointerEvent) {
    if (!pointer || pointer.id !== event.pointerId) return;
    if (!pointer.moved && Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) >= 3) pointer.moved = true;
    if (!pointer.moved || !pointer.extend) return;

    const point = pointAt(doc.elementFromPoint(event.clientX, event.clientY));
    if (!point) return;
    if (editor) finishEdit();
    setSelection(pointer.anchor, point);
  }

  function onPointerEnd(event: PointerEvent) {
    if (!pointer || pointer.id !== event.pointerId) return;
    const current = pointer;
    stopPointer();
    if (event.type === "pointercancel" || current.moved) return;

    if (editor && !samePoint(editor.point, current.point)) finishEdit();
    if (current.shift) setSelection(current.anchor, current.point);
    else if (current.column) selectRange({ ...allCells(), left: current.point.col, right: current.point.col });
    else setSelection(current.point, current.point);
    if (!editor) shell.focus({ preventScroll: true });
  }

  function stopPointer() {
    if (!pointer) return;
    pointer = null;
    doc.removeEventListener("pointermove", onPointerMove, true);
    doc.removeEventListener("pointerup", onPointerEnd, true);
    doc.removeEventListener("pointercancel", onPointerEnd, true);
    if (!disposed) updateCellBar();
  }

  function handleCopy(event: ClipboardEvent) {
    if (!ctx.isSelected() || editor || !event.clipboardData) return false;
    const { top, left, bottom, right } = selection ? getRange() : allCells();
    const grid = model.grid.slice(top, bottom + 1).map(row => row.slice(left, right + 1));
    event.clipboardData.setData("text/plain", gridToTsv(grid));
    event.clipboardData.setData("text/html", gridToHtml(grid));
    event.preventDefault();
    event.stopPropagation();
    return true;
  }

  function handlePaste(event: ClipboardEvent) {
    if (!ctx.isSelected()) return false;
    const grid = gridFromClipboard(event.clipboardData);
    if (!grid) return false;

    const range = getRange();
    const full = allCells();
    const replace = !editor && !!selection && range.top === 0 && range.left === 0 &&
      range.bottom === full.bottom && range.right === full.right;
    const top = editor?.point.row ?? range.top;
    const left = editor?.point.col ?? range.left;
    editor = null;
    editNeedsFit = false;
    fixedColumns = null;
    model = pasteGrid(model, grid, top, left, replace);
    selection = null;
    draw();
    selectRange({ top, left, bottom: top + grid.length - 1, right: left + grid[0].length - 1 });
    persist();
    shell.focus({ preventScroll: true });
    event.preventDefault();
    event.stopPropagation();
    return true;
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.isComposing) {
      event.stopPropagation();
      return;
    }

    let next = null;
    if (editor) {
      event.stopPropagation();
      const { row, col } = editor.point;
      if (event.key === "Escape") {
        event.preventDefault();
        finishEdit(null, { focus: true });
      } else if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        next = row < model.grid.length - 1 ? { row: row + 1, col } : null;
        finishEdit(next, { focus: true });
      } else if (event.key === "Tab") {
        event.preventDefault();
        const stride = model.align.length;
        const index = row * stride + col + (event.shiftKey ? -1 : 1);
        next = index >= 0 && index < model.grid.length * stride ?
          { row: Math.floor(index / stride), col: index % stride } : null;
        finishEdit(next, { focus: true });
      }
      return;
    }

    const { row, col } = active;
    switch (event.key) {
      case "ArrowUp": next = { row: row - 1, col }; break;
      case "ArrowDown": next = { row: row + 1, col }; break;
      case "ArrowLeft": next = { row, col: col - 1 }; break;
      case "ArrowRight": next = { row, col: col + 1 }; break;
      case "Enter":
      case "F2":
        beginEdit(active);
        break;
      case "F10":
        if (!event.shiftKey) return;
        openFromKeyboard();
        break;
      case "a":
      case "A":
        if (!(event.ctrlKey || event.metaKey)) return;
        selectRange(allCells());
        break;
      case "Escape":
        selection = null;
        paintSelection();
        break;
      case "Delete":
      case "Backspace":
        if (!selection) return;
        mutate(() => {
          const { top, left, bottom, right } = getRange();
          for (let r = top; r <= bottom; r++) model.grid[r].fill("", left, right + 1);
        });
        break;
      default:
        return;
    }
    if (next) {
      setSelection(event.shiftKey ? selection?.anchor || active : next, next);
      revealCell(active);
    }
    event.preventDefault();
    event.stopPropagation();
  }

  function mutate(update: (range:CellRange)=>void) {
    finishEdit(null, { defer: true });
    update(getRange());
    active = clamp(active);
    if (selection) selection = { anchor: clamp(selection.anchor), focus: clamp(selection.focus) };
    draw();
    persist();
  }

  function insertRow(index: number) {
    model.grid.splice(index, 0, (Array(model.align.length) as string[]).fill(""));
    model.background.splice(index, 0, (Array(model.align.length) as (string|null)[]).fill(null));
  }

  function insertColumn(index: number) {
    model.align.splice(index, 0, null);
    for (const row of model.grid) row.splice(index, 0, "");
    for (const row of model.background) row.splice(index, 0, null);
  }

  function closeMenu() {
    if (!menu) return;
    menu.remove();
    menu = null;
    menuAnchor?.setAttribute("aria-expanded", "false");
    menuAnchor = null;
    doc.removeEventListener("pointerdown", onOutsidePress, true);
    if (!disposed) updateCellBar();
  }

  function openMenu(anchor: MenuAnchor, section: TableSection = "all") {
    closeMenu();
    const panel = make("div", "fc-table-menu");
    menu = panel;
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", { all: t("widget.tableOptions"), structure: t("widget.rowsAndColumns"), format: t("widget.format"), fill: t("widget.cellBackgroundColor") }[section]);
    panel.addEventListener("pointerdown", event => event.stopPropagation());
    panel.addEventListener("keydown", event => {
      event.stopPropagation();
      if (event.key !== "Escape") return;
      closeMenu();
      (editor?.input || shell).focus({ preventScroll: true });
    });

    const divider = () => panel.append(make("div", "fc-table-menu-divider"));
    const action = (label: string, run: ()=>void, icon: string, danger = false) => {
      const button = make("button");
      button.type = "button";
      button.classList.toggle("is-danger", danger);
      ctx.icon?.(button, icon);
      button.append(label);
      button.addEventListener("click", () => {
        closeMenu();
        run();
        (editor?.input || shell).focus({ preventScroll: true });
      });
      panel.append(button);
    };

    if (section !== "format" && section !== "fill") {
      action(t("widget.selectRow"), () => selectRange({ ...allCells(), top: getRange().top, bottom: getRange().bottom }), "rows-2");
      action(t("widget.selectColumn"), () => selectRange({ ...allCells(), left: getRange().left, right: getRange().right }), "columns-2");
      action(t("widget.selectAll"), () => selectRange(allCells()), "scan");
      divider();
      action(t("widget.insertRow"), () => mutate(range => insertRow(range.bottom + 1)), "plus");
      action(t("widget.insertColumn"), () => mutate(range => insertColumn(range.right + 1)), "plus");
      action(t("widget.deleteSelectedRows"), () => mutate(range => deleteRows(model, range.top, range.bottom)), "trash-2", true);
      action(t("widget.deleteSelectedColumns"), () => mutate(range => deleteColumns(model, range.left, range.right)), "trash-2", true);
    }

    if (section === "fill") {
      const updateColor: (color:string|null)=>void = color => mutate(({ top, bottom, left, right }) => {
        for (let row = top; row <= bottom; row++) model.background[row].fill(color, left, right + 1);
      });
      surfaceColors(panel, t("widget.cellBackgroundColor"), model.background[active.row][active.col], color => { closeMenu(); updateColor(color || null); }, {
        empty: t("widget.matchTable"), customLabel: t("widget.customCellBackgroundColor"), defaultColor: "#ddd6fe",
      });
    } else if (section !== "structure") {
      if (section === "all") divider();
      for (const [value, label] of [["left", t("widget.alignLeft")], ["center", t("widget.center")], ["right", t("widget.alignRight")]]) {
        action(label, () => mutate(range => model.align.fill(value, range.left, range.right + 1)), "align-" + value);
      }
      divider();

      const fontLabel = make("label");
      fontLabel.append(t("widget.fontSize"));
      const font = make("input");
      font.type = "number";
      font.min = String(MIN_FONT);
      font.max = String(MAX_FONT);
      font.value = String(fontSize);
      font.addEventListener("change", () => {
        mutate(() => {
          fontSize = Math.max(MIN_FONT, Math.min(MAX_FONT, Number(font.value) || DEFAULT_FONT));
          hasFontSize = true;
        });
        font.value = String(fontSize);
      });
      fontLabel.append(font);
      panel.append(fontLabel);

      const updateColor: (color:string|null)=>void = color => mutate(({ top, bottom, left, right }) => {
        for (let row = top; row <= bottom; row++) model.background[row].fill(color, left, right + 1);
      });
      const currentColor = model.background[active.row][active.col];
      surfaceColors(panel, t("widget.cellBackgroundColor"), currentColor, color => updateColor(color || null), {
        empty: t("widget.matchTable"), customLabel: t("widget.customCellBackgroundColor"), defaultColor: "#ddd6fe",
      });
      action(t("widget.clearBackground"), () => updateColor(null), "eraser");
    }

    // The card's own view and size, as in its card menu.
    if (section === "all" && (ctx.zoomToCard || ctx.fitToContent)) {
      divider();
      if (ctx.zoomToCard) action(t("board.zoomToCard"), () => ctx.zoomToCard?.(), "fc-fit-selection");
      if (ctx.fitToContent) action(t("board.fitToContent"), () => ctx.fitToContent?.(), "fc-fit-content");
    }

    doc.body.append(panel);
    adoptTips(panel, host);
    doc.addEventListener("pointerdown", onOutsidePress, true);
    positionPopup(panel, anchor, { within: host.closest(".fc-view"), gap: anchor.getBoundingClientRect ? 6 : 0 });
    updateCellBar();
    return panel;
  }

  function onOutsidePress(event: PointerEvent) {
    if (menu && !menu.contains((event.target as Node | null)) && !menuAnchor?.contains((event.target as Node | null))) closeMenu();
  }

  function dispose() {
    disposed = true;
    stopPointer();
    editor = null;
    closeMenu();
    cellBar?.remove();
    cellBar = null;
    resize?.disconnect();
    shell.remove();
  }

  shell.addEventListener("pointerdown", onPointerDown);
  shell.addEventListener("dblclick", event => {
    if (event.target === editor?.input) return;
    const point = pointAt(event.target);
    if (!point) return;
    event.preventDefault();
    event.stopPropagation();
    chooseCard();
    if (editor) finishEdit();
    beginEdit(point);
  });
  shell.addEventListener("contextmenu", event => {
    if (event.target === editor?.input) {
      event.stopPropagation();
      return;
    }
    const point = pointAt(event.target);
    // The cells' menu is for a cell of the table picked on its own. Anywhere else (the padding, a
    // scrollbar, an add button), on a table not yet picked or in a wider selection, the board's
    // card menu opens, with the card's own actions.
    const fromKeyboard = event.button !== 2 && event.target === shell;
    if (!ctx.isSelected() || (ctx.selectionSize?.() ?? 1) > 1 || (!point && !fromKeyboard)) return;
    event.stopPropagation();
    event.preventDefault();
    chooseCard();
    if (point && (!selection || !includes(getRange(), point))) setSelection(point, point);
    // From the keyboard (the menu key, on the table itself) the menu opens by the active cell.
    if (point) openMenu({ left: event.clientX, top: event.clientY, bottom: event.clientY });
    else openFromKeyboard();
  });
  shell.addEventListener("keydown", onKeyDown);
  shell.addEventListener("copy", handleCopy);
  shell.addEventListener("paste", handlePaste);
  /** The table's options from the keyboard (Shift+F10 or the menu key): by the active cell, focused. */
  function openFromKeyboard() {
    const panel = openMenu(cells[active.row]?.[active.col] || shell);
    panel.querySelector("button")?.focus({ preventScroll: true });
  }
  function openFromToolbar(anchor: HTMLElement, section: TableSection) {
    if (menu && menuAnchor === anchor) {
      closeMenu();
      return;
    }
    const panel = openMenu(anchor, section);
    menuAnchor = anchor;
    anchor.setAttribute("aria-expanded", "true");
    panel.querySelector("button")?.focus({ preventScroll: true });
  }

  draw();
  syncSelection();
  return {
    getSelection: () => selection, setSelection,
    syncSelection, handleCopy, handlePaste, dispose, measure,
    /** 适应内容大小: the whole size its cells take, wrapping past the width limit. */
    fitFields: (maxWidth?: number) => {
      if (editor) finishEdit();
      const size = fitSize({ maxWidth });
      return size ? tableFitFields(node, size) : null;
    },
    closeTools: closeMenu,
    // Cell formatting lives in the floating cell bar; the card toolbar keeps card-level actions.
    getTools: () => [
      { label: t("widget.editCell"), icon: "square-pen", run: () => { if (!editor) beginEdit(active); } },
      { label: t("widget.rowsAndColumns"), icon: "table-2", popup: true, run: (anchor: HTMLElement) => openFromToolbar(anchor, "structure") }
    ],
    reposition: positionCellBar,
    edit: () => { if (!editor) beginEdit(active); },
    finish: () => finishEdit(),
    isEditing: () => !!editor
  };
}

export { renderTable };
