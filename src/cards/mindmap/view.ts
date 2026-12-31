import { t } from "../../i18n/index.ts";
import type { CanvasNode, MindmapData, MindmapTopic, Point, Rect } from "../../types/canvas.ts";
import { clearJoin } from "../../layout/branch.ts";
import { button, element } from "../../ui/buttons.ts";
import { GRAPHITE } from "../../ui/color-controls.ts";
import { FONTS, safeColor, svg } from "../appearance.ts";
import type { TopicJoin } from "./joins.ts";
import {
  MAP_THEME_ACCENTS, type TopicBox, type TopicLine, type TopicRects, bracePath, layoutMindmap, mapAnchor, mapFill,
  mapLook, mapTheme, plainObject, rootSide, setTopicMeasure, summaryTree, topicEdge, type TopicMeasure,
} from "./model.ts";

type MapBindings = {
  canPick?: () => boolean;
  selected?: () => boolean;
  boardOwnsPointer: () => boolean;
  /** Whether the map is the only card picked. */
  alone?: () => boolean;
  drag: (id: string, event: PointerEvent) => void;
  pick?: (id: string) => void;
  select: (id: string, keep?: boolean) => void;
  edit: (topic: MindmapTopic, el: HTMLElement) => void;
  change: (id: string, action: string) => void;
  editBoundary: (id: string, label: HTMLElement) => void;
};

/** `others` are boxes the branch goes around: those of a topic that stands apart from its siblings. */
function branchPath(box: TopicBox, direction: string, anchor: Point, mode?: string, others: Rect[] = []) {
  const from = (box.parent as TopicBox);
  if (direction === 'timeline' && box.depth === 1) {
    const sx = from.x + from.width + anchor.x;
    if (box.tip) return `M ${sx} ${anchor.y} H ${box.x + anchor.x}`;
    const tx = box.x + box.width / 2 + anchor.x;
    const ty = box.y + (box.y < 0 ? box.height : 0) + anchor.y;
    return `M ${sx} ${anchor.y} H ${tx} V ${ty}`;
  }
  const vertical = direction === 'down' || direction === 'up' || direction === 'timeline';
  const left = box.x < from.x;
  const up = vertical && box.y < from.y;
  let sx = from.x + (vertical ? from.width / 2 : left ? 0 : from.width);
  let sy = from.y + (vertical ? up ? 0 : from.height : from.height / 2);
  let tx = box.x + (vertical ? box.width / 2 : left ? box.width : 0);
  let ty = box.y + (vertical ? up ? box.height : 0 : box.height / 2);
  if (direction === 'list') {
    sx = from.x + 12;
    sy = from.y + from.height;
    tx = box.x;
  } else if (!vertical) {
    // Underlined topics are joined along their underline, not at mid-height.
    if (from.underline) sy = from.y + from.height;
    if (box.underline) ty = box.y + box.height;
  }
  sx += anchor.x;
  sy += anchor.y;
  tx += anchor.x;
  ty += anchor.y;
  if (direction === 'list' && mode !== 'straight') return `M ${sx} ${sy} V ${ty} H ${tx}`;
  return clearJoin({ x: sx, y: sy }, { x: tx, y: ty }, vertical, mode, others).d;
}

/** The boxes the branch to a topic has to go around, where it is not drawn beside its siblings. */
function besideBranch(box: TopicBox, geometry: ReturnType<typeof layoutMindmap>, anchor: Point): Rect[] {
  return geometry.joined.has(box.topic.id) ? geometry.rects.filter((other) => other !== box && other !== box.parent)
    .map(({ x, y, width, height }) => ({ x: x + anchor.x, y: y + anchor.y, width, height })) : [];
}

