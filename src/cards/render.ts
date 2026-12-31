import { t, locale } from "../i18n/index.ts";
import { versionIssue } from "../core/schema.ts";
import { trackCardDrag } from "./drag.ts";
import { string } from "../core/values.ts";
import { columnBodyHeight } from "../layout/columns.ts";
import { isVaultFile, locksRatio } from "../media/attachments.ts";
import { aspectLabel, cropOf, flipOf, formatBytes, formatDuration, isCropped } from "../media/crop.ts";
import { GifPlayer } from "../media/gif.ts";
import type {
  CanvasData, CanvasNode, FolioNodeData, MindmapData, MindmapExtra, MindmapTopic, Point, Rect,
} from "../types/canvas.ts";
import type { CalendarUi, CardContext, CardUiState, PatchOptions, ToolCommand } from "../types/card.ts";
import type { ViewWindow } from "../types/host.ts";
import { art } from "../ui/art.ts";
import { button, control, element } from "../ui/buttons.ts";
import { surfaceColors } from "../ui/color-controls.ts";
import { MAX_FIT_WIDTH } from "./table/surface.ts";
import { fullHex, inkOn, nearestColorName, PICKS, randomNamedColor } from "../ui/colors.ts";
import { optionStrip } from "../ui/controls.ts";
import { cardTone, inlineEdit, inlineRange } from "../ui/palette.ts";
import { positionPopup, showFloating } from "../ui/popup.ts";
import {
  type CardMedia, type SwatchChanges, appearanceSettings, applyAppearance, borderPaint,
  borderStyleStrip, borderWidthStrip, cardBorder, cardColorPatch, cardKind, colorRibbon,
  CONVERTIBLE_TEXT, defaultBorder, EDITABLE, FILE_CHROME, fontSizeStrip, isBarePicture, isBlankText,
  isImagePath, LABELS, paintColors, palette, presetColor, shapeSettings, REFERENCE_TYPES, referenceFields,
  referencePatch, safeColor, safeUrl, selectField, SUPPORTED, surfaceHex, svg, swatchColor,
  swatchData, swatchPatch, TEXT_ALIGNMENT, TEXT_KINDS, TEXT_STYLE_KINDS, textKindPatch,
} from "./appearance.ts";
import {
  type ActiveEditor, type EditOptions, type EditorInput, type SaveEdit, AUTHORING, authoringShortcut,
  editorSubmissions, markdownEdit, SLASH_COMMANDS, textCaret,
} from "./authoring.ts";
import { addDays, calendarPatch, calendarTasks, calendarViewUpdate, isISO, setTaskDate, taskDatePattern, taskLines, tasksOf, todayISO, toggleTaskLine } from "./calendar/model.ts";
import { renderCalendar } from "./calendar/view.ts";
import { markdown, navigateFile, renderFile, renderGroup, renderLink, renderText } from "./content.ts";
import { renderDrawing, restyleStrokes, strokeLook, strokesAt } from "./drawing.ts";
import { renderKanban } from "./kanban/view.ts";
import { createLiveEditor, hasMarkdownSyntax } from "./live-editor.ts";
import {
  type ExtraEdit, type ExtraField, type Extras, type TopicRects, type TopicValue, addExtra,
  CANVAS_CLIPBOARD, EXTRA_FIELDS, extraChange, extractTopic, extraRun, findTopic, graftTopic,
  layoutMindmap, locateTopic, MAP_LAYOUTS, MAP_THEMES, mapKeyboardAction, mindmapFromTopic,
  mindmapPatch, nextVisibleTopic, outermostTopics, readMindmap, rootSide, summaryOfTopic, topicChange, topicId,
  topicLines, topicNeighbour, topicOutline, topicPath, validExtra, validSummary, WHOLE_MAP,
} from "./mindmap/model.ts";
import { drawMindmap, reflowMindmap, MAP_THEME_NAMES, mapExample } from "./mindmap/view.ts";
import { markdownBlocks, moveBlock, takeBlock } from "./paragraphs.ts";
import { mountScrollThumb } from "./scroll-thumb.ts";

/** Room kept between a fitted table and the right of the view. */
const VIEW_MARGIN = 24;