function branchAppearance(box: TopicBox, mm: MindmapData) {
  const inherited = box.depth > 1 ? box.parent?.branchColor : safeColor(mm.root.branchColor);
  const theme = mapTheme(mm);
  const tone = typeof mm.theme === 'string' && Object.hasOwn(MAP_THEME_ACCENTS, mm.theme) ? MAP_THEME_ACCENTS[mm.theme] : '';
  const themed = box.depth === 0 ? theme.rootColor || tone
    : theme.palette ? theme.palette[box.branch % theme.palette.length] : tone;
  const color = safeColor(box.topic.branchColor) || inherited || safeColor(mm.branchColor) || themed || '#6B8CF7';
  const line = box.parent?.lineStyle || mm.line || theme.line;
  const shape = box.topic.style?.shape;
  box.underline = (['rect', 'rounded-sm', 'rounded', 'pill', 'underline'].includes(shape ?? '') ? shape
    : mapLook(mm, box.summary ? 2 : box.depth).shape) === 'underline';
  box.branchColor = color;
  box.lineStyle = box.topic.line || line;
  return { color, line };
}

function topicAppearance(el: HTMLElement, box: TopicBox, mm: MindmapData) {
  const look = mapLook(mm, box.summary ? 2 : box.depth);
  const branch = box.branchColor || GRAPHITE;
  const style = plainObject(box.topic.style) ? box.topic.style : {};
  const { shape, width } = topicEdge(box.topic, look);
  el.dataset.level = box.depth === 0 && !box.summary ? 'root' : box.depth === 1 ? 'l1' : 'l2';
  el.dataset.shape = shape;
  // The theme's level look.
  const lineWidth: (width:number)=>string = (width) => shape === 'underline' ? `0 0 ${width}px` : `${width}px`;
  el.style.background = shape === 'underline' && look.shape !== 'underline' ? 'transparent' : mapFill(look.fill, branch);
  el.style.borderColor = shape === 'underline' || look.border ? (look.borderColor === 'branch' ? branch : look.borderColor) : 'transparent';
  const bare = shape !== 'underline' && !look.border;
  el.style.borderWidth = lineWidth(width);
  el.classList.toggle('folio-topic-on-fill', ['solid', 'strong'].includes(look.fill) && shape !== 'underline');
  el.style.fontWeight = look.bold ? '700' : '400';
  // The topic's own style on top.
  const fill = style.fill === 'none' ? 'transparent' : safeColor(style.fill);
  if (fill) {
    const percent = typeof style.fillOpacity === 'number' && Number.isFinite(style.fillOpacity) ? Math.round(Math.max(0, Math.min(style.fillOpacity, 1)) * 100) : 100;
    el.style.background = percent === 100 ? fill : `color-mix(in srgb, ${fill} ${percent}%, transparent)`;
  }
  const border = style.borderColor === 'branch' ? branch : safeColor(style.borderColor);
  if (border) {
    const percent = typeof style.borderOpacity === 'number' && Number.isFinite(style.borderOpacity) ? Math.round(Math.max(0, Math.min(style.borderOpacity, 1)) * 100) : 100;
    el.style.borderColor = percent === 100 ? border : `color-mix(in srgb, ${border} ${percent}%, transparent)`;
  } else if (style.border === true && bare) el.style.borderColor = branch;
  el.classList.toggle('folio-topic-borderless', style.border === false);
  // Without a border the line keeps its width (so the topic keeps its size) and the stylesheet hides it.
  if (style.border === false) el.style.removeProperty('border-color');
  if (style.borderDash && style.border !== false) el.style.borderStyle = style.borderDash === 'solid' ? 'solid' : style.borderDash === 'dotted' ? 'dotted' : 'dashed';
  const color = safeColor(style.textColor);
  if (color) el.style.color = color;
  if (style.bold === true || style.bold === false) el.style.fontWeight = style.bold ? '700' : '400';
  el.classList.toggle('folio-topic-italic', !!style.italic);
  el.style.textDecoration = [style.underline && 'underline', style.strike && 'line-through'].filter(Boolean).join(' ');
}

const MAP_THEME_NAMES = () => [t("widget.classic"), t("widget.vivid"), t("widget.blue"), t("widget.business"), t("widget.soft"), t("widget.indigo"), t("widget.outlineTheme"), t("widget.skyBlue"), t("widget.minimal"), t("widget.monochrome"), t("widget.navy"), t("widget.brackets")];

function mapExample(parent: HTMLElement, layout: MindmapData["layout"], theme: string) {
  const mm: MindmapData = {
    layout, theme, size: 'compact',
    // The text only gives the boxes their width; it is not drawn.
    root: { id: 'example-root', text: 'MMMMM', children: [
      { id: 'example-left', text: 'MMMMMMM', children: [{ id: 'example-child', text: 'MMMMMMM', children: [] }] },
      { id: 'example-right', text: 'MMMMMMM', children: [] },
    ] },
  };
  const { rects, bounds, direction } = layoutMindmap(mm);
  const sheet = svg(parent, 'svg', {
    'aria-hidden': 'true', viewBox: `${bounds.left - 12} ${bounds.top - 12} ${bounds.right - bounds.left + 24} ${bounds.bottom - bounds.top + 24}`,
  });
  const widths = mapTheme(mm).widths;
  for (const box of rects) {
    const { color, line } = branchAppearance(box, mm);
    if (box.parent) svg(sheet, 'path', {
      d: branchPath(box, direction, { x: 0, y: 0 }, line), fill: 'none', stroke: color,
      'stroke-width': (box.depth === 1 ? widths[0] : widths[1]) * 2.6,
    });
  }
  // Each level drawn as the theme draws it: filled, outlined, a pill, or only an underline.
  for (const box of rects) {
    const look = mapLook(mm, box.depth);
    const branch = box.branchColor || GRAPHITE;
    const rx = { rect: 0, 'rounded-sm': 3, pill: box.height / 2 }[(look.shape as "rect"|"rounded-sm"|"pill")] ?? 8;
    if (look.shape === 'underline') {
      svg(sheet, 'line', { x1: box.x, y1: box.y + box.height, x2: box.x + box.width, y2: box.y + box.height,
        stroke: branch, 'stroke-width': Math.max(3, look.borderWidth * 2.4), 'stroke-linecap': 'round' });
      continue;
    }
    const shape = svg(sheet, 'rect', { x: box.x, y: box.y, width: box.width, height: box.height, rx });
    shape.style.fill = mapFill(look.fill, branch);
    shape.style.stroke = look.border ? (look.borderColor === 'branch' ? branch : look.borderColor) : 'none';
    shape.style.strokeWidth = String(Math.max(2, look.borderWidth * 2.2));
  }
}

// Measured boxes, by text and font. Bounded: dropped whole when full.
const measured = new Map<string, { width: number; height: number }>();
let pageDocument: Document | null = null;

/** Measures topic text on the page the maps are drawn on, in a probe that lives for one layout. */
function openTopicProbe() {
  const doc = pageDocument;
  let probe: HTMLElement | null = null;
  let page = '';
  const measure: TopicMeasure = (text, font, maxWidth) => {
    if (!doc?.body || !doc.defaultView) return null;
    if (!page) {
      const base = doc.defaultView.getComputedStyle(doc.body);
      page = [base.fontFamily, base.letterSpacing, base.getPropertyValue('--font-interface'), base.getPropertyValue('--font-monospace')].join('|');
    }
    const key = [page, font.family || '', font.size, font.bold, font.italic, maxWidth, text].join('\n');
    const known = measured.get(key);
    if (known) return known;
    if (!probe) {
      probe = element(doc.body, 'div', 'folio-topic-probe');
      // Off the page, with the text rules of a drawn topic. Set here: a board can open before the plugin's
      // stylesheet is there, and a wrong size would be kept.
      Object.assign(probe.style, {
        position: 'fixed', top: '0', left: '-10000px', width: 'max-content', lineHeight: '1.35', whiteSpace: 'pre-wrap',
        overflowWrap: 'anywhere', visibility: 'hidden', pointerEvents: 'none', contain: 'layout style',
      });
    }
    probe.textContent = text;
    probe.style.maxWidth = `${maxWidth}px`;
    probe.style.fontSize = `${font.size}px`;
    probe.style.fontWeight = font.bold ? '700' : '400';
    probe.style.fontStyle = font.italic ? 'italic' : 'normal';
    probe.style.fontFamily = font.family && Object.hasOwn(FONTS, font.family) ? FONTS[font.family] : '';
    const { width, height } = probe.getBoundingClientRect();
    if (!width || !height) return null;
    if (measured.size > 4000) measured.clear();
    const box = { width, height };
    measured.set(key, box);
    return box;
  };
  return { measure, close: () => probe?.remove() };
}
setTopicMeasure(openTopicProbe);