function renderCard(host: HTMLElement, initialNode: CanvasNode, inputContext: CardContext) {
  let node = initialNode;
  const ctx = { ...inputContext };
  let editor: ActiveEditor | null = null;
  let selectedTopic: string | null = null;
  // More topics picked with Shift or ⌘ besides the selected one (for a boundary, copy or delete).
  let pickedTopics: Set<string> = new Set();
  let topicRects: TopicRects = new Map();
  let card: HTMLElement;
  let editTarget: HTMLElement | null = null;
  let columnBody: HTMLElement | null = null;
  let bodyWatch: ResizeObserver | null = null; // follows the container body's rendered height (see watchColumnBody)
  let bodyWidth = initialNode.width; // the container's width its body band was last fitted at
  let bodyRefit = false; // the body was just saved: fit the band to its rendered text once
  let disposed = false;
  let interactions: AbortController | undefined;
  function interactionSignal() {
    const win = host.ownerDocument.defaultView as ViewWindow;
    return (interactions ??= new win.AbortController()).signal;
  }
  let tools: {type:string, panel:HTMLElement, anchor:HTMLElement, life:AbortController, resize:ResizeObserver, reposition:(fresh?:boolean)=>void} | null = null;
  let table: ReturnType<CardContext["renderTable"]> | null = null;
  /** The picked stroke of a drawing, by its place among the strokes. */
  let pickedStroke: number | null = null;
  let strokeCount = Array.isArray(node.folio?.strokes) ? node.folio.strokes.length : 0;
  let strokePress: Point | null = null;
  /** The pointer is over this card. */
  let hovered = false;
  let applying = false;
  let media: CardMedia = {};
  let gif: GifPlayer | null = null;
  // Kanban and calendar cards: state kept across redraws (an open day, an inline edit).
  const widgetState: CardUiState = {};
  let taskSignature = '';
  /** The lines inside this map that lead topics into others; they take part in its layout. */
  const joins = () => ctx.topicJoins?.() ?? [];
  let drawnJoins = '';

  function patch(fields: Partial<CanvasNode>, options?: PatchOptions) {
    if (disposed) return false;
    const before = node;
    node = { ...node, ...fields };
    applying = true;
    let accepted;
    try {
      accepted = inputContext.patch(fields, options) !== false;
      if (!accepted) node = before;
    } finally {
      applying = false;
    }
    redraw();
    tools?.reposition();
    return accepted;
  }

  function patchFolio(fields: FolioNodeData, options?: PatchOptions) {
    if (cardKind(node) === 'column') {
      // Only the control being used is shared. Never replay the whole container style.
      const field = ['fontColor', 'fontFamily', 'fontSize'].find(key => Object.hasOwn(fields, key));
      if (field) {
        options = { ...options, columnFont: field };
        if (field !== 'fontColor' && node.folio?.description) bodyRefit = true;
      }
    }
    return patch({ folio: { ...node.folio, ...fields } }, options);
  }

  function focusBoard() {
    if (host.isConnected) (host.closest('[tabindex]') as HTMLElement)?.focus({ preventScroll: true });
  }

  function focusTopic(id: string | undefined) {
    const current = id && topicRects.get(id);
    if (current) current.el.focus({ preventScroll: true });
    else focusBoard();
  }

  /** `fresh`: the topic was just added, so Escape on a blank one brings its placeholder back. */
  function editTopic(id: string, selectAll = false, fresh = false) {
    const current = topicRects.get(id);
    if (!current) return false;
    selectTopic(id);
    return startEditor(current.contents, current.topic.text, t("card.editMindMapTopic"),
      (text) => changeTopic(id, 'text', text), { topicId: id, selectAll, fresh, onInput: () => {
        // The topic is as large as what is typed so far; a line just begun counts too.
        const mm = readMindmap(node.folio);
        const body = current.el.parentElement;
        if (mm && body && editor) reflowMindmap(body, node, topicChange(mm, id, 'text', editor.input.value.replace(/\n$/, '\n\u200b')), topicRects, joins());
      } });
  }

  function changeTopic(id: string, action: string, value?: TopicValue, { focus = false, editNew = false }: {focus?:boolean,editNew?:boolean} = {}) {
    const mm = readMindmap(node.folio);
    if (!mm) return;
    const next = topicChange(mm, id, action, value);
    if (next === mm) return;
    if (action === 'delete') {
      selectedTopic = locateTopic(mm, id)?.parent?.id || next.root.id;
    } else if (action === 'add' || action === 'sibling') {
      const origin = locateTopic(next, id);
      const created = action === 'sibling' && origin?.parent
        ? origin.parent.children[origin.index + 1] : origin?.topic.children.at(-1);
      if (!created) return;
      selectedTopic = created.id;
    } else {
      selectedTopic = id;
    }
    patch(mindmapPatch(node, mm, next, joins(), ctx.mapGrid?.()));
    if (editNew) editTopic(selectedTopic, true, true);
    else if (focus) focusTopic(selectedTopic);
  }

  /** The selected topic and those picked with it, in that order. */
  function topicSelection() {
    if (!selectedTopic) return [];
    return [selectedTopic, ...[...pickedTopics].filter((id) => id !== selectedTopic && topicRects.has(id))];
  }

  function pickTopic(id: string) {
    if (!selectedTopic) {
      selectTopic(id);
      focusTopic(id);
      return;
    }
    if (id === selectedTopic) return;
    closeTools();
    if (pickedTopics.has(id)) pickedTopics.delete(id);
    else pickedTopics.add(id);
    paintTopics();
    // The press left the focus on the picked topic; keys act from the selected one.
    focusTopic(selectedTopic);
    ctx.onToolsChange?.();
  }

  function paintTopics() {
    let picking = false;
    let layer: HTMLElement | null = null;
    for (const { topic, el } of topicRects.values()) {
      const active = ctx.selected && selectedTopic === topic.id;
      const picked = Boolean(ctx.selected && !active && selectedTopic && pickedTopics.has(topic.id));
      el.dataset.picked = String(picked);
      el.dataset.active = String(Boolean(active));
      el.tabIndex = active ? 0 : -1;
      if (!active && el === host.ownerDocument.activeElement) el.blur();
      picking ||= picked;
      layer ||= el.parentElement;
    }
    host.classList.toggle("has-active-topic", Boolean(ctx.selected && selectedTopic && topicRects.has(selectedTopic)));
    if (layer) layer.dataset.picking = String(picking);
  }

  function selectTopic(id: string, keepPicked = false) {
    if (id !== selectedTopic) closeTools();
    if (!keepPicked) pickedTopics = new Set();
    selectedTopic = id;
    paintTopics();
    ctx.onToolsChange?.();
  }

  /** A topic as drawn; one folded away stands in the topic it is folded into, where its lines end. */
  function shownTopic(id: string) {
    const rect = topicRects.get(id);
    if (rect) return rect;
    const mm = readMindmap(node.folio);
    const summary = mm && locateTopic(mm, id)?.summary?.topic;
    const shown = mm && topicPath(summary || mm.root, id)?.reverse().find((topic) => topicRects.has(topic.id));
    return shown ? topicRects.get(shown.id) : undefined;
  }

  function dragTopic(id: string, event: PointerEvent) {
    // A topic not yet picked moves the whole map with the card; a picked one is dragged on its own
    // (to another topic, or out as a map of its own).
    if (!ctx.trackTopic || !ctx.selected || selectedTopic !== id) return;
    const map = readMindmap(node.folio);
    const origin = map && findTopic(map.root, id);
    if (!map || !origin?.parent) return;
    const mm: MindmapData = map;
    event.stopPropagation();
    const dom = host.ownerDocument;
    let marked: HTMLElement | null;
    let ghost: HTMLElement | null;
    const clear = () => {
      marked?.classList.remove('is-reparent-target');
      marked = null;
    };
    const moved = (pointer: PointerEvent) => Math.hypot(pointer.clientX - event.clientX, pointer.clientY - event.clientY) >= 5;
    const { topic: branch, parent } = origin;
    const family = node.folio?.fontFamily;
    const geometry = layoutMindmap(mm, family, joins());
    const across = ['down', 'up', 'timeline'].includes(geometry.direction);
    const [axis, extent, cross, breadth] = across ? (['x', 'width', 'y', 'height'] as const) : (['y', 'height', 'x', 'width'] as const);
    const own = [...topicRects.values()].filter((rect) => findTopic(mm.root, rect.topic.id) && !findTopic(branch, rect.topic.id));
    type Drop = { el: HTMLElement; next?: MindmapData; anchor?: string; after?: boolean };
    const orders = new Map<string, Drop | null>();
    // Between two siblings (or past the first or last): the map as it would be, or null when nothing moves.
    const orderAt = (anchor: string, after: boolean) => {
      const key = `${after} ${anchor}`;
      if (!orders.has(key)) {
        const next = topicChange(mm, id, after ? 'after' : 'before', anchor);
        const el = topicRects.get(anchor)?.el;
        orders.set(key, next === mm || !el ? null : { el, next, anchor, after });
      }
      return orders.get(key) ?? null;
    };
    // Topics are found by where they lay when the drag began: the preview moves them about.
    const start = topicRects.get(id);
    const middle = (rect: Rect) => rect[cross] + rect[breadth] / 2;
    // A topic others join stands between their branches, not in the row of its own.
    const isApart = (topic: MindmapTopic) => geometry.joined.has(topic.id);
    const block = (topic: MindmapTopic) => {
      const apart = [...topicRects.values()].filter((rect) => rect.topic !== topic && isApart(rect.topic) && findTopic(topic, rect.topic.id));
      const rects = [...topicRects.values()].filter((rect) => findTopic(topic, rect.topic.id) && !apart.some((item) => findTopic(item.topic, rect.topic.id)));
      return { from: Math.min(...rects.map((rect) => rect[axis])), to: Math.max(...rects.map((rect) => rect[axis] + rect[extent])) };
    };
    const hub = topicRects.get(parent.id);
    const twoSided = geometry.direction === 'both' && parent.id === mm.root.id;
    const isBack = (rect: Rect) => Boolean(hub && geometry.direction !== 'list' && middle(rect) < middle(hub));
    const kin = isApart(branch) ? [] : parent.children.filter((topic) => !isApart(topic)).map((topic) => ({ topic, rect: topicRects.get(topic.id), ...block(topic) }))
      .flatMap(({ rect, ...item }) => rect ? [{ ...item, rect, back: isBack(rect) }] : []);
    const wasBack = Boolean(start && isBack(start));
    /** How near the card still counts as in it, and how far a topic is pulled outwards to go into another. */
    const NEAR = 48, PULL = 36;
    let last: { into: boolean; order?: string } = { into: false };
    let grabbed: number | null = null;
    /**
     * Along its siblings a topic is sorted, however it crosses them. Pulled outwards, towards where subtopics
     * grow, it goes into the sibling beside it. Elsewhere in the map: onto a topic goes into it, between two
     * goes between them.
     */
    const dropInside = (pointer: PointerEvent): Drop | null => {
      const sheet = start?.el.parentElement;
      if (!sheet) return null;
      const box = sheet.getBoundingClientRect();
      const scale = box.width / sheet.offsetWidth || 1;
      const p = { x: (pointer.clientX - box.left) / scale, y: (pointer.clientY - box.top) / scale };
      grabbed ??= cross === 'x' ? (event.clientX - box.left) / scale : (event.clientY - box.top) / scale;
      const near = NEAR / scale;
      const back = twoSided && hub ? p.x < middle(hub) : wasBack;
      const run = kin.filter((item) => !twoSided || item.back === back);
      const others = run.filter((item) => item.topic.id !== id).sort((a, b) => a.from - b.from);
      const from = back === wasBack ? grabbed : others[0] ? middle(others[0].rect) : p[cross];
      const outward = (p[cross] - from) * ((geometry.direction === 'timeline' || twoSided ? back : wasBack) ? -1 : 1);
      const pulled = outward >= (last.into ? PULL - 10 : PULL) / scale;
      const beside = others.length > 0 && !pulled
        && p[cross] >= Math.min(...run.map((item) => item.rect[cross])) - near
        && p[cross] <= Math.max(...run.map((item) => item.rect[cross] + item.rect[breadth])) + near;
      const sort = () => {
        const place = (at: number) => {
          const next = others.find((item) => at < (item.from + item.to) / 2);
          return { anchor: (next ?? others[others.length - 1]).topic.id, after: !next };
        };
        // A hand resting on the line between two places does not flicker between them.
        const spots = [p[axis], p[axis] - 4 / scale, p[axis] + 4 / scale].map(place);
        const spot = spots.find((item) => `${item.after} ${item.anchor}` === last.order) ?? spots[0];
        last = { into: false, order: `${spot.after} ${spot.anchor}` };
        return orderAt(spot.anchor, spot.after);
      };
      const into = (el: HTMLElement): Drop => {
        last = { into: true };
        return { el };
      };
      if (beside && p[axis] >= Math.min(...run.map((item) => item.from)) && p[axis] <= Math.max(...run.map((item) => item.to))) return sort();
      const hit = own.find((rect) => p.x >= rect.x && p.x <= rect.x + rect.width && p.y >= rect.y && p.y <= rect.y + rect.height);
      if (hit && hit.topic.id !== parent.id) return into(hit.el);
      let best: { size: number; anchor: string; after: boolean } | null = null;
      for (const item of own) {
        if (item.topic.id === parent.id) continue;
        const children = item.topic.collapsed ? [] : item.topic.children
          .filter((child, i) => geometry.direction !== 'both' || item.topic.id !== mm.root.id
            || (p.x < item.x + item.width / 2) === (rootSide(child, i) === 'left'))
          .map((child) => topicRects.get(child.id)).filter((rect) => rect !== undefined);
        for (let i = 0; i <= children.length && children.length; i++) {
          const before = children[i - 1], after = children[i];
          // In an outline a branch's own topics lie between it and its next sibling.
          const end = before && (geometry.direction === 'list' ? block(before.topic).to : before[axis] + before[extent]);
          const from = end ?? after[axis] - 14;
          const to = after ? after[axis] : from + 14;
          const beside = [before, after].filter((rect) => rect !== undefined);
          if (p[axis] < from || p[axis] > to || p[cross] < Math.min(...beside.map((rect) => rect[cross])) - 12
            || p[cross] > Math.max(...beside.map((rect) => rect[cross] + rect[breadth])) + 12) continue;
          if (!best || to - from <= best.size) best = { size: to - from, anchor: (before ?? after).topic.id, after: Boolean(before) };
        }
      }
      last = { into: false };
      if (best) return orderAt(best.anchor, best.after);
      const row = pulled && others.find((item) => p[axis] >= item.rect[axis] && p[axis] <= item.rect[axis] + item.rect[extent]
        && Math.abs(p[cross] - middle(item.rect)) <= item.rect[breadth] / 2 + near);
      if (row) return into(row.rect.el);
      return beside ? sort() : null;
    };
    const over = (pointer: PointerEvent) => dom.elementFromPoint(pointer.clientX, pointer.clientY);
    // Leaving the map takes a clear step away from its card.
    const isNear = (pointer: PointerEvent) => {
      const box = host.getBoundingClientRect();
      return pointer.clientX >= box.left - NEAR && pointer.clientX <= box.right + NEAR
        && pointer.clientY >= box.top - NEAR && pointer.clientY <= box.bottom + NEAR;
    };
    // Into a topic of this map or beside one, or into a topic of another map.
    const dropAt = (pointer: PointerEvent): Drop | null => {
      if (!moved(pointer)) return null;
      const under = over(pointer);
      const hit = under && !host.contains(under) ? under.closest<HTMLElement>('[data-topic-id]') : null;
      if (hit && hit.dataset.summary !== 'true' && hit.closest('.folio-mindmap')) return { el: hit };
      return isNear(pointer) ? dropInside(pointer) : null;
    };
    let shown: Drop | null = null;
    // The topics take the places they would have, the dragged branch see-through in its new one.
    const preview = (drop: Drop | null) => {
      const next = drop?.next ? drop : null;
      if (next === shown) return;
      shown = next;
      const after = next?.next && layoutMindmap(next.next, family, joins());
      const boxes = (map: ReturnType<typeof layoutMindmap>) => new Map([...map.rects, ...map.extras.summaries.map((item) => item.box)].map((box) => [box.topic.id, box]));
      const old = boxes(geometry), places = after && boxes(after);
      for (const [topicId, { el }] of topicRects) {
        const a = old.get(topicId), b = places?.get(topicId);
        if (a && b) el.style.translate = `${b.x - a.x}px ${b.y - a.y}px`;
        else el.style.removeProperty('translate');
      }
      host.classList.toggle('is-topic-sorting', Boolean(places));
    };
    const finish = () => {
      clear();
      preview(null);
      for (const { el } of topicRects.values()) el.classList.remove('is-drop-preview');
      if (ghost) dom.defaultView?.setTimeout(() => host.classList.remove('is-topic-dragging'), 160);
      ghost?.remove();
      ghost = null;
    };
    ctx.trackTopic(event, (pointer) => {
      if (moved(pointer)) {
        if (!ghost) {
          ghost = element(dom.body, 'div', 'folio-topic-ghost', branch.text.trim() || t("card.emptyTopic"));
          // The dragged branch is see-through wherever it is shown; every change of place is animated.
          host.classList.add('is-topic-dragging');
          for (const [topicId, { el }] of topicRects) el.classList.toggle('is-drop-preview', Boolean(findTopic(branch, topicId)));
        }
        ghost.style.left = `${pointer.clientX + 14}px`;
        ghost.style.top = `${pointer.clientY + 10}px`;
      }
      const drop = dropAt(pointer);
      if (ghost) {
        ghost.dataset.mode = drop ? 'attach' : isNear(pointer) ? 'stay' : 'split';
        ghost.dataset.label = drop?.next ? t("card.reorderHere") : drop ? t("card.moveInto") : isNear(pointer) ? '' : t("card.split");
      }
      preview(drop);
      const target = drop && !drop.next ? drop.el : null;
      if (target === marked) return;
      clear();
      marked = target;
      marked?.classList.add('is-reparent-target');
    }, (pointer) => {
      const drop = dropAt(pointer);
      const inside = isNear(pointer);
      finish();
      if (!moved(pointer)) return;
      if (drop && host.contains(drop.el)) {
        if (!ctx.selected) ctx.select?.();
        if (drop.anchor) changeTopic(id, drop.after ? 'after' : 'before', drop.anchor, { focus: true });
        else changeTopic(id, 'move', drop.el.dataset.topicId, { focus: true });
        return;
      }
      if (inside) return;
      // Onto another map, or out onto the canvas: the board moves the branch between cards.
      ctx.dropTopic?.(node.id, id, pointer, drop?.el ?? null);
    }, finish);
  }

  let endConverge: (() => void) | null = null;
  /** Lines from the picked topics to one chosen next with a click: several branches lead into it. */
  function startConverge() {
    const ids = topicSelection();
    if (!ids.length || !ctx.convergeTopics) return;
    endConverge?.();
    closeTools();
    const dom = host.ownerDocument;
    const watch = new AbortController();
    const hint = element(dom.body, 'div', 'folio-topic-ghost', t("card.convergeHint"));
    const anchor = topicRects.get(ids[0])?.el.getBoundingClientRect();
    const place = (x: number, y: number) => { hint.style.left = `${x + 14}px`; hint.style.top = `${y + 10}px`; };
    if (anchor) place(anchor.right, anchor.top);
    host.classList.add('is-converging');
    const end = () => {
      watch.abort();
      hint.remove();
      host.classList.remove('is-converging');
      endConverge = null;
    };
    endConverge = end;
    const options = { capture: true, signal: watch.signal };
    dom.addEventListener('pointermove', (event) => place(event.clientX, event.clientY), options);
    dom.addEventListener('pointerdown', (event) => {
      const topic = (event.target as Element | null)?.closest<HTMLElement>('[data-topic-id]');
      const target = topic && host.contains(topic) ? topic.dataset.topicId : undefined;
      end();
      if (!target || event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      ctx.convergeTopics?.(ids, target);
    }, options);
    dom.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      end();
    }, options);
    focusTopic(ids[0]);
  }

  function changeExtra(field: ExtraField, id: string, change: ExtraEdit) {
    const mm = readMindmap(node.folio);
    const next = mm && extraChange(mm, field, id, change);
    if (!next || next === mm) return false;
    patch(mindmapPatch(node, mm, next, joins(), ctx.mapGrid?.()));
    return true;
  }

  function addMapExtra(kind: string) {
    const mm = readMindmap(node.folio);
    if (!mm) return false;
    const id = selectedTopic || mm.root.id;
    const ids = topicSelection().filter((item) => findTopic(mm.root, item));
    const added = addExtra(mm, ids.length ? ids : id, kind);
    if (!added) return;
    closeTools();
    patch(mindmapPatch(node, mm, added.mm, joins(), ctx.mapGrid?.()));
    if (kind === 'summary') editTopic(added.id, true, true);
    else focusTopic(id);
  }

  /** ⌘C / ⌘X on topics: each picked branch goes out as a mind map of its own (and an outline as text). */
  function copyTopics(event: ClipboardEvent, cut: boolean) {
    if (cardKind(node) !== 'mindmap' || !ctx.selected || editor || !event.clipboardData) return false;
    const mm = readMindmap(node.folio);
    if (!mm) return false;
    const topics = outermostTopics(mm, topicSelection()).filter(topic => topic !== mm.root);
    if (!topics.length) return false;
    const nodes = topics.map(({ id }) => {
      const branch = extractTopic(mm, id);
      if (!branch) return null;
      const { topic, extras } = branch;
      const fields = mindmapFromTopic(topic, mm, extras);
      const rect = topicRects.get(id);
      const box = layoutMindmap(fields.folio.mm).rects[0];
      return {
        id: topicId(), ...fields,
        x: Math.round(node.x + (rect ? rect.x : 0) - fields.folio.ox - box.x),
        y: Math.round(node.y + (rect ? rect.y : 0) - fields.folio.oy - box.y),
      };
    });
    if (nodes.includes(null)) return false;
    event.clipboardData.setData(CANVAS_CLIPBOARD, JSON.stringify({ nodes, edges: [] }));
    event.clipboardData.setData('text/plain', topics.flatMap(topic => topicOutline(topic)).join('\n'));
    event.preventDefault();
    if (cut) deleteTopics(topics.map(topic => topic.id));
    return true;
  }

  /** ⌘V with a topic selected: copied maps come in under it, and each line of text is a new subtopic. */
  function pasteTopics(event: ClipboardEvent, hasBundle: boolean) {
    if (cardKind(node) !== 'mindmap' || !ctx.selected || editor || !selectedTopic || !event.clipboardData) return false;
    if ((event.target as HTMLElement)?.closest?.('input,textarea,[contenteditable="true"]')) return false;
    const mm = readMindmap(node.folio);
    if (!mm || !findTopic(mm.root, selectedTopic)) return false;
    const data = event.clipboardData;
    const plain = data.getData('text/plain') || '';
    let bundle = hasBundle ? data.getData(CANVAS_CLIPBOARD) : '';
    if (!bundle && /^\s*\{/.test(plain)) bundle = plain;
    let next = mm;
    const made: string[] = [];
    // Stage the whole paste before patching. A failed attachment must not select
    // the previous last child or leave a partially pasted selection.
    const parentId = selectedTopic;
    const rejectPaste = () => {
      // This was a topic paste, not a request to create unrelated cards.
      event.preventDefault();
      return true;
    };
    const attached = (updated: MindmapData | null) => {
      if (!updated || updated === next) return false;
      const child = findTopic(updated.root, parentId)?.topic.children.at(-1);
      if (!child) return false;
      made.push(child.id);
      next = updated;
      return true;
    };
    if (bundle) {
      let payload: CanvasData;
      try { payload = (JSON.parse as (input:string)=>CanvasData)(bundle); } catch { return false; }
      if (versionIssue(payload)) return false;
      const maps = Array.isArray(payload?.nodes) ? payload.nodes.map((item) => item?.folio?.kind === 'mindmap' && readMindmap(item.folio)) : [];
      // Cards that are not all mind maps paste onto the board as cards.
      if (!maps.length || maps.some((map) => !map)) return false;
      for (const map of (maps as MindmapData[])) {
        const extras: Extras = {};
        for (const field of EXTRA_FIELDS) {
          const inner = Array.isArray(map[field]) ? map[field].filter((entry) => validExtra(entry) && entry.parent !== WHOLE_MAP) : [];
          if (inner.length) extras[field] = inner;
        }
        if (!attached(graftTopic(next, parentId, map.root, extras))) return rejectPaste();
      }
    } else {
      if (data.files?.length && !plain.trim()) return false;
      for (const line of topicLines(plain)) {
        if (!attached(topicChange(next, parentId, 'add', line))) return rejectPaste();
      }
    }
    if (!made.length) return false;
    event.preventDefault();
    patch(mindmapPatch(node, mm, next, joins(), ctx.mapGrid?.()));
    selectedTopic = made[0];
    pickedTopics = new Set(made.slice(1));
    paintTopics();
    focusTopic(made[0]);
    return true;
  }

  /** Delete the picked branches together (one undo step). */
  function deleteTopics(ids: string[]) {
    const mm = readMindmap(node.folio);
    if (!mm) return;
    let next = mm;
    for (const id of ids) next = topicChange(next, id, 'delete');
    if (next === mm) return;
    selectedTopic = locateTopic(mm, ids[0])?.parent?.id || next.root.id;
    pickedTopics = new Set();
    patch(mindmapPatch(node, mm, next, joins(), ctx.mapGrid?.()));
    focusTopic(selectedTopic);
  }

  function editBoundary(id: string, label: HTMLElement) {
    const mm = readMindmap(node.folio);
    const entry = mm?.boundaries?.find((item) => validExtra(item) && item.id === id);
    if (!entry) return false;
    if (!ctx.selected) ctx.select?.();
    return startEditor(label, typeof entry.label === 'string' ? entry.label : '', t("card.editBoundaryTitle"),
      (text) => changeExtra('boundaries', id, { label: text.trim() || undefined }), { singleLine: true });
  }

  /** The boundary and summary controls for the runs this topic belongs to (or the summary it is). */
  function extraControls(drawer: HTMLElement, mm: MindmapData, topic: MindmapTopic) {
    const own = summaryOfTopic(mm, topic.id);
    if (!own) {
      element(drawer, 'div', 'folio-popover-label', t("card.boundariesAndSummaries"));
      optionStrip(drawer, {
        field: 'mapExtra', tiles: true,
        options: [
          { value: 'boundary', label: t("card.addBoundary"), art: art.boundary(), text: t("card.addBoundary") },
          { value: 'summary', label: t("card.addSummary"), art: art.summary(), text: t("card.addSummary") },
        ],
        onChange: (value) => { addMapExtra(value); return false; },
      });
    }
    const covers = (entry: MindmapExtra) => extraRun(mm, entry)?.topics.some((item) => item.id === topic.id);
    const spans = (parent: HTMLElement, field: ExtraField, entry: MindmapExtra) => optionStrip(parent, {
      title: t("card.range"), field: field === 'boundaries' ? 'boundarySpan' : 'summarySpan', tiles: true,
      options: [['grow-start', t("card.includePreviousItem")], ['grow-end', t("card.includeNextItem")], ['shrink-start', t("card.excludeFirstItem")], ['shrink-end', t("card.excludeLastItem")]]
        .map(([value, label]) => ({ value, label, art: art.span(value), text: label })),
      onChange: (value) => { changeExtra(field, entry.id, value); return false; },
    });
    const boundaries = (Array.isArray(mm.boundaries) ? mm.boundaries : []).filter((entry) => validExtra(entry) && covers(entry));
    for (const entry of own ? [] : boundaries) {
      const section = element(drawer, 'div', 'folio-map-extra');
      section.dataset.boundaryId = entry.id;
      element(section, 'div', 'folio-popover-label', t("card.boundary"));
      const title = control(element(section, 'input', 'folio-map-extra-title'));
      title.type = 'text';
      title.placeholder = t("card.boundaryTitleOptional");
      title.value = typeof entry.label === 'string' ? entry.label : '';
      title.setAttribute('aria-label', t("card.boundaryTitle"));
      title.addEventListener('change', () => changeExtra('boundaries', entry.id, { label: title.value.trim() || undefined }));
      title.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' && !event.isComposing) title.blur();
      });
      optionStrip(section, {
        title: t("card.lineStyle"), field: 'boundaryDash', value: entry.dash && ['solid', 'dotted'].includes(entry.dash) ? entry.dash : 'dashed', tiles: true,
        options: [['dashed', t("card.dashed")], ['dotted', t("card.dotted")], ['solid', t("card.solid")]]
          .map(([value, label]) => ({ value, label, art: art.border(value), text: label })),
        onChange: (value) => changeExtra('boundaries', entry.id, { dash: value === 'solid' || value === 'dotted' ? value : undefined }),
      });
      optionStrip(section, {
        title: t("card.fill"), field: 'boundaryFill', value: entry.fill === 'none' ? 'none' : 'tint', tiles: true,
        options: [['tint', t("card.light")], ['none', t("card.none")]].map(([value, label]) => ({ value, label, art: art.tint(value === 'tint'), text: label })),
        onChange: (value) => changeExtra('boundaries', entry.id, { fill: value === 'none' ? 'none' : undefined }),
      });
      spans(section, 'boundaries', entry);
      const remove = button(section, t("card.removeBoundary"), () => {
        closeTools();
        changeExtra('boundaries', entry.id, 'delete');
        focusTopic(topic.id);
      }, 'folio-map-extra-remove');
      remove.dataset.danger = 'true';
    }
    const summaries = own ? [own] : (Array.isArray(mm.summaries) ? mm.summaries : []).filter(validSummary).filter(covers);
    for (const entry of summaries) {
      const section = element(drawer, 'div', 'folio-map-extra');
      section.dataset.summaryId = entry.id;
      element(section, 'div', 'folio-popover-label', own ? t("card.summaryRange") : t("card.summary", { title: entry.topic.text.trim().slice(0, 24) || t("card.blankSummary") }));
      spans(section, 'summaries', entry);
      const remove = button(section, t("card.deleteSummary"), () => {
        closeTools();
        changeExtra('summaries', entry.id, 'delete');
        focusTopic(own ? extraRun(mm, own)?.topics[0]?.id : topic.id);
      }, 'folio-map-extra-remove');
      remove.dataset.danger = 'true';
    }
  }

  function topicActions(drawer: HTMLElement, mm: MindmapData, topic: MindmapTopic) {
    const label = topic.text.trim().replace(/\s+/g, ' ') || t("card.emptyTopic");
    element(drawer, 'p', 'folio-topic-selection', label);
    if (summaryOfTopic(mm, topic.id)) {
      const actions = element(drawer, 'div', 'folio-topic-commands');
      button(actions, t("card.editSummary"), () => editTopic(topic.id)).dataset.key = 'F2';
      extraControls(drawer, mm, topic);
      return;
    }
    const actions = element(drawer, 'div', 'folio-topic-commands');
    // The keys show in the buttons' hover tips; a topic itself has none.
    button(actions, t("card.editTopic"), () => editTopic(topic.id)).dataset.key = 'F2';
    if (ctx.convergeTopics) button(actions, t("card.convergeInto"), startConverge, null, t("card.convergeHelp"));
    button(actions, t("card.addChildTopic"), () => changeTopic(topic.id, 'add', t("card.newTopic"), { editNew: true })).dataset.key = 'Tab';
    const match = findTopic(mm.root, topic.id);
    if (!match?.parent) {
      extraControls(drawer, mm, topic);
      return;
    }
    button(actions, t("card.addSiblingTopic"), () => changeTopic(topic.id, 'sibling', t("card.newTopic"), { editNew: true })).dataset.key = 'Enter';
    const remove = button(actions, t("card.deleteBranch"), () => {
      closeTools();
      changeTopic(topic.id, 'delete', undefined, { focus: true });
    }, null, t("card.deleteTopicAndItsBranches"));
    remove.dataset.danger = 'true';
    remove.dataset.key = 'Delete';
    const candidates = [...topicRects.values()].filter((item) => item.topic.id !== match.parent?.id
      && !findTopic(match.topic, item.topic.id));
    const options = candidates.map((item) =>
      [item.topic.id, item.topic.text.trim().replace(/\s+/g, ' ').slice(0, 42) || t("card.emptyTopic")]);
    const list = selectField(drawer, t("card.moveTo"), [['', options.length ? t("card.chooseNewParentTopic") : t("card.noTopicsAvailable")], ...options], '', (id) => {
      if (!id) return;
      closeTools();
      changeTopic(topic.id, 'move', id, { focus: true });
    });
    list.setAttribute('aria-label', t("card.chooseAParentForThisTopic"));
    list.disabled = !options.length;
    extraControls(drawer, mm, topic);
  }

  function imageSettings(drawer: HTMLElement) {
    const setFolioField = (field: string, value: string|boolean|number) => node.folio?.[field] === value || patchFolio({ [field]: value });
    const framed = () => node.folio?.showName !== false;
    optionStrip(drawer, {
      title: t("card.size"), field: 'imageSize', tiles: true,
      options: ([[1, t("card.originalSize")], [0.75, '75%'], [0.5, '50%'], [0.25, '25%']] as [number,string][])
        .map(([value, label]) => ({ value, label, art: art.size(value), text: label })),
      onChange: (value) => {
        const picture = (card?.querySelector('.folio-file-preview') as HTMLImageElement);
        const apply = () => {
          if (disposed || !picture.naturalWidth || !picture.naturalHeight) return;
          // The size of the part shown; a caption under the picture keeps its height.
          const shown = cropOf(node);
          const extra = Number(node.folio?.captionHeight) || 0;
          const width = Math.max(24, Math.round(picture.naturalWidth * shown.w * value));
          const height = Math.max(24, Math.round(picture.naturalHeight * shown.h * value));
          patch(framed() ? { width: width + FILE_CHROME.width, height: height + FILE_CHROME.height + extra } : { width, height: height + extra });
        };
        // A lazily loaded picture may not know its size yet: apply once it does.
        if (picture?.naturalWidth) apply();
        else picture?.decode?.().then(apply, () => {});
        return false;
      },
    });
    optionStrip(drawer, {
      title: t("card.aspectRatio"), field: 'lockRatio', value: locksRatio(node), tiles: true,
      options: ([[true, t("card.locked")], [false, t("card.free")]] as [boolean, string][]).map(([value, label]) => ({ value, label, art: art.ratio(value), text: label })),
      onChange: (value) => setFolioField('lockRatio', value),
    });
    shapeSettings(drawer, node, patchFolio);
    flipStrip(drawer);
    optionStrip(drawer, {
      title: t("card.fileName"), field: 'showName', value: framed(), tiles: true,
      options: ([[true, t("card.show")], [false, t("card.hide")]] as [boolean, string][]).map(([value, label]) => ({ value, label, art: art.caption(value), text: label })),
      onChange: (value) => {
        const fields = { showName: value };
        // Keep the picture the same size when its frame comes or goes.
        const grow = value ? 1 : -1;
        const resize = framed() !== value
          ? { width: Math.max(24, node.width + grow * FILE_CHROME.width), height: Math.max(24, node.height + grow * FILE_CHROME.height) } : {};
        return patch({ ...resize, folio: { ...node.folio, ...fields } });
      },
    });
    linkField(drawer);
  }

  /** Two toggles: mirror left to right, and upside down. */
  function flipStrip(drawer: HTMLElement) {
    const block = element(drawer, 'div', 'fc-option-block');
    element(block, 'div', 'fc-option-title', t("card.flip"));
    const strip = element(block, 'div', 'fc-option-strip');
    strip.setAttribute('role', 'group');
    strip.setAttribute('aria-label', t("card.flip"));
    strip.dataset.appearanceField = 'flip';
    strip.dataset.stretch = 'true';
    strip.dataset.tiles = 'true';
    strip.dataset.columns = '2';
    for (const [axis, field, label] of [['h', 'flipH', t("card.flipHorizontally")], ['v', 'flipV', t("card.flipVertically")]]) {
      const toggle = element(strip, 'button', 'fc-option');
      toggle.type = 'button';
      toggle.dataset.value = axis;
      toggle.setAttribute('aria-label', label);
      art.flip(axis)(toggle);
      element(toggle, 'span', 'fc-option-text', label.slice(0, 2));
      toggle.setAttribute('aria-pressed', String(node.folio?.[field] === true));
      toggle.addEventListener('click', (event) => {
        event.stopPropagation();
        const folio = { ...node.folio };
        if (folio[field] === true) delete folio[field];
        else folio[field] = true;
        if (patch({ folio })) toggle.setAttribute('aria-pressed', String(node.folio?.[field] === true));
      });
    }
  }

  /** The picture's link (shown as a strip above it), typed or pasted. */
  function linkField(drawer: HTMLElement) {
    const block = element(drawer, 'div', 'fc-option-block');
    element(block, 'div', 'fc-option-title', t("card.link"));
    const row = element(block, 'div', 'folio-media-link-field');
    ctx.icon?.(row, 'globe');
    const input = control(element(row, 'input', 'folio-media-link-input'));
    input.type = 'url';
    input.placeholder = t("card.pasteUrlAndPressEnterTo");
    input.value = string(node.folio?.link);
    input.setAttribute('aria-label', t("card.imageLink"));
    const save = () => {
      let url = input.value.trim();
      if (url && !/^[a-z][a-z0-9+.-]*:/i.test(url)) url = `https://${url}`;
      if (url && !safeUrl(url)) {
        input.setAttribute('aria-invalid', 'true');
        return;
      }
      input.removeAttribute('aria-invalid');
      if (url === string(node.folio?.link)) return;
      const folio = { ...node.folio };
      if (url) folio.link = url;
      else delete folio.link;
      if (patch({ folio })) fitMediaExtras();
    };
    input.addEventListener('change', save);
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault();
        save();
      }
    });
    if (string(node.folio?.link)) {
      const clear = button(row, '', () => {
        input.value = '';
        save();
        clear.remove();
      }, 'folio-media-link-clear', t("card.removeLink"));
      ctx.icon?.(clear, 'x');
    }
  }

  /**
   * A picture's link strip and caption are part of the card: its height is the picture's plus
   * theirs. The height already counted is kept in folio.captionHeight, so opening a
   * board never resizes anything; only editing the caption or link does, in the same undo step.
   */
  function fitMediaExtras() {
    window.setTimeout(() => {
      if (disposed || editor || !card?.isConnected) return;
      // Each one's own height and margins (the capsules sit a little apart from the picture).
      const measure = (el: HTMLElement | null) => {
        if (!el || el.hidden || !el.isConnected) return 0;
        const style = (el.ownerDocument.defaultView as ViewWindow).getComputedStyle(el);
        return Math.ceil(el.offsetHeight + (Number.parseFloat(style.marginTop) || 0) + (Number.parseFloat(style.marginBottom) || 0));
      };
      const height = measure(card.querySelector('.folio-media-link')) + measure(card.querySelector('.folio-media-desc'));
      const counted = Number(node.folio?.captionHeight) || 0;
      if (height === counted) return;
      const folio = { ...node.folio };
      if (height) folio.captionHeight = height;
      else delete folio.captionHeight;
      patch({ height: Math.max(24, Math.round(node.height - counted + height)), folio }, { history: false });
    }, 40);
  }

  function editDescription() {
    if (!media.desc || editor) return false;
    if (!ctx.selected) ctx.select?.();
    media.desc.hidden = false;
    card.dataset.mediaExtras = 'true';
    return startEditor(media.desc, string(node.folio?.caption), t("card.editCaption"), (text) => {
      const value = text.replace(/\s+$/, '');
      if (value === string(node.folio?.caption)) return;
      const folio = { ...node.folio };
      if (value) folio.caption = value;
      else delete folio.caption;
      if (patch({ folio })) fitMediaExtras();
    }, { toolbar: true });
  }

  /** File, picture and video details. */
  function infoSettings(drawer: HTMLElement) {
    const file = ctx.app?.vault?.getAbstractFileByPath?.(string(node.file));
    const grid = element(drawer, 'div', 'folio-info');
    const section = (title: string) => element(grid, 'div', 'folio-info-section', title);
    const row = (label: string, value: string|number|undefined) => {
      if (!value) return;
      element(grid, 'div', 'folio-info-label', label);
      element(grid, 'div', 'folio-info-value', String(value));
    };
    section(t("card.file"));
    row(t("card.name"), file?.name || string(node.file).split('/').at(-1));
    const folder = file?.parent?.path;
    row(t("card.location"), folder && folder !== '/' ? folder : t("card.vaultRoot"));
    const mediaFile = isVaultFile(file) ? file : null;
    row(t("card.format"), (mediaFile?.extension || string(node.file).split('.').at(-1) || '').toUpperCase());
    row(t("card.fileSize"), formatBytes(mediaFile?.stat?.size));
    if (mediaFile?.stat?.mtime) row(t("card.modified"), new Date(mediaFile.stat.mtime).toLocaleString(locale(), { hour12: false }));
    const picture = media.image;
    if (picture?.naturalWidth) {
      const w = picture.naturalWidth, h = picture.naturalHeight;
      section(t("card.image"));
      row(t("card.originalDimensions"), `${w} × ${h} px`);
      row(t("card.ratio"), aspectLabel(w, h));
      row(t("card.pixels"), `${((w * h) / 1e6).toFixed(2)} MP`);
      if (isCropped(node)) {
        const shown = cropOf(node);
        row(t("card.afterCropping"), `${Math.round(w * shown.w)} × ${Math.round(h * shown.h)} px`);
      }
      const flip = flipOf(node);
      if (flip.h || flip.v) row(t("card.flip"), [flip.h && t("card.horizontal"), flip.v && t("card.vertical")].filter(Boolean).join(t("card.separator")));
      if (gif && gif.count > 1) row(t("card.frames"), t("card.frameCount", { count: gif.count }));
    }
    const video = media.video;
    if (video?.videoWidth) {
      section(t("card.video"));
      row(t("card.size"), `${video.videoWidth} × ${video.videoHeight} px`);
      row(t("card.ratio"), aspectLabel(video.videoWidth, video.videoHeight));
      row(t("card.duration"), formatDuration(video.duration));
    }
  }

  function mapSettings(drawer: HTMLElement, mm: MindmapData) {
    const change = (field: string, value: string|boolean) => {
      const current = readMindmap(node.folio);
      if (current && current[field] !== value) patch(mindmapPatch(node, current, { ...current, [field]: value }, joins(), ctx.mapGrid?.()));
    };
    const layout = mm.layout && MAP_LAYOUTS().some(([value]) => value === mm.layout) ? mm.layout : 'right';
    const theme = mm.theme && MAP_THEMES.includes(mm.theme) ? mm.theme : 'classic';
    const choices = <V extends string>(field: string, title: string, entries: [V,string][], current: V, example: (button:HTMLElement,value:V)=>void) => {
      element(drawer, 'div', 'folio-popover-label', title);
      const grid = element(drawer, 'div', 'folio-map-examples');
      grid.dataset.mapField = field;
      for (const [value, name] of entries) {
        const option = button(grid, '', () => {
          change(field, value);
          for (const child of grid.children) child.setAttribute('aria-pressed', String(child === option));
        }, 'folio-map-example', name);
        option.dataset.value = value;
        option.setAttribute('aria-pressed', String(value === current));
        example(option, value);
        element(option, 'span', null, name);
      }
    };
    choices('layout', t("card.layout"), MAP_LAYOUTS(), layout, (option, value) => mapExample(option, value, theme));
    choices('theme', t("board.theme"), MAP_THEMES.map((value, i): [string,string] => [value, MAP_THEME_NAMES()[i]]), theme,
      (option, value) => mapExample(option, layout, value));
    optionStrip(drawer, {
      title: t("card.size"), value: mm.size || 'normal', tiles: true,
      options: [['compact', t("card.compact")], ['normal', t("card.normal")], ['large', t("card.large")]]
        .map(([value, label], level) => ({ value, label, art: art.scale(level), text: label })),
      onChange: (value) => change('size', value),
    }).dataset.mapField = 'size';
  }

  function openTopicStyle(anchor: HTMLElement) {
    const id = selectedTopic;
    if (!id) return false;
    const mm = readMindmap(node.folio);
    const topic = mm && (findTopic(mm.root, id)?.topic || summaryOfTopic(mm, id)?.topic);
    if (!topic) return false;
    return showTools('topic-style', t("card.topicStyle"), anchor, (drawer) => {
      const style = topic.style || {};
      const change = (key: string, value: string|number|boolean|undefined) => changeTopic(id, 'style', { [key]: value });
      const shapes = [['', t("card.themeDefault"), 'default'], ['rect', t("card.square")], ['rounded', t("card.corners")], ['pill', t("card.pill")], ['underline', t("card.underline")]];
      optionStrip(drawer, {
        title: t("card.shape"), field: 'topicShape', value: style.shape || '',
        options: shapes.map(([value, label, artKind]) => ({ value, label, art: art.shape(artKind || value) })),
        onChange: value => change('shape', value || undefined),
      });
      fontSizeStrip(drawer, t("card.fontSize"), 'topicFontSize', style.fontSize, [12, 14, 16, 18, 22, 28, 36, 48, 64], t("card.default"),
        value => change('fontSize', value ? Number(value) : undefined));
      const format = element(drawer, 'div', 'fc-option-strip folio-topic-format');
      format.setAttribute('role', 'group');
      format.setAttribute('aria-label', t("card.textStyle"));
      for (const [key, label, glyph, css] of ([['bold', t("card.bold"), 'B', { fontWeight: '750' }], ['italic', t("card.italic"), 'I', { fontStyle: 'italic', fontFamily: 'Georgia, serif' }]] as const)) {
        const toggle = button(format, '', () => {
          const active = toggle.getAttribute('aria-pressed') === 'true';
          change(key, !active);
          toggle.setAttribute('aria-pressed', String(!active));
        }, 'fc-option', label);
        art.glyph(glyph, css)(toggle);
        toggle.setAttribute('aria-pressed', String(style[(key)] ?? (key === 'bold' && topic === mm.root)));
      }
      surfaceColors(drawer, t("card.topicFill"), style.fill, value => change('fill', value || undefined), { empty: t("card.themeDefault") });
      button(drawer, t("card.transparentFill"), () => change('fill', 'none'));
      surfaceColors(drawer, t("card.topicTextColor"), style.textColor, value => change('textColor', value || undefined));
      surfaceColors(drawer, t("card.branchColor"), topic.branchColor, value => changeTopic(id, 'branchColor', value));
      borderStyleStrip(drawer, t("card.topicBorder"), 'topicBorder', style.border === false ? 'none' : style.borderDash || '', value => changeTopic(id, 'style', {
        border: value ? value !== 'none' : undefined, borderDash: value && value !== 'none' ? value : undefined,
      }), { withDefault: true });
      borderWidthStrip(drawer, t("card.topicBorderWidth"), 'topicBorderWidth', style.borderWidth,
        value => change('borderWidth', value ? Number(value) : undefined), { withDefault: true });
      surfaceColors(drawer, t("card.topicBorderColor"), style.borderColor, value => change('borderColor', value || undefined));
    });
  }

  function setSwatch(changes: SwatchChanges) {
    const fields = swatchPatch(node, changes);
    return !fields || patch(fields);
  }

  function shuffleSwatch() {
    return setSwatch({ color: randomNamedColor(swatchData(node).color).hex });
  }

  function copySwatch(flash: HTMLElement | null) {
    const hex = swatchData(node).color;
    if (!hex) return;
    const done = () => {
      if (!flash?.isConnected) return;
      flash.dataset.copied = 'true';
      window.setTimeout(() => { if (flash.isConnected) delete flash.dataset.copied; }, 1100);
    };
    const clipboard = host.ownerDocument.defaultView?.navigator?.clipboard;
    if (clipboard?.writeText) clipboard.writeText(hex).then(done, () => {});
  }

  /** Opens the system colour picker (wheel, sliders, eyedropper) on the swatch's colour. */
  function pickSwatch() {
    const input = (card?.querySelector('.folio-swatch-input') as HTMLInputElement);
    if (!input) return false;
    input.click();
    return true;
  }

  function swatchButton(parent: HTMLElement, className: string, label: string, draw: string[], run: (button:HTMLButtonElement)=>void) {
    const button = element(parent, 'button', className);
    button.type = 'button';
    button.setAttribute('aria-label', label);
    const icon = svg(button, 'svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2,
      'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' });
    for (const d of draw) svg(icon, 'path', { d });
    armOnPress(button, () => run(button));
    return button;
  }

  /**
   * Swatch controls act only on a card that was already selected when pressed: the press that
   * selects a card must not also shuffle or copy it. Keyboard clicks (no press) need a selection.
   */
  function armOnPress(button: HTMLElement, run: ()=>void) {
    let armed = false;
    button.addEventListener('pointerdown', (event) => {
      armed = Boolean(ctx.selected);
      if (armed) event.stopPropagation();
      else button.blur();
    });
    button.addEventListener('dblclick', (event) => event.stopPropagation());
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      const ready = event.detail ? armed : ctx.selected;
      armed = false;
      if (ready) run();
    });
  }

  function renderSwatch(body: HTMLElement) {
    const { color, name, description } = swatchData(node);
    const hex = color ? fullHex(color) : '#888888';
    const shown = name || nearestColorName(hex);
    body.classList.add('folio-swatch');
    const area = element(body, 'div', 'folio-swatch-area');
    area.style.backgroundColor = hex;
    area.style.setProperty('--folio-swatch-ink', inkOn(hex));
    const code = element(area, 'button', 'folio-swatch-code', color || '—');
    code.dataset.label = t("card.copied");
    code.type = 'button';
    code.setAttribute('aria-label', t("card.copyCode") + (color || ''));
    code.dataset.fcTip = t("card.copyColorCode");
    armOnPress(code, () => copySwatch(code));
    const input = element(area, 'input', 'folio-swatch-input');
    input.type = 'color';
    input.tabIndex = -1;
    input.setAttribute('aria-hidden', 'true');
    input.value = hex.toLowerCase();
    input.addEventListener('pointerdown', (event) => event.stopPropagation());
    // Live preview while dragging in the picker; one undo step when it is confirmed.
    input.addEventListener('input', () => {
      const live = input.value.toUpperCase();
      area.style.backgroundColor = live;
      area.style.setProperty('--folio-swatch-ink', inkOn(live));
      code.textContent = live;
    });
    input.addEventListener('change', () => setSwatch({ color: input.value }));
    swatchButton(area, 'folio-swatch-pick', t("card.changeColor"), [
      'm2 22 1-1h3l9-9', 'M3 21v-3l9-9', 'm15 6 3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3l.4.4Z',
    ], () => pickSwatch());
    const bar = element(body, 'div', 'folio-swatch-bar');
    const label = element(bar, 'div', 'folio-swatch-name', shown);
    label.dataset.fcTip = shown;
    label.dataset.fcTipClipped = '';
    swatchButton(bar, 'folio-swatch-shuffle', t("card.randomColor"), [
      'M2 18h1.4c1.3 0 2.5-.6 3.3-1.7l6.1-8.6c.7-1.1 2-1.7 3.3-1.7H22', 'm18 2 4 4-4 4',
      'M2 6h1.9c1.5 0 2.9.9 3.6 2.2', 'M22 18h-5.9c-1.3 0-2.6-.7-3.3-1.8l-.5-.8', 'm18 14 4 4-4 4',
    ], () => shuffleSwatch());
    if (description.trim()) markdown(element(body, 'div', 'folio-swatch-markdown'), description, ctx);
  }

  function swatchSettings(drawer: HTMLElement) {
    const current = swatchData(node);
    const form = element(drawer, 'form', 'folio-swatch-form');
    const colorRow = element(form, 'label', 'folio-card-field');
    element(colorRow, 'span', null, t("card.color"));
    const controls = element(colorRow, 'span', 'folio-swatch-inputs');
    const color = control(element(controls, 'input', 'folio-swatch-hex'));
    color.type = 'text';
    color.setAttribute('aria-label', t("card.swatchColor"));
    color.placeholder = '#RRGGBB';
    color.value = current.color;
    const picker = control(element(controls, 'input', 'folio-card-custom-color'));
    picker.type = 'color';
    picker.setAttribute('aria-label', t("card.chooseSwatchColor"));
    const syncPicker = () => {
      const hex = swatchColor(color.value);
      if (hex.length === 7) picker.value = hex;
      else if (hex.length === 4) picker.value = '#' + [...hex.slice(1)].map((part) => part + part).join('');
    };
    syncPicker();
    color.addEventListener('input', () => {
      color.setCustomValidity('');
      syncPicker();
    });
    picker.addEventListener('input', () => {
      color.value = picker.value.toUpperCase();
      color.setCustomValidity('');
    });
    const nameRow = element(form, 'label', 'folio-card-field');
    element(nameRow, 'span', null, t("card.name"));
    const name = control(element(nameRow, 'input', 'folio-swatch-name-input'));
    name.type = 'text';
    name.setAttribute('aria-label', t("card.swatchName"));
    name.value = current.name;
    name.placeholder = nearestColorName(current.color || '#888888');
    // Traditional colours, one hue family per row: a click applies at once.
    const grid = element(form, 'div', 'folio-swatch-picks');
    grid.setAttribute('role', 'group');
    grid.setAttribute('aria-label', t("card.traditionalColors"));
    for (const row of PICKS) for (const pick of row) {
      const chip = control(element(grid, 'button', 'folio-swatch-chip'));
      chip.type = 'button';
      chip.style.backgroundColor = pick.hex;
      chip.dataset.fcTip = pick.name + ' ' + pick.hex;
      chip.setAttribute('aria-label', pick.name);
      chip.setAttribute('aria-pressed', String(swatchColor(current.color) === pick.hex));
      chip.addEventListener('click', () => {
        if (setSwatch({ color: pick.hex })) closeTools(true);
      });
    }
    const shuffle = control(element(form, 'button', 'folio-swatch-random', t("card.randomTraditionalColor")));
    shuffle.type = 'button';
    shuffle.addEventListener('click', () => {
      if (shuffleSwatch()) closeTools(true);
    });
    const save = element(form, 'button', 'folio-popover-apply', t("card.save"));
    save.type = 'submit';
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const changedColor = color.value !== current.color;
      if (changedColor && !swatchColor(color.value)) {
        color.setCustomValidity(t("card.hexHelp"));
        color.reportValidity();
        return;
      }
      const fields = swatchPatch(node, {
        ...(changedColor ? { color: color.value } : {}),
        ...(name.value !== current.name ? { name: name.value } : {}),
      });
      if (!fields || patch(fields)) closeTools(true);
    });
    return name;
  }

  function changeLook(look: "note" | "text") {
    const from = cardKind(node);
    if (look === from) return;
    const folio = { ...node.folio, kind: look };
    // The text stays where it is: the card keeps the space around its text it had in the first look.
    const inset = folio.inset ?? (from === 'text' ? 'text' : 'note');
    if (inset === look) delete folio.inset;
    else folio.inset = inset;
    // A border chosen by hand stays, except on a card made frameless; a card is not left without one.
    if ((look === 'text' && inset !== 'text') || folio.border === 'none') delete folio.border;
    if (look === 'text') folio.markdown = true;
    return patch({ folio });
  }

  function previewPaint(sample: CanvasNode) {
    paintColors(card, sample, cardKind(node));
    const frame = card.querySelector(':scope > .folio-card-frame rect');
    if (frame && card.dataset.border !== 'none') frame.setAttribute('stroke', borderPaint(sample));
    if (isBarePicture(node)) card.style.setProperty('--folio-picture-border-color', borderPaint(sample));
  }

  function styleRibbon(drawer: HTMLElement, type: "color"|"font"|"border") {
    const columnInk = type === 'font' && cardKind(node) === 'column';
    const key = type === 'font' ? 'fontColor' : 'borderColor';
    const value = type === 'color' ? string(node.color) : string(node.folio?.[key]);
    const patchFor: (color?:string, variant?:string)=>Partial<CanvasNode> = (color, variant) => type === 'color' ? cardColorPatch(node, color, variant)
      : { folio: { ...node.folio, [key]: color } };
    const ribbon = colorRibbon(drawer, type, {
      background: surfaceHex(card),
      current: value,
      variant: node.folio?.palette,
      match: type === 'font' ? t("card.matchCard") : undefined,
      label: { color: t("card.cardBackground"), font: t("card.fontColor"), border: t("card.borderColor") }[type],
      reset: { color: t("card.followTheme"), font: t("card.automaticTextColor"), border: t("card.automaticBorder") }[type],
      choose: (color, variant) => {
        if (columnInk) return patchFolio({ fontColor: color });
        if (type !== 'color' && !color && !node.folio?.[key]) return true;
        return patch(patchFor(color, variant));
      },
      preview: (color, variant) => {
        previewPaint(color ? { ...node, ...patchFor(color, variant) } : node);
        if (columnInk) ctx.previewColumnInk?.(color);
      },
    });
    drawer.closest('.folio-card-popover')?.addEventListener('folio-close', ribbon.restore);
    return ribbon;
  }

  function closeTools(restoreFocus = false) {
    table?.closeTools?.();
    if (!tools) return;
    const { panel, anchor, life, resize } = tools;
    tools = null;
    panel.dispatchEvent(new (panel.ownerDocument.defaultView as ViewWindow).Event('folio-close'));
    delete host.dataset.styling;
    life.abort();
    resize?.disconnect();
    if (anchor.hasAttribute('aria-haspopup')) anchor.setAttribute('aria-expanded', 'false');
    else anchor.removeAttribute('aria-expanded');
    panel.remove();
    if (restoreFocus && anchor.isConnected) anchor.focus({ preventScroll: true });
  }

  function showTools(type: string, label: string, anchor: HTMLElement, render: (drawer:HTMLElement)=>HTMLElement|void) {
    if (disposed || editor || !ctx.selected || !anchor?.isConnected) return false;
    if (tools?.type === type) {
      closeTools(true);
      return true;
    }
    closeTools();
    const dom = host.ownerDocument;
    const win = (dom.defaultView as ViewWindow);
    const view = host.closest('.fc-view');
    const panel = control(element(view || dom.body, 'div', 'folio-card-popover'));
    panel.dataset.tool = type;
    // While its colour or border is being chosen, the card shows its own border, not the selection's.
    const styling = ['color', 'font', 'border'].includes(type);
    const avoidCard = styling || Boolean(anchor.closest('.fc-context-tools'));
    if (styling) host.dataset.styling = 'true';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', label);
    panel.tabIndex = -1;
    anchor.setAttribute('aria-expanded', 'true');
    const header = element(panel, 'div', 'folio-popover-header');
    element(header, 'strong', null, label);
    button(header, '×', () => closeTools(true), 'folio-popover-close', t("card.closeSettings"));
    const drawer = element(panel, 'div', 'folio-popover-body');
    const initialFocus = render(drawer);
    // The panel is placed beside its anchor once. Choices inside it can resize the card (a
    // mind-map theme, a font size) and move the anchor with it; the panel then stays where it
    // was opened, only kept inside the view, so the next choice is still under the pointer.
    // Panning or zooming the board closes it, and a window or view resize places it afresh.
    let placed: (Point & {bottom?:number}) | null = null;
    const keepInView = (position: Point & {bottom?:number}) => {
      const bounds = view?.getBoundingClientRect();
      const left = Math.max(0, bounds?.left ?? 0) + 6;
      const right = Math.min(win.innerWidth, bounds?.right ?? win.innerWidth) - 6;
      const top = Math.max(0, bounds?.top ?? 0) + 6;
      const bottom = Math.min(win.innerHeight, bounds?.bottom ?? win.innerHeight) - 6;
      const rect = panel.getBoundingClientRect();
      const dx = Math.min(0, right - (position.x + rect.width)) || Math.max(0, left - position.x);
      // Expanding the legacy colours above a toolbar grows away from the card.
      const y = position.bottom == null ? position.y : position.bottom - rect.height;
      const dy = Math.min(0, bottom - (y + rect.height)) || Math.max(0, top - y);
      const moveX = position.x + dx - rect.left;
      const moveY = y + dy - rect.top;
      if (Math.abs(moveX) >= 0.5) panel.style.left = parseFloat(panel.style.left || '0') + moveX + 'px';
      if (Math.abs(moveY) >= 0.5) panel.style.top = parseFloat(panel.style.top || '0') + moveY + 'px';
    };
    const reposition = (fresh = false) => {
      if (!anchor.isConnected || anchor.closest('[hidden]')) {
        closeTools();
        return;
      }
      if (placed && fresh !== true) {
        keepInView(placed);
        return;
      }
      if (avoidCard && anchor.parentElement) {
        const target = anchor.getBoundingClientRect();
        const group = anchor.parentElement.getBoundingClientRect();
        const avoid = host.closest('.fc-frame')?.getBoundingClientRect() ?? host.getBoundingClientRect();
        const above = target.top < avoid.top;
        const left = (group.left + group.right - panel.offsetWidth) / 2;
        positionPopup(panel, { left, top: target.top, bottom: target.bottom },
          { within: view, side: above ? 'above' : 'below', preferredRoom: 200, avoid });
      } else positionPopup(panel, anchor, { within: view });
      const rect = panel.getBoundingClientRect();
      placed = { x: rect.left, y: rect.top };
      if (styling && rect.bottom <= anchor.getBoundingClientRect().top) placed.bottom = rect.bottom;
    };
    const replace = () => reposition(true);
    const life = new win.AbortController();
    const resize = win.ResizeObserver && new win.ResizeObserver(() => reposition());
    tools = { type, panel, anchor, life, resize, reposition };
    if (panel.showPopover) {
      panel.setAttribute('popover', 'manual');
      panel.showPopover();
    }
    reposition();
    if (!tools) return false;
    resize?.observe(panel);
    // A ResizeObserver also reports once when it starts; only a real change of the view's size
    // places the panel afresh (that first report can arrive after a choice moved the anchor).
    let viewSize = view && `${view.clientWidth}x${view.clientHeight}`;
    const viewResize = view && win.ResizeObserver && new win.ResizeObserver(() => {
      const size = `${view.clientWidth}x${view.clientHeight}`;
      if (size === viewSize) return;
      viewSize = size;
      replace();
    });
    if (view) viewResize?.observe(view);
    life.signal.addEventListener('abort', () => viewResize?.disconnect());
    win.addEventListener('resize', replace, { signal: life.signal });
    dom.addEventListener('pointerdown', (event) => {
      if (!panel.contains((event.target as Node | null)) && !anchor.contains((event.target as Node | null))) closeTools();
    }, { capture: true, signal: life.signal });
    panel.addEventListener('focusout', (event) => {
      const next = event.relatedTarget;
      if (next && !panel.contains((next as Node)) && !anchor.contains((next as Node))) closeTools();
    });
    panel.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      closeTools(true);
    });
    (initialFocus || panel).focus({ preventScroll: true });
    return true;
  }

  function openTopicTools(anchor: HTMLElement) {
    const mm = readMindmap(node.folio);
    if (!mm) return false;
    const id = selectedTopic || mm.root.id;
    const topic = findTopic(mm.root, id)?.topic || summaryOfTopic(mm, id)?.topic;
    if (!topic) return false;
    return showTools('topic', t("card.topicActions"), anchor, (drawer) => topicActions(drawer, mm, topic));
  }

  function getTools(): ToolCommand[] {
    if (disposed || editor) return [];
    const kind = cardKind(node);
    const toolsForCard: ToolCommand[] = [];
    if (kind === 'mindmap') {
      const mm = readMindmap(node.folio);
      if (mm) toolsForCard.push(
        { label: t("card.mindMapSettings"), icon: 'network', popup: true, run: (anchor) => showTools('mindmap', t("card.mindMapSettings"), anchor, (drawer) => mapSettings(drawer, mm)) },
        { action: "topicActions", label: t("card.topicActions"), icon: 'git-branch', popup: true, run: openTopicTools },
        ...(selectedTopic ? [{ label: t("card.topicStyle"), icon: 'palette', popup: true, run: openTopicStyle }] : []),
      );
    } else if (kind === 'swatch') {
      toolsForCard.push(
        { action: "editColorSwatch", label: t("card.editColorSwatch"), icon: 'palette', popup: true, run: (anchor) => showTools('swatch', t("card.editColorSwatch"), anchor, swatchSettings) },
        { label: t("card.changeColor"), icon: 'pipette', run: () => pickSwatch() },
        { label: t("card.randomColor"), icon: 'shuffle', run: () => shuffleSwatch() },
        { label: t("card.copyColorCode"), icon: 'copy', run: () => copySwatch(card?.querySelector('.folio-swatch-code')) },
      );
    } else if (kind === 'table') {
      toolsForCard.push(...(table?.getTools() || []));
    } else if (kind === 'drawing') {
      toolsForCard.push(
        { label: t("card.continueDrawing"), icon: 'pen-line', run: () => ctx.keepDrawing?.() },
        { label: t("card.strokeStyle"), icon: 'pen', popup: true, run: (anchor) => showTools('stroke', t("card.strokeStyle"), anchor, strokeSettings) },
      );
      if (ctx.canSplitDrawing?.()) toolsForCard.push({
        label: pickedStroke === null ? t("board.splitDrawing") : t("board.splitStroke"), icon: 'fc-split-strokes', run: () => ctx.splitDrawing?.(pickedStroke),
      });
    } else if (kind === 'kanban') {
      toolsForCard.push({ label: t("card.addColumn"), icon: 'columns-3', run: () => (card?.querySelector('.folio-kb-addcol') as HTMLButtonElement)?.click() });
    } else if (kind === 'calendar') {
      const view = widgetUI().view;
      const month = node.folio?.mode !== 'week';
      const locked = node.folio?.locked === true;
      toolsForCard.push(
        { label: t("card.goToToday"), icon: 'calendar-check', run: () => view((folio) => { delete folio.anchor; }) },
        { label: month ? t("card.switchToWeekView") : t("card.switchToMonthView"), icon: month ? 'calendar-range' : 'calendar-days',
          run: () => view((folio) => { if (month) folio.mode = 'week'; else delete folio.mode; }) },
        { label: locked ? t("card.unlockNavigation") : t("card.lockNavigation"), icon: locked ? 'lock' : 'lock-open', pressed: locked,
          run: () => view((folio) => { if (locked) delete folio.locked; else folio.locked = true; }) },
      );
    } else if (EDITABLE.has(kind) || REFERENCE_TYPES.has(kind)) {
      if (node.type === 'text' && CONVERTIBLE_TEXT.has(kind)) {
        toolsForCard.push({
          label: t("card.textType"), icon: 'repeat', popup: true,
          run: (anchor) => showTools('type', t("card.textType"), anchor, (drawer) => {
            for (const [next, label] of TEXT_KINDS()) {
              const option = button(drawer, label, () => {
                const fields = textKindPatch(node, next);
                if (!fields || patch(fields)) closeTools(true);
              }, 'folio-type-option');
              option.setAttribute('aria-pressed', String(cardKind(node) === next || (next === 'note' && cardKind(node) === 'text')));
            }
          }),
        });
      }
      if (editTarget) {
        const editLabel = kind === 'file' ? t("card.changeFile") : REFERENCE_TYPES.has(kind) ? t("card.changeUrl")
          : ['group', 'column'].includes(kind) ? t("card.editTitle") : t("card.editContent");
        // Change file opens the system's file dialog; double-click still edits the path as text.
        if (kind === 'file' && ctx.replaceFile) toolsForCard.push({ label: editLabel, icon: 'file-up', run: () => ctx.replaceFile?.() });
        else toolsForCard.push({ label: editLabel, icon: 'pencil', run: edit });
        if (kind === 'file' && isImagePath(node.file)) {
          toolsForCard.push({ label: t("card.image"), icon: 'image', popup: true, run: (anchor) => showTools('image', t("card.image"), anchor, imageSettings) });
          if (media.image) toolsForCard.push({ label: t("card.crop"), icon: 'crop', run: () => ctx.startCrop?.() });
          if (node.folio?.showName === false) toolsForCard.push({
            label: t("card.openImage"), icon: 'external-link', run: () => navigateFile(ctx, string(node.file), string(node.subpath), false),
          });
        }
        if (kind === 'file' && media.desc) {
          toolsForCard.push({ label: string(node.folio?.caption) ? t("card.editCaption") : t("card.addCaption"), icon: 'captions', run: editDescription });
          toolsForCard.push({ label: t("card.information"), icon: 'info', popup: true, run: (anchor) => showTools('info', t("card.information"), anchor, infoSettings) });
        }
        if (kind === 'column' && typeof node.folio?.description === 'string')
          toolsForCard.push({ label: t("card.containerBodyToCard"), icon: 'align-left', run: () => ctx.columnBodyToCard?.(true) });
      }
    }
    // The shared look of every card, in one order on every toolbar (the board puts these in the
    // middle section, after the card's own tools).
    const tone = cardTone(node);
    const colors = palette(node);
    const ink = safeColor(node.folio?.fontColor);
    const indicators: (colors:Partial<import("../ui/palette.ts").PaletteRecipe>)=>Record<string,string> = colors => ({
      font: (ink && ink !== 'auto' ? ink : ink === 'auto' || kind === 'text' ? colors.ink : colors.body) || 'var(--text-normal)',
      color: colors.fill || (kind === 'sticky' ? 'var(--folio-sticky-fill)' : 'var(--background-primary)'),
      border: safeColor(node.folio?.borderColor) || (tone && colors.accent) || 'var(--folio-frame-line)',
    });
    const appearance = (type: "color"|"font"|"border", label: string, icon: string) => ({
      paint: indicators(colors)[type], nightPaint: tone && indicators(tone.night)[type],
      line: type === 'border' ? node.folio?.border || defaultBorder(kind, node) : undefined,
      label, icon, popup: true, part: 'style', run: (anchor: HTMLButtonElement) => showTools(type, label, anchor, (drawer) =>
        appearanceSettings(drawer, node, kind, type, patchFolio, changeLook, () => styleRibbon(drawer, type))),
    });
    if (TEXT_STYLE_KINDS.has(kind)) toolsForCard.push(appearance('font', t("card.fontAndTextColor"), 'fc-style-font'));
    if (kind !== 'mindmap') toolsForCard.push(appearance('color', t("card.cardColor"), 'paintbrush'));
    toolsForCard.push(appearance('border', t("card.border"), 'fc-style-edge'));
    return toolsForCard;
  }

  /** Pen, width and colour of the picked stroke, or of the whole drawing. */
  function strokeSettings(drawer: HTMLElement) {
    element(drawer, 'p', 'folio-topic-selection', pickedStroke === null ? t("card.allStrokes") : t("card.pickedStroke"));
    const look = strokeLook(node, pickedStroke === null ? null : new Set([pickedStroke]));
    const apply = (change: Parameters<typeof restyleStrokes>[2]) => {
      const fields = restyleStrokes(node, pickedStroke === null ? null : new Set([pickedStroke]), change);
      return !fields || patch(fields);
    };
    optionStrip(drawer, {
      title: t("card.pen"), field: 'strokePen', value: look?.highlight ?? undefined, tiles: true,
      options: [[false, t("board.fountainPen"), 'pen'] as const, [true, t("board.highlighter"), 'highlighter'] as const]
        .map(([value, label, icon]) => ({ value, label, text: label, art: (el: HTMLElement) => ctx.icon?.(el, icon) })),
      onChange: (highlight) => apply({ highlight: Boolean(highlight) }),
    });
    optionStrip(drawer, {
      title: t("board.penWidth"), field: 'strokeWidth', value: look?.width ?? undefined,
      options: [2, 4, 8, 16].map((size) => ({ value: size, label: t("board.penSize", { size }), art: art.dot(size) })),
      onChange: (width) => apply({ width: Number(width) }),
    });
    surfaceColors(drawer, t("board.inkColor"), look ? look.color ?? 'mixed' : '', (color) => apply({ color: color || '' }), { empty: t("board.themeInk") });
  }

  function paintStrokes() {
    for (const path of card?.querySelectorAll<SVGElement>('.folio-card-body > svg > [data-stroke]') ?? [])
      path.classList.toggle('is-picked', pickedStroke !== null && path.dataset.stroke === String(pickedStroke));
  }

  /** Picks the stroke under the pointer for the stroke panel, or none. */
  function pickStroke(event: MouseEvent) {
    const rect = card.querySelector('.folio-card-body > svg')?.getBoundingClientRect();
    if (!rect?.width || !rect.height) return;
    const zoom = ctx.zoom?.() || 1;
    const at = { x: node.x + (event.clientX - rect.left) / rect.width * node.width, y: node.y + (event.clientY - rect.top) / rect.height * node.height };
    const next = strokesAt(node, at, 6 / zoom).at(-1) ?? null;
    if (next === pickedStroke) return;
    pickedStroke = next;
    closeTools();
    paintStrokes();
    ctx.onToolsChange?.();
  }

  /**
   * While a press on this card goes to the group or container around it, its boxes, links and
   * buttons do not answer, so they show no hand. Worked out only for the card under the pointer.
   */
  function paintPress() {
    if (hovered && !ctx.selected && ctx.pressGoesOuter?.()) host.dataset.press = 'outer';
    else delete host.dataset.press;
  }
  function onPointerOver() {
    if (hovered) return;
    hovered = true;
    paintPress();
  }
  function onPointerLeave() {
    hovered = false;
    paintPress();
  }

  function paintSelection() {
    if (!card) return;
    card.dataset.selected = String(Boolean(ctx.selected));
    const kind = cardKind(node);
    if ((kind === 'group' || kind === 'column') && editTarget?.firstChild && !node.label && !editor) {
      editTarget.firstChild.textContent = ctx.selected ? LABELS()[kind] : '';
    }
    if (kind === 'mindmap') paintTopics();
    if (kind === 'drawing') paintStrokes();
  }

  /**
   * A grip beside the paragraph under the pointer of a selected text card. Dragging it moves the
   * paragraph within the card, out onto the canvas as a new card, or into a note.
   */
  function mountParagraphGrip(body: HTMLElement) {
    const doc = host.ownerDocument;
    const grip = control(element(card, 'button', 'folio-para-grip'));
    grip.type = 'button';
    grip.hidden = true;
    grip.setAttribute('aria-label', t("card.dragParagraph"));
    grip.dataset.fcTip = t("card.dragHint");
    ctx.icon?.(grip, 'grip-vertical');
    let current = -1;
    let dragging = false;
    // Only when the rendered blocks line up one to one with the source blocks.
    const blockElements = () => {
      const rendered = body.querySelector(':scope > .folio-card-rendered');
      if (!rendered) return null;
      // The empty lines drawn for extra blank lines are not blocks of the source.
      const elements = [...rendered.children].filter((el) => !el.classList.contains('folio-blank-line'));
      const blocks = markdownBlocks(node.text);
      return blocks.length && elements.length === blocks.length ? elements : null;
    };
    const place = (el: Element) => {
      const zoom = ctx.zoom?.() || 1;
      const top = (el.getBoundingClientRect().top - card.getBoundingClientRect().top) / zoom;
      grip.style.top = `${Math.max(0, top)}px`;
      grip.hidden = false;
    };
    body.addEventListener('pointermove', (event) => {
      if (dragging) return;
      const elements = !ctx.selected || editor ? null : blockElements();
      if (!elements) {
        grip.hidden = true;
        return;
      }
      const index = elements.findIndex((el) => {
        const rect = el.getBoundingClientRect();
        return event.clientY >= rect.top - 6 && event.clientY <= rect.bottom + 6;
      });
      if (index < 0) return;
      current = index;
      place(elements[index]);
    });
    card.addEventListener('pointerleave', (event) => {
      if (!dragging && event.relatedTarget !== grip) grip.hidden = true;
    });
    grip.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || editor) return;
      event.preventDefault();
      event.stopPropagation();
      const elements = blockElements();
      const taken = elements && current >= 0 ? takeBlock(node.text, current) : null;
      if (!elements || !taken) return;
      const from = current;
      const startX = event.clientX;
      const startY = event.clientY;
      let ghost: HTMLElement | null = null;
      let line: HTMLElement | null = null;
      let to = -1;
      dragging = true;
      elements[from].classList.add('folio-para-source');
      const inside = (e: PointerEvent) => {
        const rect = card.getBoundingClientRect();
        return e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom;
      };
      const move = (e: PointerEvent) => {
        if (!ghost) {
          if (Math.hypot(e.clientX - startX, e.clientY - startY) < 4) return;
          ghost = element(doc.body, 'div', 'folio-para-ghost');
          element(ghost, 'span', 'folio-para-ghost-text', taken.block.split('\n')[0].replace(/^\s*(?:#{1,6}\s+|[-*+]\s+(?:\[.\]\s+)?|>\s*)/, '').slice(0, 48) || t("card.paragraph"));
          element(ghost, 'span', 'folio-para-ghost-hint');
          line = element(doc.body, 'div', 'folio-para-drop-line');
        }
        ghost.style.transform = `translate(${e.clientX + 12}px, ${e.clientY + 8}px)`;
        const hint = ghost.querySelector('.folio-para-ghost-hint');
        if (!hint || !line) return;
        if (inside(e)) {
          ctx.paragraphHint?.(null);
          to = elements.length;
          for (let i = 0; i < elements.length; i++) {
            const rect = elements[i].getBoundingClientRect();
            if (e.clientY < rect.top + rect.height / 2) {
              to = i;
              break;
            }
          }
          const before = elements[to - 1]?.getBoundingClientRect();
          const after = elements[to]?.getBoundingClientRect();
          const box = body.getBoundingClientRect();
          const y = before && after ? (before.bottom + after.top) / 2 : before ? before.bottom + 3 : after.top - 3;
          Object.assign(line.style, { left: `${box.left + 6}px`, top: `${y - 1}px`, width: `${Math.max(8, box.width - 12)}px` });
          line.hidden = to === from || to === from + 1;
          hint.textContent = t("card.reorder");
        } else {
          to = -1;
          line.hidden = true;
          hint.textContent = ctx.paragraphHint?.(e) === 'merge' ? t("card.mergeIntoNote") : t("card.newCard");
        }
      };
      trackCardDrag(doc, interactionSignal(), move, (e) => {
        if (!ghost) return;
        if (to >= 0) {
          const text = moveBlock(node.text, from, to);
          if (text !== node.text) patch({ text });
        } else ctx.dropParagraph?.(e, taken.block, taken.rest);
      }, () => {
        ghost?.remove();
        line?.remove();
        ctx.paragraphHint?.(null);
        dragging = false;
        elements[from].classList.remove('folio-para-source');
        grip.hidden = true;
      }, true);
    });
  }

  /** The toolkit the kanban and calendar views draw with. */
  function widgetUI(): CalendarUi {
    return {
      state: widgetState,
      interactionSignal,
      el: element,
      control,
      armOnPress,
      icon: (el, name) => ctx.icon?.(el, name),
      markdown: (el, text) => markdown(el, text, ctx, undefined, true),
      selected: () => Boolean(ctx.selected),
      select: () => { if (!ctx.selected) ctx.select?.(); },
      setText: (text) => patch({ text }),
      change: (fn) => patch(calendarPatch(node, fn)),
      view: (fn) => {
        const fields = calendarPatch(node, fn);
        node = { ...node, ...fields };
        inputContext.patch(fields, { history: false, amend: calendarViewUpdate(node.id, fields.folio) });
        redraw();
        ctx.onToolsChange?.();
      },
      redraw,
      panel: (type, label, anchor, render) => showTools(type, label, anchor, render),
      closePanel: () => closeTools(),
      nodes: () => ctx.nodes?.() || [],
      links: () => ctx.links?.() || [],
      patchNode: (id, fields) => ctx.patchNode?.(id, fields),
      reveal: (id) => ctx.reveal?.(id),
      presetColor,
      optionStrip,
      imageUrl: (path) => {
        const file = ctx.app?.vault?.getAbstractFileByPath?.(path);
        return isVaultFile(file) ? ctx.app?.vault.getResourcePath?.(file) || '' : '';
      },
    };
  }

  /** Dated to-dos the calendar shows from other cards, so it redraws when one of them (or a line
   *  binding a card to it) changes. */
  function datedTaskSignature() {
    return JSON.stringify(calendarTasks(node, ctx.nodes?.() || [], ctx.links?.() || [])
      .map(({ key, date, endDate, label, done, color, importance, task }) => [key, date, endDate, label, done, color, importance, task?.color]));
  }

  function formatTaskBadge(start: string, end?: string) {
    const year = todayISO().slice(0, 4);
    const short = (iso: string) => (iso.startsWith(year + '-') ? iso.slice(5) : iso);
    return end && end > start ? `${short(start)} ~ ${short(end)}` : short(start);
  }

  function replaceTaskDateToken(item: HTMLElement, format: "folio" | "tasks" | undefined, replacement: HTMLElement): boolean {
    const pattern = taskDatePattern(format);
    const walk = (parent: Node): boolean => {
      for (const child of [...parent.childNodes]) {
        if (child.nodeType === 3) {
          const text = child.textContent || '';
          const match = pattern.exec(text);
          if (!match) continue;
          const before = text.slice(0, match.index);
          const after = text.slice(match.index + match[0].length);
          const parts: Array<string | Node> = [];
          if (before) parts.push(before);
          parts.push(replacement);
          if (after) parts.push(after);
          child.replaceWith(...parts);
          return true;
        }
        if (child.nodeType === 1) {
          const tag = (child as HTMLElement).tagName;
          if (tag === 'UL' || tag === 'OL' || tag === 'CODE' || tag === 'PRE' || tag === 'BUTTON') continue;
          if (walk(child)) return true;
        }
      }
      return false;
    };
    return walk(item);
  }

  function openTaskDatePicker(anchor: HTMLElement, line: number, start?: string, end?: string) {
    if (!ctx.selected) ctx.select?.();
    const today = todayISO();
    showTools(`task-date-${line}`, t("widget.setDate"), anchor, (drawer) => {
      const quick = element(drawer, 'div', 'folio-task-quick');
      const presets: Array<[HTMLButtonElement, string]> = [];
      for (const [label, target] of [
        [t("widget.today"), today],
        [t("widget.tomorrow"), addDays(today, 1)],
        [t("widget.nextWeek"), addDays(today, 7)],
      ] as const) {
        const btn = element(quick, 'button', 'folio-cal-action', label);
        btn.type = 'button';
        btn.dataset.presetDate = target;
        presets.push([btn, target]);
      }
      const startRow = element(drawer, 'label', 'folio-cal-field');
      element(startRow, 'span', null, t("widget.startDate"));
      const startInput = control(element(startRow, 'input'));
      startInput.type = 'date';
      startInput.value = start || today;
      const endRow = element(drawer, 'label', 'folio-cal-field');
      element(endRow, 'span', null, t("widget.endDate"));
      const endInput = control(element(endRow, 'input'));
      endInput.type = 'date';
      endInput.value = end && end !== start ? end : '';
      const syncPresets = () => {
        for (const [btn, target] of presets) {
          btn.setAttribute('aria-pressed', String(!endInput.value && startInput.value === target));
        }
      };
      for (const [btn, target] of presets) {
        btn.addEventListener('click', (event) => {
          event.stopPropagation();
          startInput.value = target;
          endInput.value = '';
          syncPresets();
        });
      }
      startInput.addEventListener('input', syncPresets);
      endInput.addEventListener('input', syncPresets);
      syncPresets();
      const commit = () => {
        if (!isISO(startInput.value)) return;
        const endVal = isISO(endInput.value) ? endInput.value : null;
        closeTools();
        patch({ text: setTaskDate(node.text, line, startInput.value, endVal) });
      };
      const actions = element(drawer, 'div', 'folio-cal-actions');
      if (start) {
        const clear = element(actions, 'button', 'folio-cal-action is-danger', t("widget.clearDate"));
        clear.type = 'button';
        clear.addEventListener('click', (event) => {
          event.stopPropagation();
          closeTools();
          patch({ text: setTaskDate(node.text, line, null) });
        });
      }
      element(actions, 'div', 'folio-cal-spacer');
      const save = element(actions, 'button', 'folio-cal-action mod-cta', t("widget.save"));
      save.type = 'button';
      save.addEventListener('click', (event) => {
        event.stopPropagation();
        commit();
      });
      return startInput;
    });
  }

  function decorateTaskDates(rendered: HTMLElement) {
    if (node.type !== 'text' || !EDITABLE.has(cardKind(node))) return;
    const boxes = [...rendered.querySelectorAll('input.task-list-item-checkbox')];
    if (!boxes.length) return;
    const tasks = tasksOf(node);
    boxes.forEach((box, index) => {
      const task = tasks[index];
      if (!task) return;
      const item = box.closest('li') || box.parentElement;
      if (!item) return;
      item.classList.add('folio-task-item');
      const btn = element(item, 'button', task.start ? 'folio-task-date-btn has-date' : 'folio-task-date-btn');
      btn.type = 'button';
      btn.dataset.taskLine = String(task.line);
      btn.setAttribute('aria-label', t("widget.setDate"));
      ctx.icon?.(btn, 'calendar');
      if (task.start) {
        element(btn, 'span', null, formatTaskBadge(task.start, task.end));
      }
      const replaced = task.start ? replaceTaskDateToken(item, task.format, btn) : false;
      if (!replaced) {
        const sublist = [...item.children].find((child) => child.tagName === 'UL' || child.tagName === 'OL');
        if (sublist) item.insertBefore(btn, sublist);
      }
      btn.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        openTaskDatePicker(btn, task.line, task.start, task.end);
      });
    });
  }

  function redraw() {
    if (disposed || editor || widgetState.editing) return;
    interactions?.abort();
    interactions = undefined;
    const kind = cardKind(node);
    const safeKind = SUPPORTED.has(kind) ? kind : 'unsupported';
    endConverge?.();
    table?.dispose();
    table = null;
    gif?.destroy();
    gif = null;
    media = {};
    host.classList.remove("has-active-topic");
    host.replaceChildren();
    card = element(host, 'div', `folio-card folio-card-${safeKind}`);
    mountScrollThumb(card);
    card.dataset.kind = safeKind;
    if (kind === 'text' || kind === 'note') {
      const { inset } = node.folio ?? {};
      if (inset === 'text' || inset === 'note') card.dataset.inset = inset;
    }
    // A card inside a container answers its first press through the container, whatever it holds
    // (a table's cells, a map's topics, a link): the press picks and drags the container.
    inertUntilSelected(card, () => Boolean(ctx.pressGoesOuter?.()));
    applyAppearance(card, node, kind);
    cardBorder(card, node, kind);
    const body = element(card, 'div', 'folio-card-body');
    if (CONVERTIBLE_TEXT.has(kind) && node.folio?.textAlign && TEXT_ALIGNMENT().some(([align]) => align === node.folio?.textAlign)) {
      body.style.textAlign = node.folio.textAlign;
    }
    editTarget = null;
    columnBody = null;
    bodyWatch?.disconnect();
    bodyWatch = null;
    topicRects = new Map();
    if (kind === 'mindmap') {
      const mm = readMindmap(node.folio);
      if (mm) {
        const lines = joins();
        drawnJoins = JSON.stringify(lines);
        topicRects = drawMindmap(body, node, mm, {
          boardOwnsPointer: () => Boolean(ctx.boardOwnsPointer?.()),
          selected: () => Boolean(ctx.selected),
          select: (id, focus) => {
            if (!ctx.selected) ctx.select?.();
            selectTopic(id);
            if (focus) focusTopic(id);
          },
          canPick: () => Boolean(ctx.selected && !ctx.boardOwnsPointer?.() && (selectedTopic || (ctx.selectionSize?.() ?? 1) === 1)),
          alone: () => Boolean(ctx.selected && (ctx.selectionSize?.() ?? 1) === 1),
          pick: pickTopic,
          edit: (topic) => editTopic(topic.id),
          editBoundary,
          drag: dragTopic,
          change: (id, action) => changeTopic(id, action, undefined, { focus: true }),
        }, lines);
        if (selectedTopic && !topicRects.has(selectedTopic)) selectedTopic = mm.root.id;
        for (const id of pickedTopics) if (!topicRects.has(id)) pickedTopics.delete(id);
      } else {
        element(body, 'div', 'folio-card-muted', t("card.couldnTReadThisMindMap"));
        if (node.text) element(body, 'div', 'folio-card-fallback', node.text);
      }
    } else if (kind === 'table') {
      table = ctx.renderTable(body, node, ctx);
    } else if (kind === 'drawing') {
      renderDrawing(body, node);
      if (pickedStroke !== null && !body.querySelector(`[data-stroke="${pickedStroke}"]`)) pickedStroke = null;
      paintStrokes();
    } else if (kind === 'group' || kind === 'column') {
      editTarget = renderGroup(card, body, node, ctx, kind);
      if (kind === 'column') {
        const source = string(node.folio?.description);
        columnBody = element(body, 'div', 'folio-column-description');
        columnBody.style.setProperty('--folio-column-body', columnBodyHeight(node) + 'px');
        columnBody.classList.toggle('has-description', Boolean(source.trim()));
        if (source.trim()) {
          markdown(element(columnBody, 'div', 'folio-column-text'), source, ctx);
          watchColumnBody();
        }
        // Containers hold only cards now: an old body, double-clicked, becomes the first one.
        columnBody.addEventListener('dblclick', (event) => {
          if ((event.target as HTMLElement).closest('a,button,input,textarea,select')) return;
          event.stopPropagation();
          ctx.columnBodyToCard?.(true);
        });
      }
    } else if (kind === 'file') {
      media = renderFile(body, node, ctx) || {};
      editTarget = body;
      media.desc?.addEventListener('dblclick', (event) => {
        if ((event.target as HTMLElement).closest('a, button, input')) return;
        event.stopPropagation();
        editDescription();
      });
      if (media.gif && media.image) gif = new GifPlayer(media.image, card, { read: media.read, icon: ctx.icon, control });
      if (media.zoom) {
        // Keep the magnifier on the picture's own corner (a link or caption may sit around it).
        const zoom = media.zoom;
        const place = () => {
          const picture = media.image;
          if (!picture?.isConnected) return;
          zoom.style.right = `${Math.max(0, body.clientWidth - picture.offsetLeft - picture.offsetWidth)}px`;
          zoom.style.bottom = `${Math.max(0, body.clientHeight - picture.offsetTop - picture.offsetHeight)}px`;
        };
        card.addEventListener('pointerenter', place);
        place();
      }
    } else if (kind === 'link' || kind === 'bookmark') {
      renderLink(body, node, ctx);
      editTarget = body;
    } else if (kind === 'swatch') {
      renderSwatch(body);
      editTarget = body;
    } else if (kind === 'kanban') {
      renderKanban(body, node, widgetUI());
      inertUntilSelected(body);
    } else if (kind === 'calendar') {
      taskSignature = datedTaskSignature();
      renderCalendar(body, node, widgetUI());
      inertUntilSelected(body);
    } else if (EDITABLE.has(kind)) {
      editTarget = renderText(body, node, ctx, kind, decorateTaskDates);
      if (editTarget && node.type === 'text' && CONVERTIBLE_TEXT.has(kind)) mountParagraphGrip(body);
    } else {
      element(body, 'div', 'folio-card-muted', t("card.unsupported", { kind: string(kind) || t("card.unknown") }));
      const fallback = string(node.text) || string(node.label) || string(node.file) || string(node.url);
      if (fallback) element(body, 'div', 'folio-card-fallback', fallback);
    }
    paintSelection();
    if (editTarget) editTarget.addEventListener('dblclick', (event) => {
      if (!(event.target as HTMLElement).closest('a, button, input, select, textarea')) {
        event.stopPropagation();
        edit();
      }
    });
  }

  function startEditor(target: HTMLElement, source: string, label: string, save: SaveEdit, options: EditOptions = {}) {
    if (editor || !target || disposed) return false;
    closeTools();
    // Measured while the text is still rendered: a card with blank kept under its text keeps it.
    const growing = node.type === 'text' && CONVERTIBLE_TEXT.has(cardKind(node)) && !options.singleLine;
    const fitted = growing && Boolean(ctx.textFits?.());
    target.replaceChildren();
    const pane = options.reference ? element(target, 'div', 'folio-author-pane') : target;
    // Markdown bodies edit in Obsidian's live preview; single-line fields and plain hosts use inputs.
    const live = options.toolbar && !options.singleLine && !options.reference && ctx.app
      ? createLiveEditor(ctx.app, pane, { value: source, file: ctx.file }) : null;
    if (live) control(live.dom);
    const input: EditorInput = (live || control(element(pane, options.singleLine ? 'input' : 'textarea', 'folio-card-editor')) as EditorInput);
    if (options.singleLine) (input as HTMLInputElement).type = 'text';
    if (options.reference) (input as HTMLInputElement | HTMLTextAreaElement).placeholder = options.reference === 'file' ? t("card.examplePath") : 'https://example.com';
    if (!live) input.value = source;
    input.setAttribute('aria-label', label);
    const active: ActiveEditor = { input, source, save, options, live, target, fitted };
    editor = active;
    card.dataset.editing = 'true';
    // Styles that depend on an open editor follow these classes.
    target.classList.add('folio-editing-host');
    host.closest('.fc-frame')?.classList.add('is-card-editing');
    // A text card grows while its text outgrows it (the board keeps it out of the undo history).
    if (growing) {
      const grow = () => {
        const body = card?.querySelector('.folio-card-body');
        if (!body || editor !== active || !body.isConnected) return;
        const extra = Math.ceil(body.scrollHeight - body.clientHeight);
        if (extra > 1) {
          active.grew = true;
          active.mark ??= ctx.historyMark?.();
          ctx.grow?.(node.height + extra);
        }
      };
      input.addEventListener('input', () => window.setTimeout(grow, 0));
    }
    // At once: a frame later the text would first show wrapped and scrolled in the topic's old size.
    if (options.onInput) input.addEventListener('input', () => { if (editor === active) options.onInput?.(); });
    const view = host.closest('.fc-view');
    const portal = view || host.ownerDocument.body;
    const lifecycle = new (host.ownerDocument.defaultView as ViewWindow).AbortController();
    let inkMenu: {panel:HTMLElement,anchor:HTMLElement,from:number,to:number}|null;
    const closeInk = () => {
      if (!inkMenu) return;
      inkMenu.anchor.setAttribute('aria-expanded', 'false');
      inkMenu.panel.remove();
      inkMenu = null;
      delete pane.dataset.previewInk;
      pane.style.removeProperty('--folio-selection-color');
      pane.style.removeProperty('--folio-selection-bg');
    };
    const openInk = (anchor: HTMLElement, role: "inline"|"highlight") => {
      const toggle = inkMenu?.anchor === anchor;
      closeInk();
      if (toggle) return;
      const from = input.selectionStart, to = input.selectionEnd;
      const range = inlineRange(input.value, from, to);
      const panel = control(element(portal, 'div', 'folio-card-popover'));
      panel.dataset.tool = 'inline-color';
      panel.setAttribute('role', 'dialog');
      panel.setAttribute('aria-label', anchor.getAttribute('aria-label') || (role === 'inline' ? t("card.selectionTextColor") : t("card.selectionHighlight")));
      anchor.setAttribute('aria-expanded', 'true');
      inkMenu = { panel, anchor, from, to };
      panel.addEventListener('pointerdown', event => event.preventDefault());
      panel.addEventListener('keydown', event => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          event.preventDefault();
          input.focus({ preventScroll: true });
          closeInk();
        }
      });
      const body = element(panel, 'div', 'folio-popover-body');
      if (!range) element(body, 'span', null, t("card.selectionHelp"));
      else {
        const bg = surfaceHex(card);
        const foreground = range.inline || surfaceHex(card, 'color');
        const highlight = role === 'highlight';
        colorRibbon(body, role, {
          background: !highlight && range.highlight || bg, foreground,
          current: range[role], label: highlight ? t("card.selectionHighlight") : t("card.selectionTextColor"),
          reset: highlight ? t("card.clearHighlight") : t("card.useBodyTextColor"),
          preview(value) {
            if (!value) { delete pane.dataset.previewInk; return; }
            pane.dataset.previewInk = 'true';
            pane.style.setProperty('--folio-selection-color', highlight ? foreground ?? null : value);
            pane.style.setProperty('--folio-selection-bg', highlight ? value : range.highlight || bg || 'transparent');
          },
          choose(value) {
            if (editor !== active || input.selectionStart !== from || input.selectionEnd !== to) return false;
            const next = inlineEdit(range, role, value ?? '');
            closeInk();
            input.focus({ preventScroll: true });
            if (next.insert !== input.value.slice(next.from, next.to)) {
              active.formatted = true;
              input.setRangeText(next.insert, next.from, next.to, 'select');
              input.setSelectionRange(next.start, next.end);
              reposition();
            }
            return true;
          },
        });
      }
      showFloating(panel);
      positionPopup(panel, anchor, { within: view, side: 'above' });
    };
    let slash: HTMLElement | null;
    let commandStart: number;
    let commandIndex = 0;
    let commands: string[][] = [];
    const toolbar = options.toolbar ? control(element(portal, 'div', 'folio-author-tools')) : null;
    if (toolbar) showFloating(toolbar);
    const hideSlash = () => {
      slash?.remove();
      slash = null;
    };
    const reposition = () => {
      const zoom = ctx.zoom?.() || 1;
      if (toolbar) {
        if (inkMenu && (input.selectionStart !== inkMenu.from || input.selectionEnd !== inkMenu.to || slash)) closeInk();
        toolbar.hidden = Boolean(slash) || input.selectionStart === input.selectionEnd;
        if (!toolbar.hidden)
          positionPopup(toolbar, textCaret(input, input.selectionStart, zoom), { within: view, side: 'above' });
      }
      if (slash) positionPopup(slash, textCaret(input, commandStart, zoom), { within: view, preferredRoom: 100 });
    };
    active.reposition = reposition;
    active.removeUI = () => {
      closeInk();
      lifecycle.abort();
      toolbar?.remove();
      hideSlash();
      live?.destroy();
    };
    const run = (action: string) => {
      closeInk();
      const { value, start, end } = markdownEdit(input.value, input.selectionStart, input.selectionEnd, action);
      active.formatted ||= value !== input.value;
      input.value = value;
      input.focus({ preventScroll: true });
      input.setSelectionRange(start, end);
    };
    const chooseSlash = (action: string) => {
      const end = input.selectionEnd;
      input.setRangeText('', commandStart, end, 'end');
      hideSlash();
      run(action);
    };
    const selectCommand = (index: number) => {
      if (!slash) return;
      commandIndex = index;
      Array.from(slash.querySelectorAll('button')).forEach((option, i) => {
        option.classList.toggle('is-active', i === index);
      });
    };
    const updateSlash = (event: Event & {isComposing?:boolean}) => {
      if (event.isComposing) return;
      const end = input.selectionEnd;
      const match = input.selectionStart === end && input.value.slice(0, end).match(/(?:^|\s)([/、])([^\s/、]{0,23})$/);
      if (!match) {
        hideSlash();
        return;
      }
      const query = match[2].toLowerCase();
      commandStart = end - query.length - 1;
      commands = SLASH_COMMANDS().filter(([action, title, , keys]) => `${action} ${title} ${keys}`.toLowerCase().includes(query));
      if (!slash) {
        slash = control(element(portal, 'div', 'folio-slash-menu'));
        slash.setAttribute('aria-label', t("card.createContent"));
        slash.setAttribute('role', 'group');
        showFloating(slash);
      }
      slash.replaceChildren();
      for (const [index, [action, title, icon]] of commands.entries()) {
        const entry = button(slash, '', () => chooseSlash(action), null, title);
        ctx.icon?.(entry, icon);
        element(entry, 'span', null, title);
        entry.tabIndex = -1;
        entry.addEventListener('pointerdown', (e) => e.preventDefault());
        entry.addEventListener('pointerenter', () => selectCommand(index));
      }
      if (!commands.length) element(slash, 'div', 'folio-slash-empty', t("card.noMatchingCommands"));
      selectCommand(0);
      reposition();
    };
    if (toolbar) {
      toolbar.setAttribute('role', 'toolbar');
      toolbar.setAttribute('aria-label', t("card.markdownFormatting"));
      for (const [action, fallback, title, key, icon] of AUTHORING()) {
        const command = button(toolbar, '', () => { hideSlash(); run(action); }, null, title);
        ctx.icon?.(command, icon);
        if (!command.querySelector('svg')) command.textContent = fallback;
        command.addEventListener('pointerdown', (event) => event.preventDefault());
        command.dataset.key = `⌘ ${key}`;
        command.setAttribute('aria-keyshortcuts', `Control+${key} Meta+${key}`);
      }
      for (const [role, label, icon] of ([['inline', t("card.selectionTextColor"), 'fc-style-font'], ['highlight', t("card.selectionHighlight"), 'highlighter']] as const)) {
        const anchor = button(toolbar, '', () => openInk(anchor, role), 'folio-ink-command', label);
        ctx.icon?.(anchor, icon);
        if (!anchor.querySelector('svg')) anchor.textContent = role === 'inline' ? 'A' : '▰';
        anchor.setAttribute('aria-haspopup', 'dialog');
        anchor.setAttribute('aria-expanded', 'false');
        anchor.addEventListener('pointerdown', event => event.preventDefault());
      }
      input.addEventListener('input', closeInk);
      input.addEventListener('scroll', closeInk);
      input.addEventListener('input', updateSlash);
      input.addEventListener('compositionend', updateSlash);
      input.addEventListener('click', () => { hideSlash(); reposition(); });
      input.addEventListener('select', reposition);
      input.addEventListener('pointerup', reposition);
      input.addEventListener('keyup', reposition);
      input.addEventListener('scroll', reposition);
    }
    if (options.reference) {
      const apply = button(pane, t("card.apply"), () => finishFromInput(true), 'folio-reference-save');
      apply.addEventListener('pointerdown', (event) => event.preventDefault());
      input.addEventListener('input', () => (input as HTMLInputElement | HTMLTextAreaElement).setCustomValidity(''));
    }

    function finishFromInput(doSave: boolean) {
      if (doSave && options.reference && input.value !== source && !referenceFields(options.reference, input.value)) {
        (input as HTMLInputElement | HTMLTextAreaElement).setCustomValidity(options.reference === 'file' ? t("card.enterAFilePathRelativeTo") : t("card.enterAnHttpOrHttpsUrl"));
        (input as HTMLInputElement | HTMLTextAreaElement).reportValidity();
        input.focus({ preventScroll: true });
        return;
      }
      finish(doSave);
      if (options.topicId) focusTopic(options.topicId);
      else focusBoard();
    }

    editorSubmissions.set(input, () => finishFromInput(true));
    if (live) editorSubmissions.set(live.contentDOM, () => finishFromInput(true));
    input.addEventListener('keydown', (event: KeyboardEvent) => {
      if (event.isComposing || (event as { keyCode?: number }).keyCode === 229) return;
      if (inkMenu && event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeInk();
        return;
      }
      if (slash && !event.metaKey && !event.ctrlKey && ['ArrowDown', 'ArrowUp', 'Enter', 'Tab', 'Escape'].includes(event.key)) {
        event.preventDefault();
        event.stopPropagation();
        if (event.key === 'Escape' || !commands.length) hideSlash();
        else if (event.key === 'Enter' || event.key === 'Tab') chooseSlash(commands[commandIndex][0]);
        else {
          selectCommand((commandIndex + commands.length + (event.key === 'ArrowDown' ? 1 : -1)) % commands.length);
          slash.querySelector('.is-active')?.scrollIntoView({ block: 'nearest' });
        }
        return;
      }
      if (slash && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) hideSlash();
      const topicCommand = options.topicId && mapKeyboardAction(event);
      if (options.topicId && (topicCommand === 'add' || topicCommand === 'sibling')) {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) {
          finish();
          changeTopic(options.topicId, topicCommand, t("card.newTopic"), { editNew: true });
        }
        return;
      }
      const shortcut = options.toolbar && authoringShortcut(event);
      if (shortcut) {
        event.preventDefault();
        event.stopPropagation();
        hideSlash();
        run(shortcut);
        return;
      }
      const confirm = event.key === 'Enter' && (options.singleLine || event.ctrlKey || event.metaKey);
      if (event.key === 'Escape' || confirm) {
        event.preventDefault();
        event.stopPropagation();
        // Escape ends the edit and keeps the text, as a press outside does (undo takes it back). A path or an
        // address half typed is dropped, and a new topic left blank keeps its placeholder.
        finishFromInput(confirm || !(options.reference || (options.fresh && isBlankText(input.value))));
        return;
      }
      // The live editor's keydown listener runs before its keymap, so typing passes on to it here
      // and is kept from the board once the editor has seen it (below).
      if (!live && (!(event.ctrlKey || event.metaKey) || ['a', 'c', 'v', 'x', 'z', 'y'].includes(event.key.toLowerCase()))) {
        event.stopPropagation();
      }
    });
    live?.dom.addEventListener('keydown', (event) => {
      if (!(event.ctrlKey || event.metaKey) || ['a', 'c', 'v', 'x', 'z', 'y'].includes(event.key.toLowerCase())) {
        event.stopPropagation();
      }
    });
    // Obsidian's own popups (link suggestions, menus) belong to the live editor too.
    const belongsToEditor = (target: EventTarget | null) => pane.contains((target as Node | null)) || (options.topicId && pane.parentElement === target) || toolbar?.contains((target as Node | null)) || inkMenu?.panel.contains((target as Node | null)) || slash?.contains((target as Node | null))
      || Boolean(live && (target as Element | null)?.closest?.('.suggestion-container, .menu, .modal-container'));
    const handleFocusOut = ({ relatedTarget }: FocusEvent) => {
      if (editor === active && !belongsToEditor(relatedTarget)) finish();
    };
    input.addEventListener('blur', handleFocusOut);
    host.ownerDocument.addEventListener('pointerdown', (event) => {
      if (editor === active && !belongsToEditor(event.target)) finish();
    }, { capture: true, signal: lifecycle.signal });
    for (const surface of ([pane, toolbar].filter(Boolean) as HTMLElement[])) {
      surface.addEventListener('focusout', handleFocusOut);
      surface.addEventListener('keydown', (event) => {
        if (event.target !== input && !live?.dom.contains((event.target as Node | null)) && event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          input.focus({ preventScroll: true });
        }
      });
    }
    input.focus({ preventScroll: true });
    // Focus handlers can synchronously close the editor or move to another view.
    if (editor !== active || disposed) return false;
    input.setSelectionRange(options.selectAll ? 0 : source.length, source.length);
    ctx.onEdit?.(true);
    reposition();
    return true;
  }

  /**
   * The size this card's content asks for, when the card knows it better than a measurement of
   * its box: a mind map's topics, a table's cells, a picture's proportions. `side` is the edge
   * double-clicked (an east or west edge keeps a picture's height and fits its width). Null: measure.
   */
  function fitFields(side: string) {
    const kind = cardKind(node);
    if (kind === 'mindmap') {
      const mm = readMindmap(node.folio);
      // Edges set by hand go back to following the topics.
      const { mapFrame: _set, ...folio } = node.folio ?? {};
      return mm ? mindmapPatch({ ...node, folio }, mm, mm, joins(), ctx.mapGrid?.()) : null;
    }
    if (table) {
      // As wide as its cells, up to the limit and not past the right of the view (a card already
      // wider keeps its width as the limit); past that its cells wrap.
      const view = ctx.viewport?.();
      const room = view ? Math.floor(view.x + view.width - node.x - VIEW_MARGIN) : Infinity;
      return table.fitFields(Math.min(MAX_FIT_WIDTH, Math.max(node.width, room))) ?? null;
    }
    const picture = (card?.querySelector('.folio-file-preview') as (HTMLImageElement | (HTMLMediaElement & {naturalWidth?:never,naturalHeight?:never})) | null | undefined);
    if (kind === 'file' && picture?.naturalWidth && picture.naturalHeight) {
      const shown = cropOf(node);
      const ratio = (picture.naturalHeight * shown.h) / (picture.naturalWidth * shown.w);
      const framed = node.folio?.showName !== false;
      const chromeW = framed ? FILE_CHROME.width : 0;
      const chromeH = (framed ? FILE_CHROME.height : 0) + (Number(node.folio?.captionHeight) || 0);
      if (/^[ew]$/.test(side)) {
        const width = Math.max(24, Math.round((node.height - chromeH) / ratio)) + chromeW;
        return { width, height: node.height };
      }
      return { width: node.width, height: Math.max(24, Math.round((node.width - chromeW) * ratio)) + chromeH };
    }
    return null;
  }

  /**
   * A board, calendar and the like answer only once their card is selected: before that a press
   * anywhere in them selects the card and can drag it, and the click that follows does nothing.
   * With Shift the press always picks the card itself, also from on top of a to-do box, a link or a
   * button. Cmd/Ctrl does so where a plain press would not reach them, but still opens a link in a
   * new tab.
   */
  function inertUntilSelected(body: HTMLElement, when = () => true) {
    body.addEventListener('pointerdown', (event) => {
      if (ctx.selected || event.button !== 0 || event.altKey) return;
      if ((event.metaKey || event.ctrlKey) && (event.target as Element).closest?.('a')) return;
      if (ctx.boardOwnsPointer?.() || (!event.shiftKey && !when())) return;
      // On a topic they pick the card, then the topic (see drawMindmap).
      const topic = (event.target as Element).closest?.('.folio-map-topic');
      if (topic && (event.shiftKey || event.metaKey || event.ctrlKey) && !(event.target as Element).closest('button')) return;
      // A picture's magnifier opens the viewer at once, picked or not, in a group or a container.
      if ((event.target as Element).closest?.('.folio-media-zoom')) return;
      event.stopPropagation();
      event.preventDefault();
      // The click that ends this press comes right after its pointerup; no later click is touched.
      const swallow = (click: MouseEvent) => { click.stopPropagation(); click.preventDefault(); };
      body.addEventListener('click', swallow, { capture: true, once: true });
      const win = (body.ownerDocument.defaultView as ViewWindow);
      win.addEventListener('pointerup', () => win.setTimeout(() => body.removeEventListener('click', swallow, { capture: true }), 0),
        { capture: true, once: true, signal: interactionSignal() });
      ctx.move?.(event);
    }, { capture: true });
  }

  // ---- Container body: a band under the title as tall as its text ----

  /** The band's height for its rendered text. */
  function measureColumnBody() {
    if (!columnBody?.isConnected) return 0;
    const text = (columnBody.querySelector('.folio-column-text') as HTMLElement);
    if (!text) return 0;
    const style = getComputedStyle(columnBody);
    return Math.ceil(text.offsetHeight + parseFloat(style.paddingTop) + parseFloat(style.paddingBottom));
  }
  /** Record the band's height (no undo step of its own); the container restacks its cards. */
  function fitColumnBody(height: number) {
    if (!height || Math.abs(height - columnBodyHeight(node)) <= 1) return;
    columnBody?.style.setProperty('--folio-column-body', height + 'px');
    patchFolio({ descriptionHeight: height }, { history: false, layout: true });
  }
  /**
   * The rendered body re-wraps when the container's width changes: fit the band then, and once after
   * the body's font was set. The container's own width decides, not the text's: that also changes when
   * the tab is hidden or the styles arrive late, and opening or showing a canvas writes nothing.
   */
  function watchColumnBody() {
    if (!columnBody) return;
    const win = (columnBody.ownerDocument.defaultView as ViewWindow);
    const text = (columnBody.querySelector('.folio-column-text') as HTMLElement);
    if (!win?.ResizeObserver || !text) return;
    bodyWatch = new win.ResizeObserver(() => {
      if (editor || disposed || !text.isConnected) return;
      if (node.width === bodyWidth && !bodyRefit) return;
      // Hidden, or its Markdown has not arrived: another report follows when it has a size.
      if (!text.offsetWidth || !text.offsetHeight) return;
      bodyWidth = node.width;
      bodyRefit = false;
      fitColumnBody(measureColumnBody());
    });
    bodyWatch.observe(text);
  }

  function edit() {
    if (editor) return true;
    const kind = cardKind(node);
    if (table) return table.edit();
    if (kind === 'swatch') {
      const anchor = ctx.toolAnchor?.("editColorSwatch") || card;
      return showTools('swatch', t("card.editColorSwatch"), anchor, swatchSettings);
    }
    if (kind === 'mindmap') {
      const mm = readMindmap(node.folio);
      if (!mm) return false;
      const target = (selectedTopic && topicRects.get(selectedTopic)) || topicRects.get(mm.root.id);
      return target ? editTopic(target.topic.id) : false;
    }
    if (REFERENCE_TYPES.has(kind)) {
      if (!editTarget) return false;
      const source = kind === 'file' ? `${string(node.file)}${string(node.subpath)}` : string(node.url);
      return startEditor(editTarget, source, kind === 'file' ? t("card.filePath") : t("card.url"), (value) => {
        const fields = referencePatch(node, kind, value);
        if (fields) patch(fields);
        if (fields && kind === 'link' && value !== source) ctx.linkChanged?.();
      }, { singleLine: true, reference: kind });
    }
    if (!EDITABLE.has(kind) || !editTarget) return false;
    const field = kind === 'group' || kind === 'column' ? 'label' : 'text';
    return startEditor(editTarget, string(node[field]), t("card.edit", { kind: LABELS()[kind] }),
      (text, formatted, base) => patch({
        [field]: text,
        ...(kind === 'text' && formatted && !node.folio?.markdown ? { folio: { ...node.folio, markdown: true } } : {}),
      }, base === undefined ? undefined : { base }), { singleLine: field === 'label', toolbar: CONVERTIBLE_TEXT.has(kind) });
  }

  function finish(save = true) {
    if (!editor) return false;
    const active = editor;
    editor = null;
    // Blank lines left at the end of a text card show nothing: they are dropped with the edit.
    const multiline = node.type === 'text' && CONVERTIBLE_TEXT.has(cardKind(node)) && !active.options.singleLine;
    const value = multiline ? active.input.value.replace(/(?:\r?\n[ \t]*)+$/, '') : active.input.value;
    const connected = active.input.isConnected;
    active.target.classList.remove('folio-editing-host');
    host.closest('.fc-frame')?.classList.remove('is-card-editing');
    active.removeUI?.();
    editorSubmissions.delete(active.input);
    if (active.live) editorSubmissions.delete(active.live.contentDOM);
    ctx.onEdit?.(false);
    // Text typed into live preview was seen rendered; keep rendering it after editing.
    const formatted = active.formatted || Boolean(active.live && hasMarkdownSyntax(value));
    const changed = save && active.source !== value;
    const { mark } = active;
    if (changed) active.save(value, formatted, mark && ctx.historyMark?.().depth === mark.depth ? mark.source : undefined);
    active.options.onFinish?.();
    if (connected) redraw();
    ctx.onToolsChange?.();
    const text = !disposed && node.type === 'text' && CONVERTIBLE_TEXT.has(cardKind(node)) && !active.options.singleLine;
    // A text card left empty is removed; undo brings it back.
    if (text && isBlankText(node.text))
      window.setTimeout(() => { if (!disposed) ctx.removeIfBlank?.(); }, 0);
    // Otherwise its height settles on the rendered text: a card that was as tall as its text (or
    // grew with it) follows it both ways, one with blank kept under its text only grows.
    else if (text && (changed || active.grew)) ctx.settleText?.(Boolean(active.fitted || active.grew), Boolean(active.grew));
    return true;
  }

  function onClick(event: MouseEvent) {
    // On a drawing already picked, a click picks one of its strokes.
    if (strokePress && ctx.selected && Math.hypot(event.clientX - strokePress.x, event.clientY - strokePress.y) < 4) pickStroke(event);
    strokePress = null;
    // A click on a picked map's open space leaves its topics: the card itself is picked again.
    if (cardKind(node) === 'mindmap' && ctx.selected && selectedTopic && !editor &&
        !(event.target as Element).closest?.('[data-topic-id], button, textarea, input, [contenteditable="true"]')) {
      selectedTopic = null;
      pickedTopics = new Set();
      closeTools();
      paintTopics();
      ctx.onToolsChange?.();
      return;
    }
    const box = (event.target as Element).closest?.('.folio-card-rendered input.task-list-item-checkbox');
    if (box && node.type === 'text' && EDITABLE.has(cardKind(node)) && !editor) {
      // The n-th rendered box is the n-th to-do line of the source.
      const boxes = [...(card?.querySelectorAll('.folio-card-rendered input.task-list-item-checkbox') || [])];
      const line = taskLines(node.text)[boxes.indexOf(box)];
      event.preventDefault();
      event.stopPropagation();
      if (line !== undefined) patch({ text: toggleTaskLine(node.text, line) });
      return;
    }
    const link = ((event.target as Element).closest('.folio-card-rendered a') as HTMLAnchorElement);
    if (!link) return;
    if (link.classList.contains('internal-link')) {
      const target = link.dataset.href || link.getAttribute('href') || '';
      event.preventDefault();
      event.stopPropagation();
      const sourcePath = (link.closest('[data-source-path]') as HTMLElement)?.dataset.sourcePath;
      if (target) navigateFile(ctx, target, '', event.metaKey || event.ctrlKey, sourcePath);
    }
  }

  function onPointerDown(event: PointerEvent) {
    strokePress = cardKind(node) === 'drawing' && ctx.selected && (ctx.selectionSize?.() ?? 1) === 1 && event.button === 0
      && !event.shiftKey && !event.metaKey && !event.ctrlKey ? { x: event.clientX, y: event.clientY } : null;
    if ((event.target as HTMLElement).closest('.folio-card-rendered a, .folio-card-rendered button, .folio-card-rendered input')) {
      event.stopPropagation();
    }
  }

  function topicInput(id: string) {
    if (editTopic(id, true) && editor?.options.topicId === id) return editor.input;
    return null;
  }

  function onKeyDown(event: KeyboardEvent) {
    const id = (event.target as HTMLElement).dataset?.topicId;
    if (!id || !ctx.selected || editor || event.defaultPrevented) return;
    const action = mapKeyboardAction(event);
    if (!action) {
      if (event.isComposing || event.metaKey || event.ctrlKey || event.altKey ||
          event.key === ' ' || Array.from(event.key).length !== 1) return;
      const input = topicInput(id);
      if (!input) return;
      input.setRangeText(event.key, input.selectionStart, input.selectionEnd, 'end');
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (action === 'board') focusBoard();
    else if (action === 'actions') {
      selectTopic(id);
      const anchor = ctx.toolAnchor?.("topicActions") || topicRects.get(id)?.el;
      if (anchor) openTopicTools(anchor);
    }
    else if (action === 'edit') editTopic(id);
    else if (action === 'earlier' || action === 'later') {
      const mm = readMindmap(node.folio);
      const other = mm && topicNeighbour(mm, id, action === 'later');
      if (other) changeTopic(id, action === 'later' ? 'after' : 'before', other, { focus: true });
    }
    else if (action.startsWith('Arrow')) {
      const target = nextVisibleTopic(topicRects, id, action);
      if (target) {
        selectTopic(target);
        focusTopic(target);
      }
    } else if (!event.repeat && action === 'delete') {
      const many = topicSelection();
      if (many.length > 1) deleteTopics(many);
      else changeTopic(id, action, undefined, { focus: true });
    }
    else if (!event.repeat) changeTopic(id, action, t("card.newTopic"), { editNew: true });
  }

  host.addEventListener('click', onClick);
  host.addEventListener('pointerdown', onPointerDown);
  host.addEventListener('keydown', onKeyDown);
  host.addEventListener('pointerover', onPointerOver);
  host.addEventListener('pointerleave', onPointerLeave);
  redraw();
  if (ctx.editing) edit();
  return {
    edit,
    fitFields,
    columnGrowth() {
      if (table) return table.measure(true).height;
      const body = card.querySelector('.folio-card-body');
      return body && body.scrollHeight > body.clientHeight ? body.scrollHeight + 2 : undefined;
    },
    editFocusedTopic(target: Element) {
      if (ctx.selected && !editor && selectedTopic && topicRects.get(selectedTopic)?.el === target) return editTopic(selectedTopic);
      return false;
    },
    finish: () => table ? table.finish() : finish(),
    syncSelection: () => table?.syncSelection(),
    handleCopy: (e: ClipboardEvent, cut: boolean) => copyTopics(e, cut) || Boolean(table?.handleCopy(e, cut)),
    handlePaste: (e: ClipboardEvent, bundle: boolean) => pasteTopics(e, bundle) || (!bundle && Boolean(table?.handlePaste(e))),
    getTools,
    previewInk(color: string|null) {
      previewPaint(color ? { ...node, folio: { ...node.folio, fontColor: color } } : node);
    },
    previewFill(color: string|null, variant?: string) {
      if (color) host.dataset.styling = 'true';
      else delete host.dataset.styling;
      previewPaint(color ? { ...node, ...cardColorPatch(node, color, variant) } : node);
    },
    closeTools,
    isEditing: () => Boolean(editor || widgetState.editing || table?.isEditing()),
    pickedStroke: () => pickedStroke,
    selectionState: () => ({ topics: topicSelection(), cells: table?.getSelection() }),
    restoreSelection(state: { topics: string[], cells?: ReturnType<NonNullable<typeof table>["getSelection"]> }) {
      if (state.cells) table?.setSelection(state.cells.anchor, state.cells.focus, state.cells.others);
      if (state.topics.length) {
        selectedTopic = state.topics[0];
        pickedTopics = new Set(state.topics.slice(1));
        paintTopics();
        ctx.onToolsChange?.();
      }
    },
    repositionEditor: () => { editor?.reposition?.(); table?.reposition?.(); },
    update(next: CanvasNode, selected: boolean = ctx.selected) {
      const changed = ['type', 'text', 'color', 'folio', 'file', 'url', 'label', 'background', 'backgroundStyle', 'subpath']
        .some((key) => node[key] !== next[key]);
      const selectionChanged = ctx.selected !== selected;
      node = next;
      ctx.selected = selected;
      if (!selected && selectionChanged) {
        selectedTopic = null;
        pickedTopics = new Set();
        pickedStroke = null;
      }
      // Undo or an eraser can change which strokes there are: the index would name another one.
      if (Array.isArray(node.folio?.strokes) && node.folio.strokes.length !== strokeCount) pickedStroke = null;
      strokeCount = Array.isArray(node.folio?.strokes) ? node.folio.strokes.length : 0;
      if (selectionChanged || (changed && !applying)) closeTools();
      if (changed) redraw();
      else if (cardKind(node) === 'calendar' && datedTaskSignature() !== taskSignature) redraw();
      else if (cardKind(node) === 'mindmap' && JSON.stringify(joins()) !== drawnJoins) redraw();
      else if (selectionChanged) paintSelection();
      // Picking or leaving the group around this card changes what a press on it does.
      if (hovered) paintPress();
      // A drag narrows the body on screen before the container takes the width: ask for a report again.
      const text = node.width !== bodyWidth && columnBody?.querySelector('.folio-column-text');
      if (text && bodyWatch) {
        bodyWatch.unobserve(text);
        bodyWatch.observe(text);
      }
    },
    topicRect(id: string) {
      const rect = shownTopic(id);
      if (!rect) return null;
      const { x, y, width, height } = rect;
      return { x, y, width, height };
    },
    topicLine: (id: string) => shownTopic(id)?.line ?? null,
    visibleTopics: () => topicRects.keys(),
    focusMarqueeTopic(id: string|string[]) {
      const ids = Array.isArray(id) ? id : [id];
      selectTopic(ids[0]);
      pickedTopics = new Set(ids.slice(1));
      paintTopics();
      focusTopic(ids[0]);
    },
    dispose() {
      disposed = true;
      interactions?.abort();
      bodyWatch?.disconnect();
      closeTools();
      endConverge?.();
      table?.dispose();
      gif?.destroy();
      gif = null;
      if (editor) {
        host.closest('.fc-frame')?.classList.remove('is-card-editing');
        editor.removeUI?.();
        editorSubmissions.delete(editor.input);
        if (editor.live) editorSubmissions.delete(editor.live.contentDOM);
      }
      editor = null;
      host.removeEventListener('click', onClick);
      host.removeEventListener('pointerdown', onPointerDown);
      host.removeEventListener('keydown', onKeyDown);
      host.removeEventListener('pointerover', onPointerOver);
      host.removeEventListener('pointerleave', onPointerLeave);
      delete host.dataset.press;
      host.replaceChildren();
    },
  };
}

export { renderCard };