function drawMindmap(body: HTMLElement, node: CanvasNode, mm: MindmapData, bindings: MapBindings, joins: TopicJoin[] = []) {
  body.classList.add('folio-mindmap');
  if (pageDocument !== body.ownerDocument) {
    pageDocument = body.ownerDocument;
    // A web font that arrives late changes every width.
    pageDocument.fonts?.addEventListener?.('loadingdone', () => measured.clear());
  }
  const geometry = layoutMindmap(mm, node.folio?.fontFamily, joins);
  const anchor = mapAnchor(node, geometry);
  const sheet = svg(body, 'svg', { class: 'folio-mindmap-branches', 'aria-hidden': 'true' });
  const topicRects: TopicRects = new Map();
  const widths = mapTheme(mm).widths;
  const { direction: grows } = geometry;
  const lineLook = (box: TopicBox): TopicLine => {
    const vertical = box.via ? box.via === 'down' : !box.tip && ['down', 'up', 'timeline'].includes(grows);
    // How far its own branch reaches past the topic: a line around it leaves beside that.
    const reach = (item: TopicBox): number => Math.max(item.x + item.width, ...item.children.filter((child) => !geometry.joined.has(child.topic.id)).map(reach));
    const past = box.children.length ? reach(box) - box.x - box.width : null;
    const back = grows === 'left' || grows === 'up' || (grows === 'both' && box.x + box.width / 2 < 0) || (grows === 'timeline' && vertical && box.y + box.height / 2 < 0);
    const mode = box.lineStyle || mm.line || mapTheme(mm).line;
    return { color: box.branchColor || GRAPHITE, width: widths[1], vertical, outward: back ? -1 : 1, underline: Boolean(box.underline), tip: box.tip, past,
      mode: grows === 'list' && mode !== 'straight' ? 'elbow' : mode };
  };
  const place = (box: TopicBox) => {
    const x = box.x + anchor.x;
    const y = box.y + anchor.y;
    const summary = Boolean(box.summary);
    const topic = element(body, 'div', 'folio-map-topic');
    topic.dataset.topicId = box.topic.id;
    topic.dataset.root = String(!box.parent && !summary);
    if (summary) topic.dataset.summary = 'true';
    topic.style.left = `${x}px`;
    topic.style.top = `${y}px`;
    topic.style.width = `${box.width}px`;
    topic.style.height = `${box.height}px`;
    topic.style.fontSize = `${box.fontSize}px`;
    topic.tabIndex = -1;
    topic.setAttribute('role', 'group');
    topic.setAttribute('aria-label', (summary ? t("widget.summaryPrefix") : '') + (box.topic.text || t("widget.emptyTopic")));
    topic.setAttribute('aria-keyshortcuts', 'Tab Enter Delete Backspace F2 F10 ArrowLeft ArrowRight ArrowUp ArrowDown Escape');
    topicAppearance(topic, box, mm);
    const contents = element(topic, 'div', 'folio-map-topic-text', box.topic.text);
    let press: [number,number,boolean,boolean,boolean] | null;
    // While its text is edited the whole topic belongs to the editor: presses place the caret.
    const editing = () => contents.classList.contains('folio-editing-host');
    topic.addEventListener('pointerdown', (event) => {
      if (editing() && !(event.target as HTMLElement).closest('button')) event.stopPropagation();
    });
    topic.addEventListener('mousedown', (event) => {
      if (event.target === topic && editing()) event.preventDefault();
    });
    // The whole topic answers, so one without text can be picked and edited too; its button is its own.
    const onButton = (event: Event) => Boolean((event.target as Element).closest('button'));
    topic.addEventListener('pointerdown', (event) => {
      if (editing() || onButton(event)) return;
      // Shift or ⌘ on a topic of the map being worked in picks more topics (not more cards).
      const wasSelected = bindings.selected ? bindings.selected() : true;
      const adding = (event.shiftKey || event.metaKey || event.ctrlKey) && event.button === 0 && Boolean(bindings.canPick?.());
      if (adding) event.stopPropagation();
      press = [event.clientX, event.clientY, adding || bindings.boardOwnsPointer() || event.shiftKey || event.metaKey || event.ctrlKey, adding, wasSelected];
      if (box.parent && !press[2] && !event.altKey && event.button === 0 &&
          !(event.target as HTMLElement).closest('textarea,input,[contenteditable]')) {
        bindings.drag(box.topic.id, event);
      }
    });
    topic.addEventListener('click', (event) => {
      if (editing() || onButton(event)) return;
      const still = !press || Math.hypot(event.clientX - press[0], event.clientY - press[1]) < 4;
      if (press?.[3]) bindings.pick?.(box.topic.id);
      // With a modifier the press picked the map itself, however deep: unless it joined other cards, on to the topic.
      else if (press && !press[4] && (event.shiftKey || event.metaKey || event.ctrlKey)) {
        if (still && !bindings.boardOwnsPointer() && bindings.alone?.()) bindings.select(box.topic.id, true);
      } else if ((!press || press[4]) && !press?.[2] && still) {
        bindings.select(box.topic.id, true);
      }
      press = null;
    });
    topic.addEventListener('dblclick', (event) => {
      if (onButton(event)) return;
      event.stopPropagation();
      if (!editing()) bindings.edit(box.topic, contents);
    });
    let toggle;
    if (box.topic.children?.length && (!box.summary || summaryTree(box.summary))) {
      toggle = button(topic, box.topic.collapsed ? '+' : '−', () => {
        bindings.change(box.topic.id, 'collapse');
      }, 'folio-map-toggle', box.topic.collapsed ? t("widget.expandBranch") : t("widget.collapseBranch"));
      toggle.setAttribute('aria-expanded', String(!box.topic.collapsed));
      const { direction } = geometry;
      const parent = box.parent;
      toggle.dataset.side = summary ? box.side
        : box.tip ? 'right'
        : box.via && parent ? (box.via === 'down' ? (box.y < parent.y ? 'up' : 'down') : (box.x < parent.x ? 'left' : 'right'))
        : direction === 'down' || direction === 'list' ? 'down'
        : direction === 'up' || direction === 'left' ? direction
        : direction === 'timeline' && parent ? (box.y < 0 ? 'up' : 'down')
        : direction === 'both' && (parent ? box.x < parent.x
          : box.topic.children.every((child, i) => rootSide(child, i) === 'left')) ? 'left' : 'right';
    }
    topicRects.set(box.topic.id, {
      x, y, width: box.width, height: box.height, topic: box.topic, contents, el: topic, toggle, summary: box.summary, line: lineLook(box),
    });
  };
  for (const box of geometry.rects) {
    // A summary's subtopics take its colour (the colour of the run it sums up).
    if (box.parent?.summary && !box.parent.branchColor) box.parent.branchColor = box.parent.first?.branchColor || GRAPHITE;
    const { color, line } = branchAppearance(box, mm);
    let path: SVGElement | undefined;
    if (box.parent) {
      path = svg(sheet, 'path', {
        d: branchPath(box, box.via || geometry.direction, anchor, line, besideBranch(box, geometry, anchor)), fill: 'none', stroke: color,
        'stroke-width': box.depth === 1 ? widths[0] : widths[1], 'stroke-linejoin': 'round', 'vector-effect': 'non-scaling-stroke',
      });
    }
    place(box);
    const placed = topicRects.get(box.topic.id);
    if (placed) placed.path = path;
  }
  // Boundaries sit behind the branches; their colour follows the run's branch unless set.
  const behind = sheet.firstChild;
  for (const frame of geometry.extras.boundaries) {
    const { entry } = frame;
    const color = safeColor(entry.color) || frame.first.branchColor || GRAPHITE;
    const fill = entry.fill === 'none' ? 'none' : safeColor(entry.fill) || color;
    const rect = svg(sheet, 'rect', {
      class: 'folio-map-boundary', x: frame.x + anchor.x, y: frame.y + frame.tab + anchor.y,
      width: frame.width, height: frame.height - frame.tab, rx: 10, stroke: color,
      'stroke-width': typeof entry.width === 'number' && entry.width > 0 && entry.width <= 6 ? entry.width : 1.5,
      fill, 'fill-opacity': fill === 'none' ? 1 : 0.07, 'vector-effect': 'non-scaling-stroke',
      ...(entry.dash === 'solid' ? {} : { 'stroke-dasharray': entry.dash === 'dotted' ? '1.5 3' : '6 4' }),
    });
    rect.dataset.boundaryId = entry.id;
    sheet.insertBefore(rect, behind);
    if (frame.tab) {
      const label = element(body, 'div', 'folio-map-boundary-label', entry.label?.trim());
      label.dataset.boundaryId = entry.id;
      label.style.left = `${frame.x + anchor.x + 10}px`;
      label.style.top = `${frame.y + anchor.y}px`;
      label.style.height = `${frame.tab}px`;
      label.style.setProperty('--folio-boundary-color', color);
      label.addEventListener('click', () => bindings.select(frame.first.topic.id, true));
      label.addEventListener('dblclick', (event) => {
        event.stopPropagation();
        bindings.editBoundary(entry.id, label);
      });
    }
  }
  for (const item of geometry.extras.summaries) {
    const color = item.first.branchColor || GRAPHITE;
    const brace = svg(sheet, 'path', {
      class: 'folio-map-summary-brace', d: bracePath(item.brace, anchor), fill: 'none', stroke: color,
      'stroke-width': 1.5, 'stroke-linecap': 'round', 'vector-effect': 'non-scaling-stroke',
    });
    brace.dataset.summaryTopic = item.box.topic.id;
    item.box.branchColor = color;
    place(item.box);
  }
  return topicRects;
}

/** The drawn map takes the places and sizes of `mm` without being rebuilt: a topic's text is being typed. */
function reflowMindmap(body: HTMLElement, node: CanvasNode, mm: MindmapData, topicRects: TopicRects, joins: TopicJoin[] = []) {
  const geometry = layoutMindmap(mm, node.folio?.fontFamily, joins);
  const anchor = mapAnchor(node, geometry);
  for (const box of [...geometry.rects, ...geometry.extras.summaries.map((item) => item.box)]) {
    const drawn = topicRects.get(box.topic.id);
    if (!drawn) continue;
    Object.assign(drawn.el.style, { left: `${box.x + anchor.x}px`, top: `${box.y + anchor.y}px`, width: `${box.width}px`, height: `${box.height}px` });
    if (box.summary) continue;
    const { line } = branchAppearance(box, mm);
    if (box.parent) drawn.path?.setAttribute('d', branchPath(box, box.via || geometry.direction, anchor, line, besideBranch(box, geometry, anchor)));
  }
  const part = (selector: string) => body.querySelector<HTMLElement>(selector);
  for (const { entry, x, y, width, height, tab } of geometry.extras.boundaries) {
    const id = CSS.escape(entry.id);
    for (const [name, value] of Object.entries({ x: x + anchor.x, y: y + tab + anchor.y, width, height: height - tab }))
      part(`rect[data-boundary-id="${id}"]`)?.setAttribute(name, String(value));
    const label = part(`.folio-map-boundary-label[data-boundary-id="${id}"]`);
    if (label) Object.assign(label.style, { left: `${x + anchor.x + 10}px`, top: `${y + anchor.y}px` });
  }
  for (const { box, brace } of geometry.extras.summaries)
    part(`[data-summary-topic="${CSS.escape(box.topic.id)}"]`)?.setAttribute('d', bracePath(brace, anchor));
}

export { MAP_THEME_NAMES, drawMindmap, reflowMindmap, mapExample };
