/** @typedef {{type:"text",text:string,width:number,height:number,folio:{kind:"mindmap",mm:MindmapData,ox:number,oy:number}}} MindmapFields */
/** @typedef {import("./types").ViewWindow} ViewWindow */
/** @typedef {(HTMLInputElement | HTMLTextAreaElement | LiveEditor) & {selectionStart:number, selectionEnd:number, addEventListener:HTMLElement["addEventListener"], caretRect?:LiveEditor["caretRect"]}} EditorInput */
/** @typedef {import("./types").CanvasNode} CanvasNode */
/** @typedef {import("./types").CanvasData} CanvasData */
/** @typedef {import("./types").FolioNodeData} FolioNodeData */
/** @typedef {import("./types").CardContext} CardContext */
/** @typedef {import("./types").CardUiState} CardUiState */
/** @typedef {import("./types").CalendarUi} CalendarUi */
/** @typedef {import("./types").PatchOptions} PatchOptions */
/** @typedef {import("./types").ToolCommand} ToolCommand */
/** @typedef {import("./types").Point} Point */
/** @typedef {import("./types").Rect} Rect */
/** @typedef {import("./types").MindmapData} MindmapData */
/** @typedef {import("./types").MindmapTopic} MindmapTopic */
/** @typedef {import("./types").MindmapTopicStyle} MindmapTopicStyle */
/** @typedef {import("./types").MindmapExtra} MindmapExtra */
/** @typedef {import("./types").MindmapSummary} MindmapSummary */
/** @typedef {{fill:string,border:boolean,borderColor:string,borderWidth:number,shape:string,size:number,bold:boolean}} MapLevel */
/** @typedef {"" | NonNullable<FolioNodeData["border"]>} BorderChoice */
/** @typedef {typeof families[number]["tones"][number]} Tone */
/** @typedef {(value:string, variant?:string)=>boolean|void} SetColor */
/** @typedef {(data:FolioNodeData, options?:PatchOptions)=>void} PatchVC */
/** @typedef {{empty?:string, customLabel?:string, defaultColor?:string}} ColorOptions */
/** @typedef {{background?:string,current?:string,label:string,reset:string,choose:(value?:string)=>boolean|void,preview:(value:string|null)=>void,foreground?:string}} RibbonOptions */
/** @typedef {{name?:string, color?:string}} SwatchChanges */
/** @typedef {{image?:HTMLImageElement, video?:HTMLVideoElement, desc?:HTMLElement, link?:HTMLElement, zoom?:HTMLElement, gif?:boolean, read?:()=>Promise<ArrayBuffer>}} CardMedia */
/** @typedef {{topic:MindmapTopic, parent:MindmapTopic|null, index:number, summary?:MindmapSummary}} TopicMatch */
/** @typedef {"summaries"|"boundaries"} ExtraField */
/** @typedef {Pick<MindmapData, ExtraField>} Extras */
/** @typedef {string | Partial<MindmapSummary>} ExtraEdit */
/** @typedef {string | MindmapTopicStyle} TopicValue */
/** @typedef {Rect & {topic:MindmapTopic,parent:TopicBox|null,children:TopicBox[],depth:number,branch:number,span:number,fontSize:number,side?:string,via?:string,summary?:MindmapSummary,first?:TopicBox,branchColor?:string,lineStyle?:string,underline?:boolean}} TopicBox */
/** @typedef {{vertical:boolean,base:number,tip:number,from:number,to:number}} Brace */
/** @typedef {{boundaries:(Rect & {entry:MindmapExtra,first:TopicBox,tab:number})[],summaries:{entry:MindmapSummary,first:TopicBox,side:string,brace:Brace,box:TopicBox}[]}} LayoutExtras */
/** @typedef {Map<string,Rect & {topic:MindmapTopic,contents:HTMLElement,el:HTMLElement,toggle?:HTMLElement,summary?:MindmapSummary}>} TopicRects */
/** @typedef {{canPick?:()=>boolean,boardOwnsPointer:()=>boolean,drag:(id:string,event:PointerEvent)=>void,pick?:(id:string)=>void,select:(id:string,keep?:boolean)=>void,edit:(topic:MindmapTopic,el:HTMLElement)=>void,change:(id:string,action:string)=>void,editBoundary:(id:string,label:HTMLElement)=>void}} MapBindings */
/** @typedef {{reference?:string,toolbar?:boolean,singleLine?:boolean,onInput?:()=>void,topicId?:string,selectAll?:boolean,onFinish?:()=>void}} EditOptions */
/** @typedef {(text:string,formatted:boolean)=>void} SaveEdit */
/** @typedef {{input:EditorInput,source:string,save:SaveEdit,options:EditOptions,live:LiveEditor|null,target:HTMLElement,formatted?:boolean,removeUI?:()=>void,reposition?:()=>void}} ActiveEditor */
/** @typedef {NonNullable<ReturnType<typeof createLiveEditor>>} LiveEditor */

import { positionPopup, showFloating } from './popup.js';
import { renderDrawing } from './drawing.js';
import { optionStrip, art } from './options.js';
import { isVaultFile, locksRatio } from './attachments.js';
import { aspectLabel, cropOf, flipOf, flipTransform, formatBytes, formatDuration, isCropped, viewBox } from './crop.js';
import { GifPlayer } from './gif.js';
import { columnBodyHeight } from './geometry.js';
import { PICKS, fullHex, inkOn, nearestColorName, randomNamedColor } from './colors.js';
import { VERSION, families, cardTone, swatch, readable, inlineRange, inlineEdit } from './palette.js';
import { createLiveEditor, hasMarkdownSyntax } from './liveeditor.js';
import { renderKanban } from './kanban.js';
import { markdownBlocks, moveBlock, takeBlock } from './paragraphs.js';
import { renderCalendar, calendarPatch, datedTasks, taskLines, toggleTaskLine } from './calendar.js';
const SVG = 'http://www.w3.org/2000/svg';
const LIGHT = [
  ['白', '#FFFFFF', '#D6D9DF', '#4B505A'], ['灰', '#F2F3F5', '#C4C8D0', '#4B505A'],
  ['雾蓝', '#E9F0F7', '#AFC4D8', '#35566F'], ['鼠尾草绿', '#ECF3EE', '#B0C9B8', '#3F5F4A'],
  ['灰紫', '#F1EEF7', '#C2B7D6', '#574A78'], ['暖沙', '#F8F2E9', '#D8C5AB', '#6B563B'],
];
const CLASSIC = [['红', '#E95854'], ['橙', '#E69035'], ['黄', '#D3AD28'],
  ['绿', '#45A66A'], ['青', '#36A9AE'], ['紫', '#9866D9']];
const GRAPHITE = '#595959';
const NEUTRALS = [['白', '#FFFFFF'], ['黑', '#000000']];
// 文本 is one card with two looks: a card (folio.kind note, the default) or frameless text (folio.kind
// text). The 文本类型 menu lists 文本 once; its look is chosen in the 边框 panel.
/** @type {[import("./types").CardKind,string][]} */
const TEXT_KINDS = [['note', '文本'], ['sticky', '便签'], ['callout', '提示框'], ['checklist', '待办清单']];
const CONVERTIBLE_TEXT = new Set(['text', ...TEXT_KINDS.map(([kind]) => kind)]);
const TEXT_STYLE_KINDS = new Set([...CONVERTIBLE_TEXT, 'group', 'column']);
/** @type {[""|"left"|"center"|"right",string][]} */
const TEXT_ALIGNMENT = [['', '跟随主题'], ['left', '左对齐'], ['center', '居中'], ['right', '右对齐']];
/** @type {Record<string,string>} */
const MAP_THEME_ACCENTS = {
  blue: '#427BAF', business: '#405D73', soft: '#9380A9', indigo: '#5B62B6',
  outline: '#687380', sky: '#409DCA', minimal: '#6E7882', mono: '#777777', navy: '#304B73', brace: '#6A6682',
};
// `left` and `up` are Folio additions; readers that do not know them may show them as `right`.
/** @type {[NonNullable<MindmapData["layout"]>,string][]} */
const MAP_LAYOUTS = [['right', '向右'], ['left', '向左'], ['both', '左右分布'], ['down', '向下'], ['up', '向上'], ['timeline', '时间轴'], ['list', '大纲']];
const MAP_THEMES = ['classic', 'vivid', ...Object.keys(MAP_THEME_ACCENTS)];
const VIVID_BRANCHES = ['#C34755', '#C47C22', '#83A337', '#278878', '#4084B5', '#825FBA'];
/**
 * Each theme styles three levels (root, first level, deeper) on its own: fill, border, shape,
 * size and weight, plus its line shape, branch colours and line widths. `fill` names a recipe
 * (see mapFill); `size` is the unscaled font size. Topic styles still override all of it.
 */
/** @param {Partial<MapLevel>} look @returns {MapLevel} */
const mapLevel = (look) => ({ fill: 'none', border: false, borderColor: 'branch', borderWidth: 1.5, shape: 'rounded', size: 14, bold: false, ...look });
const CLASSIC_BRANCHES = CLASSIC.map(([, value]) => value);
/** @type {Record<string,{root:MapLevel,l1:MapLevel,l2:MapLevel,rootColor?:string,palette?:string[],line?:string,widths:number[]}>} */
const MAP_THEME_STYLES = {
  classic: {
    root: mapLevel({ fill: 'tint', border: true, borderWidth: 2, size: 18, bold: true }),
    l1: mapLevel({ fill: 'paper', border: true, borderWidth: 1 }),
    l2: mapLevel({ fill: 'paper', border: true, borderWidth: 1 }),
    rootColor: '#6B8CF7', palette: CLASSIC_BRANCHES, widths: [2, 1.25],
  },
  vivid: {
    root: mapLevel({ fill: 'solid', shape: 'rounded', size: 18, bold: true }),
    l1: mapLevel({ fill: 'solid', size: 15, bold: true }),
    l2: mapLevel({ shape: 'underline', borderWidth: 2, size: 13 }),
    rootColor: '#5E55D6', palette: VIVID_BRANCHES, widths: [2.5, 1.75],
  },
  blue: {
    root: mapLevel({ fill: 'solid', shape: 'pill', size: 18, bold: true }),
    l1: mapLevel({ fill: 'soft', size: 15 }),
    l2: mapLevel({ shape: 'underline', borderWidth: 1.5, size: 13 }),
    widths: [2.25, 1.5],
  },
  business: {
    root: mapLevel({ fill: 'solid', shape: 'rect', size: 18, bold: true }),
    l1: mapLevel({ fill: 'paper', border: true, borderWidth: 1.5, shape: 'rounded-sm', size: 14 }),
    l2: mapLevel({ fill: 'paper', border: true, borderWidth: 1, shape: 'rounded-sm', size: 13 }),
    line: 'elbow', widths: [1.75, 1.25],
  },
  soft: {
    root: mapLevel({ fill: 'paper', border: true, borderColor: 'var(--background-modifier-border)', shape: 'rounded', size: 18, bold: true }),
    l1: mapLevel({ shape: 'underline', borderWidth: 2.5, size: 15 }),
    l2: mapLevel({ shape: 'underline', borderWidth: 2, size: 13 }),
    rootColor: '#A898C8', palette: ['#B9A7E8', '#93B8E6', '#8FCFA6', '#E5BE62', '#EE9F9F', '#E8A3C8'], widths: [3, 2],
  },
  indigo: {
    root: mapLevel({ fill: 'solid', shape: 'pill', size: 18, bold: true }),
    l1: mapLevel({ fill: 'tint', border: true, shape: 'pill', size: 15 }),
    l2: mapLevel({ shape: 'underline', size: 13 }),
    widths: [2.25, 1.5],
  },
  outline: {
    root: mapLevel({ fill: 'paper', border: true, borderWidth: 2.5, shape: 'pill', size: 18, bold: true }),
    l1: mapLevel({ fill: 'paper', border: true, borderWidth: 2, shape: 'pill', size: 15 }),
    l2: mapLevel({ shape: 'underline', borderWidth: 1.5, size: 13 }),
    rootColor: '#7C5CD6', palette: CLASSIC_BRANCHES, widths: [2.25, 1.5],
  },
  sky: {
    root: mapLevel({ fill: 'tint', border: true, borderWidth: 2, shape: 'rect', size: 18, bold: true }),
    l1: mapLevel({ shape: 'underline', size: 15 }),
    l2: mapLevel({ shape: 'underline', borderWidth: 1, size: 13 }),
    line: 'straight', widths: [1.75, 1.25],
  },
  minimal: {
    root: mapLevel({ shape: 'underline', borderWidth: 3, size: 18, bold: true }),
    l1: mapLevel({ shape: 'underline', size: 15 }),
    l2: mapLevel({ shape: 'underline', borderWidth: 1, size: 13 }),
    line: 'arc', rootColor: '#5B62B6', palette: ['#5B62B6', '#9866D9', '#D0679A', '#45A66A'], widths: [2, 1.25],
  },
  mono: {
    root: mapLevel({ fill: 'paper', border: true, borderColor: 'var(--text-normal)', borderWidth: 2, shape: 'rounded-sm', size: 18, bold: true }),
    l1: mapLevel({ shape: 'underline', size: 15 }),
    l2: mapLevel({ shape: 'underline', borderWidth: 1, size: 13 }),
    line: 'rounded', widths: [1.75, 1.25],
  },
  navy: {
    root: mapLevel({ fill: 'solid', shape: 'rounded', size: 18, bold: true }),
    l1: mapLevel({ fill: 'strong', size: 15 }),
    l2: mapLevel({ fill: 'tint', shape: 'rounded-sm', size: 13 }),
    line: 'elbow', widths: [2, 1.5],
  },
  brace: {
    root: mapLevel({ fill: 'paper', border: true, borderColor: 'var(--text-normal)', shape: 'rect', size: 18, bold: true }),
    l1: mapLevel({ shape: 'rect', size: 15 }),
    l2: mapLevel({ shape: 'rect', size: 13 }),
    line: 'brace', widths: [1.5, 1.25],
  },
};

/** @param {MindmapData} mm */
function mapTheme(mm) {
  return MAP_THEME_STYLES[typeof mm?.theme === 'string' && Object.hasOwn(MAP_THEME_STYLES, mm.theme) ? mm.theme : 'classic'];
}

/** @param {MindmapData} mm @param {number} depth */
function mapLook(mm, depth) {
  const theme = mapTheme(mm);
  return depth === 0 ? theme.root : depth === 1 ? theme.l1 : theme.l2;
}

/** The CSS colour for a level's fill recipe over its branch colour. */
/** @param {string} fill @param {string} branch */
function mapFill(fill, branch) {
  if (fill === 'paper') return 'var(--background-primary)';
  if (fill === 'soft') return 'var(--background-secondary)';
  if (fill === 'tint') return `color-mix(in srgb, ${branch} 21%, var(--background-primary))`;
  if (fill === 'solid') return branch;
  if (fill === 'strong') return `color-mix(in srgb, ${branch} 74%, #ffffff)`;
  return 'transparent';
}
/** @type {Record<string,string>} */
const FONTS = {
  sans: 'var(--font-interface, sans-serif)',
  serif: 'Georgia, "Times New Roman", serif',
  mono: 'var(--font-monospace, monospace)',
};
const WIDTHS = [1, 2, 3, 4, 6];
const RADII = [0, 7, 14, 24];
const SHADOWS = ['none', 'soft', 'lifted'];
const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'svg', 'bmp'];
const VIDEO_EXTENSIONS = ['mp4', 'webm', 'mov'];
/** @param {string|undefined} path */
const isImagePath = (path) => typeof path === 'string' && IMAGE_EXTENSIONS.includes(/** @type {string} */ (path.split('.').at(-1)).toLowerCase());
// What a framed file card adds around its picture: body padding and the file-name line.
const FILE_CHROME = { width: 26, height: 53 };
const EDITABLE = new Set(['note', 'text', 'sticky', 'callout', 'checklist', 'group', 'column']);
const REFERENCE_TYPES = new Set(['file', 'link', 'bookmark']);
/** @type {Record<string,string>} */
const LABELS = { note: '文本', text: '文本', sticky: '便签', callout: '标注', checklist: '待办清单', group: '群组', column: '容器' };
const SUPPORTED = new Set([...EDITABLE, 'file', 'link', 'bookmark', 'mindmap', 'swatch', 'table', 'drawing', 'kanban', 'calendar']);
/** True for text with nothing in it but whitespace and empty to-do boxes. */
/** @param {string|undefined} text */
function isBlankText(text) {
  return /^(?:\s*(?:[-*+]\s+\[[ xX]?\]|[-*+])?\s*)*$/.test(String(text ?? ''));
}

/** A preset canvas colour ('1'–'6') as CSS, or a custom colour as given. */
/** @param {string|undefined} value */
const presetColor = (value) => (/^[1-6]$/.test(String(value)) ? CLASSIC[Number(value) - 1][1] : safeColor(value) || '');
const AUTHORING = [
  ['h1', 'H₁', '一级标题', 'Alt+1', 'heading-1'],
  ['h2', 'H₂', '二级标题', 'Alt+2', 'heading-2'],
  ['bold', 'B', '粗体', 'B', 'bold'],
  ['italic', '𝑰', '斜体', 'I', 'italic'],
  ['inline', '</>', '行内代码', 'E', 'code'],
  ['code', '{ }', '代码块', 'Shift+E', 'square-code'],
  ['bullet', '≡', '无序列表', 'Shift+L', 'list'],
  ['numbered', '₁≡', '有序列表', 'Shift+O', 'list-ordered'],
  ['task', '☑', '待办列表', 'Shift+T', 'list-checks'],
  ['quote', '❞', '引用', 'Shift+U', 'quote'],
];
const AUTHORING_SHORTCUTS = Object.fromEntries(AUTHORING.map(([action, , , key]) => [key, action]));
const SLASH_COMMANDS = [
  ['h1', '一级标题', 'heading-1', 'heading title bt'],
  ['h2', '二级标题', 'heading-2', 'heading title bt'],
  ['h3', '三级标题', 'heading-3', 'heading title bt'],
  ['bullet', '无序列表', 'list', 'bullet ul list'],
  ['numbered', '有序列表', 'list-ordered', 'number ol list'],
  ['task', '待办列表', 'list-checks', 'todo task check db'],
  ['quote', '引用', 'quote', 'quote blockquote yy'],
  ['code', '代码块', 'square-code', 'code dm'],
  ['divider', '分隔线', 'minus', 'divider hr fgx'],
];
/** @type {WeakMap<EventTarget | LiveEditor, ()=>void>} */
const editorSubmissions = new WeakMap();

/** @param {EventTarget} input */
function submitCardEditor(input) {
  const submit = editorSubmissions.get(input);
  if (!submit) return false;
  submit();
  return true;
}

/** @template {keyof HTMLElementTagNameMap} K @param {Element} parent @param {K} tag @param {string|null} [className] @param {string} [value] */
function element(parent, tag, className, value) {
  const el = parent.ownerDocument.createElement(tag);
  if (className) el.className = className;
  if (value !== undefined) el.textContent = value;
  parent.append(el);
  return el;
}

/** @template {keyof SVGElementTagNameMap} K @param {Element} parent @param {K} tag @param {Record<string,string|number>} [attributes] */
function svg(parent, tag, attributes = {}) {
  const el = parent.ownerDocument.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) el.setAttribute(name, String(value));
  parent.append(el);
  return el;
}

/** @template {HTMLElement} T @param {T} el */
function control(el) {
  el.dataset.canvasControl = 'true';
  el.addEventListener('pointerdown', (event) => event.stopPropagation());
  el.addEventListener('dblclick', (event) => event.stopPropagation());
  el.addEventListener('keydown', (event) => {
    if (['Enter', ' '].includes(event.key)) event.stopPropagation();
  });
  return el;
}

/** @param {HTMLElement} parent @param {string} label @param {(event:MouseEvent)=>void} action @param {string|null} [className] @param {string} [title] */
function button(parent, label, action, className, title) {
  const el = control(element(parent, 'button', className, label));
  el.type = 'button';
  if (title) el.setAttribute('aria-label', title); // Obsidian shows it as the tooltip; a title would add a second
  el.addEventListener('click', (event) => {
    event.stopPropagation();
    action(event);
  });
  return el;
}

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function plainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** @param {unknown} value */
function string(value) {
  return typeof value === 'string' ? value : '';
}

/** @param {CanvasNode} node */
function cardKind(node) {
  const kind = string(node.folio?.kind);
  if (!kind && node.type === 'text') return 'note';
  return kind || node.type;
}

/** @param {unknown} value */
function safeColor(value) {
  const color = string(value).trim();
  const variable = /^var\(\s*--(?:[a-z0-9_-]+)\s*\)$/i;
  const literal = /^(?:#[\da-f]{3,8}|[a-z]{3,25}|(?:rgba?|hsla?|oklch|lab|lch)\([\d.,/%\s+\-a-z]+\))$/i;
  return variable.test(color) || literal.test(color) ? color : '';
}

/** @param {CanvasNode} node */
function palette(node) {
  const tone = cardTone(node);
  if (tone) return tone.day;
  const index = /^[1-6]$/.test(node.color ?? '') ? Number(node.color) - 1 : -1;
  if (index !== -1 && node.folio?.palette !== 'classic') {
    const [, fill, accent, ink] = LIGHT[index];
    return { fill, accent, ink };
  }
  const accent = index !== -1 ? CLASSIC[index][1] : safeColor(node.color);
  if (accent.toUpperCase() === GRAPHITE) return { accent, fill: '#EDEDED', ink: GRAPHITE };
  if (NEUTRALS.some(([, value]) => value === accent.toUpperCase())) return { accent, fill: accent };
  if (!accent) return {};
  return {
    accent,
    fill: `color-mix(in srgb, ${accent} 46%, var(--background-primary))`,
    ink: `color-mix(in srgb, ${accent} 71%, var(--text-normal))`,
  };
}

/** @param {string} kind @param {CanvasNode | null} [node] */
function defaultBorder(kind, node = null) {
  // A bare picture is a picture, not a card: it has no frame until one is chosen.
  if (kind === 'file' && node && isBarePicture(node)) return 'none';
  return ['text', 'sticky', 'callout', 'mindmap', 'swatch', 'table', 'drawing'].includes(kind) ? 'none' : 'solid';
}

/** @param {CanvasNode} node */
function isBarePicture(node) {
  return node.folio?.showName === false && isImagePath(string(node.file));
}

/** @param {CanvasNode} node */
function borderPaint(node) {
  return safeColor(node.folio?.borderColor) || (cardTone(node) ? 'var(--folio-card-accent)' : GRAPHITE);
}

/** @param {HTMLElement} host @param {CanvasNode} node @param {string} kind */
function cardBorder(host, node, kind) {
  const { border, borderWidth, radius } = node.folio || {};
  const style = border && ['solid', 'dashed', 'none'].includes(border) ? border : defaultBorder(kind, node);
  host.dataset.border = style;
  // A bare picture draws its frame outside the image (an outline), so the picture never covers it.
  if (kind === 'file' && isBarePicture(node)) {
    const width = typeof borderWidth === 'number' && WIDTHS.includes(borderWidth) ? borderWidth : 1;
    host.style.setProperty('--folio-picture-border', style === 'none' ? '0px' : width + 'px');
    if (style !== 'none') {
      host.style.setProperty('--folio-picture-border-style', style);
      host.style.setProperty('--folio-picture-border-color', borderPaint(node));
    }
    return;
  }
  if (style === 'none' && kind !== 'group') return;
  const frame = svg(host, 'svg', { class: 'folio-card-frame', 'aria-hidden': 'true' });
  const width = typeof borderWidth === 'number' && WIDTHS.includes(borderWidth) ? borderWidth : kind === 'group' ? 2 : 1;
  /** @type {Record<string, string | number>} */
  const attrs = {
    x: '0.5%', y: '0.5%', width: '99%', height: '99%', rx: typeof radius === 'number' && RADII.includes(radius) ? radius : 7, fill: 'none',
    stroke: style === 'none' ? 'var(--background-modifier-border-hover, #9CA3AF)'
      : borderPaint(node),
    'stroke-width': style === 'none' ? 1 : width,
  };
  if (style !== 'solid') attrs['stroke-dasharray'] = style === 'none' ? '4 4' : '6 4';
  const outline = svg(frame, 'rect', attrs);
  outline.style.setProperty('--folio-card-stroke-width', `${attrs['stroke-width']}px`);
}

/** @param {CanvasNode} node @param {string} kind */
function fontColorValue(node, kind, colors = palette(node)) {
  return safeColor(node.folio?.fontColor) || (kind === 'text' && colors.accent ? 'auto' : 'var(--text-normal)');
}

// Preview only paints the existing surface. No redraw, editor teardown or document mutation.
/** @param {HTMLElement} card @param {CanvasNode} node @param {string} kind */
function paintColors(card, node, kind) {
  const folio = node.folio || {};
  const tone = kind !== 'mindmap' && cardTone(node);
  for (const key of ['fill', 'neutralFill', 'automaticInk', 'recipe']) delete card.dataset[key];
  card.style.removeProperty('color');
  for (const key of ['fill', 'accent', 'ink', 'body']) {
    card.style.removeProperty('--folio-card-' + key);
    card.style.removeProperty('--folio-day-' + key);
    card.style.removeProperty('--folio-night-' + key);
  }
  if (tone) {
    card.dataset.recipe = 'true';
    for (const [key, value] of Object.entries(tone.night)) card.style.setProperty('--folio-night-' + key, value);
  }
  const colors = kind === 'mindmap' ? {} : palette(node);
  // A recipe keeps both its day and night colours; the stylesheet picks one for the theme.
  const prefix = tone ? '--folio-day-' : '--folio-card-';
  for (const [token, value] of Object.entries(colors)) if (typeof value === 'string') card.style.setProperty(prefix + token, value);
  if (colors.fill) {
    const soft = colors.accent?.toUpperCase() === GRAPHITE || (/^[1-6]$/.test(node.color ?? '') && folio.palette !== 'classic');
    card.dataset.fill = soft ? 'soft' : 'defined';
  }
  const textColor = fontColorValue(node, kind, colors);
  card.toggleAttribute('data-explicit-ink', Boolean(folio.fontColor && textColor !== 'auto'));
  if (tone && (!folio.fontColor || textColor === 'auto')) {
    card.style.color = kind === 'text' || textColor === 'auto' ? 'var(--folio-card-ink)' : 'var(--folio-card-body)';
  } else if (textColor === 'auto' && colors.ink) card.dataset.automaticInk = 'true';
  else if (folio.fontColor && textColor !== 'auto') card.style.color = textColor;
  const neutralFill = colors.fill?.toUpperCase();
  if (!tone && NEUTRALS.some(([, fill]) => fill === neutralFill)) card.dataset.neutralFill = neutralFill;
}

/** @param {HTMLElement} card @param {CanvasNode} node @param {string} kind */
function applyAppearance(card, node, kind) {
  const folio = node.folio || {};
  paintColors(card, node, kind);
  if (typeof folio.fontFamily === 'string' && Object.hasOwn(FONTS, folio.fontFamily)) card.style.fontFamily = FONTS[folio.fontFamily];
  if (typeof folio.fontSize === 'number' && folio.fontSize >= 8 && folio.fontSize <= 144) {
    card.style.setProperty('--folio-card-font-size', `${folio.fontSize}px`);
  }
  if (typeof folio.radius === 'number' && RADII.includes(folio.radius)) card.style.borderRadius = `${folio.radius}px`;
  if (folio.shadow && SHADOWS.includes(folio.shadow) && folio.shadow !== 'none') card.dataset.shadow = folio.shadow;
}

/** @param {HTMLElement} parent @param {string} label @param {string[][]} values @param {string} current @param {SetColor} change */
function selectField(parent, label, values, current, change) {
  const field = element(parent, 'label', 'folio-card-field');
  element(field, 'span', null, label);
  const select = control(element(field, 'select'));
  for (const [key, name] of values) element(select, 'option', null, name).value = key;
  select.value = String(current ?? '');
  if (select.selectedIndex < 0 && select.options.length) select.selectedIndex = 0;
  select.addEventListener('change', () => change(select.value));
  return select;
}

/** @param {HTMLElement} parent @param {string} title @param {string} field @param {BorderChoice} value @param {(style:BorderChoice)=>void} change */
function borderStyleStrip(parent, title, field, value, change, { withDefault = false } = {}) {
  /** @type {["solid"|"dashed"|"none",string][]} */
  const styles = [['solid', '实线'], ['dashed', '虚线'], ['none', '无边框']];
  /** @type {import("./options").StripOption<BorderChoice>[]} */
  const options = styles.map(([style, label]) => ({ value: style, label, art: art.border(style), text: label }));
  if (withDefault) options.unshift({ value: '', label: '主题默认', art: art.themeDefault(), text: '默认' });
  return optionStrip(parent, { title, field, value, options, onChange: change, tiles: true });
}

/** @param {HTMLElement} parent @param {string} title @param {string} field @param {number|undefined} value @param {(width:number|"")=>void} change */
function borderWidthStrip(parent, title, field, value, change, { withDefault = false } = {}) {
  /** @type {import("./options").StripOption<number|"">[]} */
  const options = WIDTHS.map((width) => ({ value: width, label: `${width} px`, art: art.weight(width) }));
  if (withDefault) options.unshift({ value: '', label: '主题默认', art: art.themeDefault() });
  return optionStrip(parent, { title, field, value: value ?? '', options, onChange: change });
}

/** @param {HTMLElement} parent @param {string} title @param {string} field @param {number|undefined} value @param {number[]} sizes @param {string} emptyLabel @param {(size:number|"")=>void} change */
function fontSizeStrip(parent, title, field, value, sizes, emptyLabel, change) {
  const values = [...new Set([...sizes, value].filter(/** @returns {size is number} */ size => typeof size === 'number' && Number.isFinite(size)))].sort((a, b) => a - b);
  return optionStrip(parent, {
    title, field, value: value ?? '', wrap: true, compact: true,
    options: [{ value: '', label: emptyLabel === '默认' ? '主题字号' : emptyLabel, text: emptyLabel },
      ...values.map((size) => ({ value: size, label: `${size} px`, text: String(size) }))],
    onChange: change,
  });
}

/** @param {string[][]} colors @param {string} variant */
function paletteOptions(colors, variant) {
  return colors.map(([name, color]) => [color, variant ? `${variant} ${name}` : name, color]);
}

/** @param {HTMLElement} parent @param {string} title @param {{value:string,variant?:string}} current @param {[string,string[][]][]} groups @param {SetColor} change @param {ColorOptions} [options] */
function colorField(parent, title, current, groups, change, { customLabel = `${title}自定义颜色`, defaultColor } = {}) {
  const field = element(parent, 'fieldset', 'folio-card-palette');
  if (title === '卡片颜色') field.setAttribute('aria-label', title);
  else element(field, 'legend', 'folio-popover-label', title);
  /** @type {{el:HTMLElement,value:string,variant?:string}[]} */
  const buttons = [];
  /** @param {string} value */
  const normalized = (value) => string(value).toLowerCase();
  /** @param {string} value @param {string} [variant] */
  function markSelection(value, variant) {
    for (const swatch of buttons) {
      swatch.el.setAttribute('aria-pressed',
        String(normalized(swatch.value) === normalized(value) && (!swatch.variant || swatch.variant === variant)));
    }
    if (/^#[0-9a-f]{6}$/i.test(value)) custom.value = value;
  }
  for (const [name, options] of groups) {
    if (name) element(field, 'div', 'folio-palette-caption', name);
    const colors = element(field, 'div', 'folio-card-colors');
    for (const [value, label, appearance, variant] of options) {
      const el = button(colors, appearance ? '' : label, () => {
        if (change(value, variant) !== false) markSelection(value, variant);
      }, 'folio-card-color', label);
      if (appearance) {
        el.style.backgroundColor = appearance;
        el.dataset.hasColor = 'true';
      }
      buttons.push({ el, value, variant });
    }
  }
  const customRow = element(field, 'label', 'folio-card-custom-field');
  element(customRow, 'span', null, '自定义颜色');
  const custom = control(element(customRow, 'input', 'folio-card-custom-color'));
  custom.type = 'color';
  custom.setAttribute('aria-label', customLabel);
  if (defaultColor) custom.value = defaultColor;
  custom.addEventListener('change', () => {
    if (change(custom.value) !== false) markSelection(custom.value);
  });
  markSelection(current.value, current.variant);
}

/** @param {HTMLElement} parent @param {string} title @param {string|null|undefined} current @param {SetColor} change @param {ColorOptions} [options] */
function surfaceColors(parent, title, current, change, { empty = '默认颜色', ...options } = {}) {
  colorField(parent, title, { value: current || '' }, [
    ['', [['', empty]]],
    ['浅色', paletteOptions(LIGHT, '浅色')],
    ['经典', paletteOptions([...CLASSIC, ...NEUTRALS], '经典')],
  ], change, options);
}

// Shared across popovers in this window, separate for each colour role. Browsing
// colours must never touch the canvas, history, or the vault's settings file.
/** @type {Map<string,{recent:Tone[],group:typeof families[number]}>} */
const colorHistory = new Map();

/** @param {HTMLElement} parent @param {string} role @param {RibbonOptions} options */
function colorRibbon(parent, role, { background, current, label, reset, choose, preview, foreground }) {
  const field = element(parent, 'div', 'folio-ribbon');
  const history = colorHistory.get(role) || { recent: [], group: families[0] };
  colorHistory.set(role, history);
  const row = element(field, 'div', 'folio-ribbon-row');
  element(row, 'span', 'folio-popover-label', label);
  const clear = button(row, reset, () => apply(null), 'folio-ribbon-reset');
  const tabs = element(field, 'div', 'folio-ribbon-tabs');
  const strip = element(field, 'div', 'folio-ribbon-strip');
  strip.setAttribute('role', 'group');
  strip.setAttribute('aria-label', label);
  const footer = element(field, 'div', 'folio-ribbon-row');
  const recent = element(footer, 'div', 'folio-ribbon-recent');
  const status = element(footer, 'span', 'folio-ribbon-status');
  const dark = parent.ownerDocument.body.classList.contains('theme-dark');
  const bg = background || (dark ? '#1C1C1C' : '#FFFFFF');
  /** @type {(tone:Tone)=>string} */
  const shade = tone => swatch(tone, role, bg, foreground);
  const initial = current && /^#[\da-f]{6}$/i.test(current) && families.flatMap(g => g.tones).find(t => shade(t) === current.toUpperCase());
  /** @type {Tone | null} */
  let selected = initial || null;
  let group = (initial && families.find(g => g.tones.includes(initial))) || history.group;
  let fallback = current === 'var(--text-normal)' ? '默认文字' : current === 'auto' ? '随卡片' : current || reset;
  /** @type {HTMLElement | null} */
  let hovering;

  function restore() {
    if (hovering) preview(null);
    hovering = null;
    status.textContent = selected?.label || fallback;
  }
  /** @param {Tone|null} tone */
  function apply(tone) {
    restore();
    if (choose(tone ? shade(tone) : undefined) === false) return;
    selected = tone;
    fallback = reset;
    if (tone) {
      history.recent = [tone, ...history.recent.filter(t => t !== tone)].slice(0, 3);
      history.group = group = families.find(g => g.tones.includes(tone)) || group;
    }
    if (field.isConnected) {
      // Replacing the focused chip would otherwise route Escape to the canvas.
      if (field.contains(field.ownerDocument.activeElement)) {
        /** @type {HTMLElement} */ (field.closest('[role="dialog"]'))?.focus({ preventScroll: true });
      }
      paint();
    }
  }
  /** @param {HTMLElement} container @param {Tone} tone @param {boolean} compact */
  function pick(container, tone, compact) {
    const chip = button(container, '', () => apply(tone), 'folio-bookmark',
      (compact ? '最近使用 ' : '') + tone.family + ' ' + tone.label);
    const value = shade(tone);
    const sample = dark ? tone.night : tone.day;
    const fill = role === 'color' ? sample.fill : role === 'highlight' ? value : bg;
    chip.style.setProperty('--bookmark-bg', compact && role !== 'color' ? value : fill);
    chip.style.setProperty('--bookmark-ink', role === 'color' ? sample.ink : ['font','inline'].includes(role)
      ? value : readable(fill, '#222222'));
    chip.style.setProperty('--bookmark-edge', role === 'border' ? value : role === 'color' ? sample.accent : 'var(--background-modifier-border)');
    if (!compact) {
      element(chip, 'span', '', tone.label);
      chip.setAttribute('aria-pressed', String(selected === tone));
    }
    const enter = () => {
      hovering = chip;
      status.textContent = '预览 · ' + tone.label;
      preview(value);
    };
    const leave = () => { if (hovering === chip) restore(); };
    chip.addEventListener('pointerenter', enter);
    chip.addEventListener('pointerleave', leave);
    chip.addEventListener('focus', enter);
    chip.addEventListener('blur', leave);
  }
  function paint() {
    restore();
    clear.setAttribute('aria-pressed', String(!selected && fallback === reset));
    for (const [i, tab] of Array.from(tabs.children).entries()) tab.setAttribute('aria-pressed', String(group === families[i]));
    strip.replaceChildren();
    for (const tone of group.tones) pick(strip, tone, false);
    recent.replaceChildren();
    if (history.recent.length) element(recent, 'span', '', '最近');
    for (const tone of history.recent) pick(recent, tone, true);
  }
  for (const family of families) button(tabs, family.name, () => {
    history.group = group = family;
    paint();
  });
  strip.addEventListener('keydown', event => {
    if (!['ArrowRight', 'ArrowLeft'].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    /** @type {HTMLElement[]} */
    const items = /** @type {HTMLElement[]} */ ([...strip.children]);
    const delta = event.key === 'ArrowLeft' ? -1 : 1;
    items[(items.indexOf(/** @type {HTMLElement} */ (event.target)) + delta + items.length) % items.length].focus();
  });
  field.dataset.role = role;
  paint();
  return { restore, legacy(/** @type {string} */ value) {
    selected = null;
    fallback = value ? '原有配色' : reset;
    paint();
  } };
}

// Resolve theme variables and color-mix on the actual surface before deriving
// ink. Transparent text uses the first opaque parent (usually the stage).
/** @param {HTMLElement} card @param {"backgroundColor"|"color"} [prop] */
function surfaceHex(card, prop = 'backgroundColor') {
  const win = /** @type {ViewWindow} */ (card.ownerDocument.defaultView);
  for (let el = /** @type {HTMLElement | null} */ (card); el; el = el.parentElement) {
    const color = win.getComputedStyle(el)[prop];
    if (color === 'rgba(0, 0, 0, 0)' || color === 'transparent') continue;
    const canvas = card.ownerDocument.createElement('canvas');
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 1, 1);
    const rgb = ctx.getImageData(0, 0, 1, 1).data;
    if (rgb[3]) return '#' + [...rgb.slice(0, 3)].map(x => x.toString(16).padStart(2, '0')).join('').toUpperCase();
  }
}

/** @param {HTMLElement} drawer */
function originalColors(drawer) {
  const group = element(drawer, 'details', 'folio-original-colors');
  element(group, 'summary', null, '原有配色与自定义');
  return group;
}

/** @param {HTMLElement} drawer @param {CanvasNode} node @param {string} kind @param {string} type @param {SetColor} patchColor @param {PatchVC} patchVC @param {(look:"note"|"text")=>void} changeLook @param {()=>ReturnType<typeof colorRibbon>} paint */
function appearanceSettings(drawer, node, kind, type, patchColor, patchVC, changeLook, paint) {
  const folio = node.folio || {};
  const graphite = [GRAPHITE, '石墨灰', GRAPHITE];
  const neutrals = paletteOptions(NEUTRALS, '经典');
  if (type === 'border') {
    if (kind === 'text' || kind === 'note') {
      // The look of a 文本 card: a card, or frameless text (always Markdown). Its own border
      // choice goes with the look it was made for.
      optionStrip(drawer, {
        title: '外观', field: 'textLook', value: kind, tiles: true,
        options: [['note', '卡片'], ['text', '无框文字']].map(([value, label]) => ({ value, label, text: label, art: art.card(value) })),
        onChange: value => { if (value === 'note' || value === 'text') changeLook(value); },
      });
    }
    borderStyleStrip(drawer, '边框样式', 'border', folio.border || defaultBorder(kind, node), (border) => patchVC({ border: border || undefined }));
    borderWidthStrip(drawer, '边框粗细', 'borderWidth', folio.borderWidth ?? (kind === 'group' ? 2 : 1),
      (width) => patchVC({ borderWidth: Number(width) }));
  } else if (type === 'font') {
    optionStrip(drawer, {
      title: '字体', field: 'fontFamily', value: folio.fontFamily || '',
      options: [['', '主题字体', 'inherit'], ['sans', '无衬线', FONTS.sans], ['serif', '衬线', FONTS.serif], ['mono', '等宽', FONTS.mono]]
        .map(([value, label, family]) => ({ value, label, art: art.glyph('Aa', { fontFamily: family }), text: label })),
      tiles: true,
      onChange: (fontFamily) => patchVC({ fontFamily: fontFamily || undefined }),
    });
    fontSizeStrip(drawer, '字号', 'fontSize', folio.fontSize, [12, 14, 16, 18, 20, 24, 28, 32, 48, 64], '默认',
      (value) => patchVC({ fontSize: value ? Number(value) : undefined }));
    if (CONVERTIBLE_TEXT.has(kind)) {
      optionStrip(drawer, {
        title: '正文对齐', field: 'textAlign', value: folio.textAlign || '',
        options: TEXT_ALIGNMENT.map(([value, label]) => ({ value, label, art: value ? art.textAlign(value) : art.themeDefault() })),
        onChange: (textAlign) => patchVC({ textAlign: textAlign || undefined }),
      });
    }
  }

  const ribbon = paint();
  const group = originalColors(drawer);
  /** @type {(apply:(value:string,variant?:string)=>boolean|void)=>SetColor} */
  const sync = apply => (value, variant) => {
    if (apply(value, variant) === false) return false;
    ribbon.legacy(value);
  };
  if (type === 'color') {
    cardColors(group, node, sync(patchColor));
  } else if (type === 'border') {
    colorField(group, '边框颜色', { value: string(folio.borderColor) || GRAPHITE }, [
      ['', [graphite, ...neutrals]],
      ['浅色', paletteOptions(LIGHT.map(([name, , shade]) => [name, shade]), '浅色')],
      ['经典', paletteOptions(CLASSIC, '经典')],
    ], sync(color => patchVC({ borderColor: color === GRAPHITE ? undefined : color })));
  } else {
    colorField(group, '文字颜色', { value: fontColorValue(node, kind) }, [
      ['', [['var(--text-normal)', '默认文字'], ['auto', '自动（随卡片）']]],
      ['', [graphite, ...neutrals]],
      ['浅色', paletteOptions(LIGHT.map(([name, , , ink]) => [name, ink]), '浅色')],
      ['经典', paletteOptions(CLASSIC, '经典')],
    ], sync(fontColor => patchVC({ fontColor })));
  }
}

/** @param {HTMLElement} drawer @param {Pick<CanvasNode,"color"|"folio">} node @param {SetColor} change @param {(sample:string|null)=>void} [batchPreview] */
function cardColors(drawer, node, change, batchPreview) {
  if (batchPreview) {
    drawer.classList.add('folio-batch-palette');
    drawer.tabIndex = -1;
    const ribbon = colorRibbon(drawer, 'color', {
      label: '卡片背景', reset: '跟随主题',
      current: node.color === 'mixed' ? '多种颜色' : cardTone(node)?.hex || (node.color && '原有配色'),
      preview: batchPreview, choose: value => change(value ?? "", value ? VERSION : undefined),
    });
    cardColors(originalColors(drawer), node, (value, variant) => {
      change(value, variant);
      ribbon.legacy(value);
    });
    return ribbon.restore;
  }
  /** @param {string[][]} colors @param {string} variant @param {string} label */
  const numbered = (colors, variant, label) => colors.map(([name, shade], index) =>
    [String(index + 1), `${label} ${name}`, shade, variant]);
  colorField(drawer, '卡片颜色', { value: string(node.color), variant: node.folio?.palette || 'light' }, [
    ['', [['', '默认颜色']]],
    ['浅色', [...numbered(LIGHT, 'light', '浅色'), [GRAPHITE, '石墨灰', '#EDEDED']]],
    ['经典', [...numbered(CLASSIC, 'classic', '经典'), ...paletteOptions(NEUTRALS, '经典')]],
  ], change);
}

/** @param {CanvasNode} node @param {string|undefined} color @param {string} [variant] */
function cardColorPatch(node, color, variant) {
  const value = color || undefined;
  const palette = variant === VERSION ? VERSION : variant === 'classic' ? 'classic' :
    variant === 'light' && node.folio?.palette === 'light' ? 'light' : undefined;
  return {
    color: value,
    ...(node.folio?.palette !== palette ? { folio: { ...node.folio, palette } } : {}),
  };
}

/** @param {string|undefined} value */
function swatchColor(value) {
  const color = string(value).trim();
  return /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(color) ? color.toUpperCase() : '';
}

/** A new swatch starts on a random traditional colour; its name line follows the colour until renamed. */
/** @returns {{type:"text",text:string,width:number,height:number,folio:{kind:"swatch",color:string}}} */
function newSwatchFields(random = Math.random) {
  const { hex, name } = randomNamedColor('', random);
  return { type: 'text', text: `### 🎨 ${hex}\n${name}`, width: 168, height: 168, folio: { kind: 'swatch', color: hex } };
}

/** @param {CanvasNode} node */
function swatchSource(node) {
  const text = string(node.text);
  const header = /^(### 🎨 )(#[0-9a-f]{3}(?:[0-9a-f]{3})?)([ \t]*)(\r\n|\r|\n|$)/i.exec(text);
  const color = swatchColor(node.folio?.color) || swatchColor(node.color);
  if (!header || swatchColor(header[2]) !== color) return null;
  const rest = text.slice(header[0].length);
  const line = /^([ \t]*)([^\r\n]*?)([ \t]*)(?=\r\n|\r|\n|$)/.exec(rest);
  if (!line) return null;
  const value = line[2];
  const trailing = rest.slice(line[0].length);
  const separateLine = !trailing || /^(?:\r\n|\r|\n)[ \t]*(?:\r\n|\r|\n|$)/.test(trailing);
  const standardName = !value || value === node.folio?.name || (!Object.hasOwn(node.folio || {}, 'name') && separateLine &&
    !/^(?:#{1,6}\s|[-*>+]\s|\d+[.)]\s|\x60{3}|~{3})|[[\]\x60*_<>]/.test(value));
  return { header, name: standardName ? line : null, rest };
}

/** @param {CanvasNode} node */
function swatchData(node) {
  const source = swatchSource(node);
  return {
    color: safeColor(node.folio?.color) || safeColor(node.color),
    name: typeof node.folio?.name === 'string' ? node.folio.name : source?.name?.[2] || '',
    description: source ? source.rest.slice(source.name?.[0].length || 0) : string(node.text),
  };
}

/** @param {CanvasNode} node @param {SwatchChanges} changes */
function swatchPatch(node, changes) {
  const current = swatchData(node);
  const color = swatchColor(changes.color);
  const name = typeof changes.name === 'string' ? changes.name.trim() : undefined;
  /** @type {SwatchChanges} */
  const fields = {};
  if (color && color !== swatchColor(current.color)) fields.color = color;
  if (name !== undefined && name !== current.name && !/[\r\n]/.test(name)) fields.name = name;
  if (!Object.keys(fields).length) return null;
  // A name the user never set (no `folio.name`: new swatches, and swatches whose name line was
  // generated) follows the colour in the text line without becoming a stored name. A name chosen
  // in Folio stays.
  let lineName = fields.name;
  if (fields.color && name === undefined && typeof node.folio?.name !== 'string' && current.name)
    lineName = nearestColorName(fields.color);
  /** @type {Partial<CanvasNode>} */
  const patch = { folio: { ...node.folio, ...fields } };
  const source = swatchSource(node);
  if (source) {
    const [, prefix, originalColor, spacing, separator] = source.header;
    const newline = separator || (lineName ? '\n' : '');
    let trailing = source.rest;
    if (lineName !== undefined && source.name) {
      trailing = source.name[1] + lineName + source.name[3] + trailing.slice(source.name[0].length);
    } else if (lineName !== undefined) {
      trailing = lineName + (separator || '\n') + trailing;
    }
    const text = prefix + (fields.color || originalColor) + spacing + newline + trailing;
    if (text !== node.text) patch.text = text;
  }
  return patch;
}

/** @param {CanvasNode} node @param {import("./types").CardKind} kind */
function textKindPatch(node, kind) {
  const current = cardKind(node);
  if (node.type !== 'text' || kind === current || !CONVERTIBLE_TEXT.has(kind) ||
    !CONVERTIBLE_TEXT.has(current)) return null;
  return { folio: { ...node.folio, kind } };
}

/** @param {string} value */
function safeUrl(value) {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) ? url : null;
  } catch {
    return null;
  }
}

/** @param {string} kind @param {string} raw */
function referenceFields(kind, raw) {
  const value = string(raw).trim();
  // eslint-disable-next-line no-control-regex -- control characters are what this rejects
  if (!value || /[\x00-\x1f\x7f]/.test(value)) return null;
  if (kind === 'link' || kind === 'bookmark') return safeUrl(value) ? { url: value } : null;
  if (kind !== 'file') return null;
  const marker = value.indexOf('#');
  const path = marker === -1 ? value : value.slice(0, marker);
  if (!path || /^[/\\]|^[a-z][a-z0-9+.-]*:/i.test(path) || path.includes('\\')
      || path.split('/').some((part) => ['', '.', '..'].includes(part))) return null;
  return { file: path, subpath: marker === -1 ? undefined : value.slice(marker) };
}

/** @param {CanvasNode} node @param {string} kind @param {string} value */
function referencePatch(node, kind, value) {
  return referenceFields(kind, value);
}

/** @param {string} source @param {number} from @param {number} to @param {string} action */
function markdownEdit(source, from, to, action) {
  const selected = source.slice(from, to);
  const allBackticks = selected.match(/`+/g) || [];
  const maximumTickRun = allBackticks.reduce((max, run) => Math.max(max, run.length), 0);
  const delimiter = { bold: '**', italic: '*', inline: '`'.repeat(maximumTickRun + 1) }[action];
  if (delimiter) {
    const wrapped = selected && source.slice(Math.max(0, from - delimiter.length), from) === delimiter
      && source.slice(to, to + delimiter.length) === delimiter
      && !(action === 'italic' && (source[from - 2] === '*' || source[to + 1] === '*'));
    if (wrapped) {
      return { value: source.slice(0, from - delimiter.length) + selected + source.slice(to + delimiter.length),
        start: from - delimiter.length, end: to - delimiter.length };
    }
    const padding = action === 'inline' && /^`|`$/.test(selected) ? ' ' : '';
    const marker = delimiter + padding;
    return { value: source.slice(0, from) + marker + selected + padding + delimiter + source.slice(to),
      start: from + marker.length, end: to + marker.length };
  }
  if (action === 'divider') {
    const before = source.slice(0, from);
    const after = source.slice(to);
    const line = (before && !before.endsWith('\n') ? '\n' : '') + '---\n';
    const caret = from + line.length;
    return { value: before + line + after, start: caret, end: caret };
  }
  if (action === 'code') {
    const fence = '`'.repeat(Math.max(maximumTickRun + 1, 3));
    const prefix = (from > 0 && source[from - 1] !== '\n' ? '\n' : '') + fence + '\n';
    const suffix = (selected.endsWith('\n') ? '' : '\n') + fence + (source[to] === '\n' ? '' : '\n');
    return { value: source.slice(0, from) + prefix + selected + suffix + source.slice(to),
      start: from + prefix.length, end: to + prefix.length };
  }
  const start = from === 0 ? 0 : source.lastIndexOf('\n', from - 1) + 1;
  const endAt = to > from && source[to - 1] === '\n' ? to - 1 : to;
  const newline = source.indexOf('\n', endAt);
  const end = newline === -1 ? source.length : newline;
  const lines = source.slice(start, end).split('\n');
  /** @type {Record<string,string>} */
  const prefixes = {
    h1: '# ', h2: '## ', h3: '### ', bullet: '- ', numbered: '1. ', task: '- [ ] ', quote: '> ',
  };
  /** @type {Record<string,RegExp>} */
  const patterns = {
    h1: /^(#{1,6})[ \t]+/, h2: /^(#{1,6})[ \t]+/, h3: /^(#{1,6})[ \t]+/,
    bullet: /^[-+*][ \t]+(?!\[[ xX]\])/, numbered: /^\d+[.)][ \t]+/,
    task: /^[-+*][ \t]+\[[ xX]\][ \t]+/, quote: /^>[ \t]?/,
  };
  const pattern = patterns[action];
  if (!pattern) return { value: source, start: from, end: to };
  let index = 0;
  const changed = lines.map((line) => {
    if (lines.length > 1 && !line.trim()) return line;
    const [, indent, contents] = /** @type {RegExpMatchArray} */ (line.match(/^([ \t]*)(.*)$/));
    const present = contents.match(pattern)?.[0];
    const prefix = action === 'numbered' ? `${++index}. ` : prefixes[action];
    if (present && (!action.startsWith('h') || present.trim() === prefix.trim())) {
      return indent + contents.slice(present.length);
    }
    const plain = present ? contents.slice(present.length)
      : ['task', 'bullet', 'numbered'].includes(action) ? contents.replace(/^(?:[-+*]|\d+[.)])[ \t]+(?:\[[ xX]\][ \t]+)?/, '') : contents;
    return indent + prefix + plain;
  }).join('\n');
  const position = from === to ? Math.max(start, Math.min(from + changed.length - (end - start), start + changed.length)) : start;
  return { value: source.slice(0, start) + changed + source.slice(end),
    start: position, end: from === to ? position : start + changed.length };
}

/** @param {KeyboardEvent} event */
function authoringShortcut(event) {
  if (!(event.metaKey || event.ctrlKey)) return '';
  const key = /^(?:Key[A-Z]|Digit[0-9])$/.test(event.code) ? event.code.slice(-1) : event.key.toUpperCase();
  const shortcut = `${event.altKey ? 'Alt+' : ''}${event.shiftKey ? 'Shift+' : ''}${key}`;
  return AUTHORING_SHORTCUTS[shortcut] || '';
}

/** @param {EditorInput} input @param {number} position @param {number} zoom */
function textCaret(input, position, zoom) {
  if (!('clientWidth' in input)) return input.caretRect(position);
  const win = /** @type {ViewWindow} */ (input.ownerDocument.defaultView);
  const css = win.getComputedStyle(input);
  const mirror = element(input.ownerDocument.body, 'div');
  Object.assign(mirror.style, {
    position: 'fixed', left: '-10000px', top: '0', visibility: 'hidden',
    width: input.clientWidth + 'px', boxSizing: 'border-box', whiteSpace: 'pre-wrap',
    overflowWrap: 'break-word', fontFamily: css.fontFamily, fontSize: css.fontSize,
    fontWeight: css.fontWeight, fontStyle: css.fontStyle, lineHeight: css.lineHeight,
    letterSpacing: css.letterSpacing, tabSize: css.tabSize, padding: css.padding, textAlign: css.textAlign,
  });
  mirror.textContent = input.value.slice(0, position);
  const marker = input.ownerDocument.createTextNode(input.value.slice(position) || '\u200b');
  element(mirror, 'span').append(marker);
  const first = input.ownerDocument.createRange();
  first.setStart(marker, 0);
  first.setEnd(marker, 1);
  const caret = first.getBoundingClientRect();
  const origin = mirror.getBoundingClientRect();
  const rect = input.getBoundingClientRect();
  const left = Math.max(rect.left, Math.min(rect.right,
    rect.left + (input.clientLeft + caret.left - origin.left - input.scrollLeft) * zoom));
  const lineHeight = caret.height * zoom;
  const top = Math.max(rect.top, Math.min(rect.bottom - lineHeight,
    rect.top + (input.clientTop + caret.top - origin.top - input.scrollTop) * zoom));
  mirror.remove();
  return { left, top, bottom: top + lineHeight };
}

/** @param {HTMLElement} host @param {string} source @param {CardContext} ctx @param {string} [path] @param {boolean} [inline] */
function markdown(host, source, ctx, path = ctx.file?.path || '', inline = false) {
  host.textContent = source;
  if (!ctx.markdown || !source) return;
  // Render into a detached child so a rejected render can never leave a half-rendered card.
  const child = host.ownerDocument.createElement('div');
  child.className = 'folio-card-rendered markdown-rendered';
  try {
    Promise.resolve(ctx.markdown(source, child, path, { inline })).then(() => {
      if (!host.isConnected || !child.childNodes.length) return;
      host.replaceChildren(child);
      if (host.classList.contains('folio-card-markdown') && child.querySelector('.callout'))
        host.closest('.folio-card')?.classList.add('folio-has-callout');
    }).catch(() => {});
  } catch {
    // Plain text remains available if the Markdown renderer rejects a source.
  }
}

/** @param {CardContext} ctx @param {string} file @param {string} subpath @param {boolean} newPane @param {string} [sourcePath] */
function navigateFile(ctx, file, subpath, newPane, sourcePath = ctx.file?.path || '') {
  Promise.resolve(ctx.app?.workspace?.openLinkText?.(`${file}${subpath}`, sourcePath, newPane)).catch(() => {});
}

/** @param {HTMLElement} body @param {CanvasNode} node @param {CardContext} ctx */
function renderFile(body, node, ctx) {
  const path = string(node.file);
  const subpath = string(node.subpath);
  const file = ctx.app?.vault?.getAbstractFileByPath?.(path);
  const name = file?.name || path.split('/').at(-1) || '文件';
  const bare = isVaultFile(file) && isImagePath(file.name) && node.folio?.showName === false;
  if (bare && body.parentElement) body.parentElement.dataset.image = 'bare';
  /** @type {CardMedia} */
  const media = {};
  const kindOfPath = (path.split('.').at(-1) || '').toLowerCase();
  const visual = IMAGE_EXTENSIONS.includes(kindOfPath) || VIDEO_EXTENSIONS.includes(kindOfPath);
  if (visual) media.link = renderMediaLink(body, node, ctx) ?? undefined;
  if (path && !bare) button(body, name, (event) => navigateFile(ctx, path, subpath, event.metaKey || event.ctrlKey), 'folio-file-open', `打开 ${name}`);
  if (!isVaultFile(file)) {
    element(body, 'div', 'folio-card-muted', path ? `找不到 ${path}` : '未指定文件');
    return media;
  }
  const vault = ctx.app?.vault;
  if (!vault) return media;
  const extension = file.extension.toLowerCase();
  const embed = !/[\]\r\n]/.test(path + subpath) ? `![[${path}${subpath}]]` : '';
  /** @template {"video" | "audio" | "img"} K @param {K} tag @param {string} className */
  const buildPreview = (tag, className) => {
    const preview = element(body, tag, className);
    preview.src = vault.getResourcePath?.(file) || '';
    return preview;
  };
  if (IMAGE_EXTENSIONS.includes(extension)) {
    const image = buildPreview('img', 'folio-file-preview');
    image.alt = name;
    image.draggable = false;
    image.loading = 'lazy';
    // A crop and a flip only change what the card shows (folio.crop, folio.flipH, folio.flipV).
    const box = viewBox(cropOf(node));
    if (box) image.style.setProperty('object-view-box', box);
    const flip = flipTransform(flipOf(node));
    if (flip) image.style.transform = flip;
    media.image = image;
    media.gif = extension === 'gif';
    // The frame-by-frame player reads the bytes through the vault rather than fetching the resource URL.
    if (media.gif && vault.readBinary) media.read = () => vault.readBinary(file);
    // A magnifier at the picture's bottom-right corner (on hover) opens the picture viewer.
    if (ctx.viewImage) {
      const zoom = button(body, '', () => ctx.viewImage?.({ src: image.currentSrc || image.src, alt: name }), 'folio-media-zoom', '放大查看');
      ctx.icon?.(zoom, 'maximize-2');
      body.classList.add('has-media-zoom');
      media.zoom = zoom;
    }
  } else if (['mp4', 'webm', 'mov', 'mp3', 'wav', 'm4a', 'ogg', 'flac'].includes(extension)) {
    const player = control(buildPreview(VIDEO_EXTENSIONS.includes(extension) ? 'video' : 'audio', 'folio-file-preview'));
    player.controls = true;
    player.preload = 'metadata';
    const flip = VIDEO_EXTENSIONS.includes(extension) ? flipTransform(flipOf(node)) : '';
    if (flip) player.style.transform = flip;
    if ('videoWidth' in player) media.video = player;
  } else if (extension === 'md') {
    const preview = element(body, 'div', 'folio-file-markdown');
    preview.dataset.sourcePath = path;
    // Obsidian resolves heading and block subpaths through embeds. An ordinary file preview reuses its Markdown renderer.
    if (subpath && ctx.markdown && embed) {
      markdown(preview, embed, ctx);
    } else if (vault.cachedRead) {
      Promise.resolve(vault.cachedRead(file)).then((value) => {
        if (preview.isConnected) markdown(preview, value, ctx, path);
      }).catch(() => {
        if (preview.isConnected) preview.textContent = '暂无法预览此笔记。';
      });
    }
  } else if (['pdf', 'base'].includes(extension) && ctx.markdown && embed) {
    markdown(element(body, 'div', 'folio-file-markdown'), embed, ctx);
  } else {
    element(body, 'div', 'folio-card-muted', path);
  }
  if (media.image || media.video) {
    // The description sits under the picture, as part of the card.
    const desc = element(body, 'div', 'folio-media-desc');
    const text = string(node.folio?.desc);
    if (text) markdown(desc, text, ctx);
    else desc.hidden = true;
    media.desc = desc;
    if ((text || media.link) && body.parentElement) body.parentElement.dataset.mediaExtras = 'true';
  }
  return media;
}

/** A tab-like strip above a picture with its link (folio.link). */
/** @param {HTMLElement} body @param {CanvasNode} node @param {CardContext} ctx */
function renderMediaLink(body, node, ctx) {
  const url = safeUrl(string(node.folio?.link));
  if (!url) return null;
  const bar = element(body, 'a', 'folio-media-link');
  bar.href = url.href;
  bar.target = '_blank';
  bar.rel = 'noopener noreferrer';
  bar.title = url.href;
  bar.draggable = false;
  ctx.icon?.(bar, 'globe');
  const label = `${url.host}${url.pathname === '/' ? '' : url.pathname}${url.search}`.replace(/^www\./, '');
  element(bar, 'span', 'folio-media-link-text', label);
  // The first press selects the card; a press on a selected card follows the link.
  let armed = false;
  bar.addEventListener('pointerdown', () => { armed = Boolean(ctx.selected); });
  bar.addEventListener('click', (event) => {
    if (!armed) event.preventDefault();
    armed = false;
  });
  bar.addEventListener('dblclick', (event) => event.stopPropagation());
  return bar;
}

/** @param {HTMLElement} body @param {CanvasNode} node */
function renderLink(body, node) {
  const raw = string(node.url);
  const url = safeUrl(raw);
  if (!url) {
    element(body, 'div', 'folio-card-muted', raw || '未指定链接');
    return;
  }
  element(body, 'div', 'folio-link-domain', url.hostname);
  const link = control(element(body, 'a', 'folio-link-title',
    string(node.title) || url.hostname));
  link.href = url.href;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  const address = `${url.pathname}${url.search}${url.hash}`;
  if (address !== '/') element(body, 'div', 'folio-card-muted folio-link-path', address);
  const description = string(node.description);
  if (description) element(body, 'p', 'folio-link-description', description);
}

/** @param {HTMLElement} card @param {HTMLElement} body @param {CanvasNode} node @param {CardContext} ctx @param {string} kind */
function renderGroup(card, body, node, ctx, kind) {
  const title = element(body, 'div', 'folio-group-title');
  const label = string(node.label) || (ctx.selected ? LABELS[kind] : '');
  element(title, 'span', 'folio-group-label', label);
  title.classList.toggle('is-unlabelled', !label);
  if (node.background) {
    const resource = ctx.app?.vault?.getAbstractFileByPath?.(node.background);
    const path = isVaultFile(resource) && ctx.app?.vault?.getResourcePath?.(resource);
    if (path) {
      card.style.backgroundImage = `url(${JSON.stringify(path)})`;
      card.style.backgroundSize = node.backgroundStyle === 'cover' ? 'cover' : node.backgroundStyle === 'repeat' ? 'auto' : 'contain';
      card.style.backgroundRepeat = node.backgroundStyle === 'repeat' ? 'repeat' : 'no-repeat';
    }
  }
  return title;
}

/** @param {HTMLElement} body @param {CanvasNode} node @param {CardContext} ctx @param {string} kind */
function renderText(body, node, ctx, kind) {
  const source = string(node.text);
  if (kind !== 'text' || node.folio?.markdown === true) {
    body.classList.add('folio-card-markdown');
    markdown(body, source, ctx);
  } else {
    body.textContent = source;
  }
  if (!source) body.dataset.placeholder = '双击编辑';
  return body;
}

function topicId() {
  return (typeof crypto === 'object' && crypto.randomUUID?.().replaceAll('-', '').slice(0, 16))
    || `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

/** @param {string} text @param {MindmapTopic["side"]} [side] @returns {MindmapTopic} */
function newTopic(text, side) {
  return { id: topicId(), text, children: [], ...(side ? { side } : {}) };
}

/** @returns {MindmapFields} */
function newMindmapFields() {
  const root = newTopic('中心主题');
  /** @type {MindmapData} */
  const mm = { root, layout: 'right', theme: 'classic', size: 'normal', align: false };
  const { bounds } = layoutMindmap(mm);
  const ox = Math.ceil(14 - bounds.left);
  const oy = Math.ceil(14 - bounds.top);
  return {
    type: 'text', text: root.text, width: Math.ceil(bounds.right + ox + 14), height: Math.ceil(bounds.bottom + oy + 14),
    folio: { kind: 'mindmap', mm, ox, oy },
  };
}

/**
 * A mind map from text: the first line is the central topic; the lines after it are its branches,
 * nested by indentation, list markers dropped.
 */
/** @param {string} text @returns {MindmapFields} */
function mindmapFromOutline(text) {
  const lines = String(text).split(/\r?\n/).filter((line) => line.trim()).map((line) => ({
    depth: /** @type {RegExpMatchArray} */ (line.replace(/\t/g, '  ').match(/^ */))[0].length,
    text: topicLines(line)[0] || line.trim(),
  }));
  const root = newTopic((lines.shift()?.text || '中心主题').replace(/^#+\s*/, ''));
  const stack = [{ depth: -1, topic: root }];
  for (const line of lines) {
    while (stack.length > 1 && /** @type {typeof stack[number]} */ (stack.at(-1)).depth >= line.depth) stack.pop();
    const topic = newTopic(line.text);
    /** @type {typeof stack[number]} */ (stack.at(-1)).topic.children.push(topic);
    stack.push({ depth: line.depth, topic });
  }
  /** @type {MindmapData} */
  const mm = { root, layout: 'right', theme: 'classic', size: 'normal', align: false };
  const { bounds } = layoutMindmap(mm);
  const ox = Math.ceil(14 - bounds.left);
  const oy = Math.ceil(14 - bounds.top);
  return {
    type: 'text', text: root.text, width: Math.ceil(bounds.right + ox + 14), height: Math.ceil(bounds.bottom + oy + 14),
    folio: { kind: 'mindmap', mm, ox, oy },
  };
}

/** @param {FolioNodeData|undefined} folio @returns {MindmapData | null} */
function readMindmap(folio) {
  if (!plainObject(folio?.mm) || !plainObject(folio.mm.root)) return null;
  /** @type {[MindmapTopic, number][]} */
  const pending = [[folio.mm.root, 0]];
  const ids = new Set();
  while (pending.length) {
    const [topic, depth] = /** @type {[MindmapTopic, number]} */ (pending.pop());
    if (!plainObject(topic) || typeof topic.id !== 'string' || !topic.id || ids.has(topic.id)
      || typeof topic.text !== 'string' || !Array.isArray(topic.children) || depth > 200) return null;
    ids.add(topic.id);
    for (const child of topic.children) pending.push([child, depth + 1]);
  }
  return folio.mm;
}

/** @param {MindmapTopic} root @param {string} id @param {(topic:MindmapTopic)=>MindmapTopic|null} change @returns {MindmapTopic | null} */
function updateTree(root, id, change) {
  if (root.id === id) return change(root);
  /** @type {MindmapTopic[]} */
  const children = [];
  let changed = false;
  for (const child of root.children) {
    const next = updateTree(child, id, change);
    if (next !== child) changed = true;
    if (next) children.push(next);
  }
  return changed ? { ...root, children } : root;
}

/** @param {Partial<MindmapTopic>} topic @param {number} index @returns {"left" | "right"} */
function rootSide(topic, index) {
  return topic.side === 'left' || topic.side === 'right' ? topic.side : index % 2 ? 'left' : 'right';
}

/** @param {MindmapTopic} root @param {string} id @returns {TopicMatch | null} */
function findTopic(root, id) {
  /** @type {TopicMatch[]} */
  const pending = [{ topic: root, parent: null, index: -1 }];
  while (pending.length) {
    const current = /** @type {TopicMatch} */ (pending.pop());
    if (current.topic.id === id) return current;
    for (const [index, topic] of current.topic.children.entries()) pending.push({ topic, parent: current.topic, index });
  }
  return null;
}

/** @param {MindmapData} mm @param {string} id @param {string} destination */
function topicMove(mm, id, destination) {
  const source = findTopic(mm.root, id);
  if (!source?.parent || source.parent.id === destination || findTopic(source.topic, destination)) return mm;
  if (!findTopic(mm.root, destination)) return mm;
  const withoutSource = updateTree(mm.root, id, () => null);
  if (!withoutSource) return mm;
  const root = updateTree(withoutSource, destination, (target) => ({
    ...target, collapsed: false, children: [...target.children, source.topic],
  }));
  if (!root) return mm;
  return readMindmap({ mm: { ...mm, root } }) || mm;
}

/** @param {MindmapData} mm @param {string} id @param {string} action @param {TopicValue} [value] @returns {MindmapData} */
function topicChange(mm, id, action, value) {
  if (action === 'delete' && mm.root.id === id) return mm;
  const summary = summaryOfTopic(mm, id);
  if (summary && (action === 'delete' || action === 'sibling')) return action === 'delete' ? summaryTopicChange(mm, summary, action, value) : mm;
  // A summary's topic and its subtopics change as a little tree of their own.
  const holder = summary || (!findTopic(mm.root, id) && locateTopic(mm, id)?.summary);
  if (holder) {
    const tree = summaryTree(holder);
    if (!tree || action === 'move') return summary ? summaryTopicChange(mm, summary, action, value) : mm;
    const inner = topicChange({ root: tree, layout: 'right' }, id, action, value);
    return inner.root === tree ? mm : extraChange(mm, 'summaries', holder.id, { topic: inner.root });
  }
  if (action === 'move') {
    if (typeof value !== 'string') return mm;
    const moved = topicMove(mm, id, value);
    return moved === mm ? mm : pruneExtras(moved, new Set(), mm);
  }
  if (action === 'sibling') {
    if (typeof value !== 'string') return mm;
    const match = findTopic(mm.root, id);
    if (!match) return mm;
    if (!match.parent) return topicChange(mm, id, 'add', value);
    const side = mm.layout === 'both' && match.parent.id === mm.root.id ? rootSide(match.topic, match.index) : undefined;
    const children = [...match.parent.children];
    children.splice(match.index + 1, 0, newTopic(value, side));
    const root = updateTree(mm.root, match.parent.id, (parent) => ({ ...parent, children }));
    return root ? { ...mm, root } : mm;
  }
  /** @type {Set<string>} */
  const removed = new Set();
  const root = updateTree(mm.root, id, (topic) => {
    if (action === 'text' && typeof value === 'string') return topic.text === value ? topic : { ...topic, text: value };
    if (action === 'style') return { ...topic, style: { ...topic.style, .../** @type {MindmapTopicStyle} */ (value) } };
    if (action === 'branchColor' && (value === undefined || typeof value === 'string')) return { ...topic, branchColor: value || undefined };
    if (action === 'collapse') return { ...topic, collapsed: !topic.collapsed };
    if (action === 'add' && typeof value === 'string') {
      const side = mm.layout === 'both' && id === mm.root.id ? rootSide({}, topic.children.length) : undefined;
      return { ...topic, collapsed: false, children: [...topic.children, newTopic(value, side)] };
    }
    if (action === 'delete') {
      const pending = [topic];
      while (pending.length) {
        const next = /** @type {MindmapTopic} */ (pending.pop());
        removed.add(next.id);
        pending.push(...next.children);
      }
      return null;
    }
    return topic;
  });
  if (!root || root === mm.root) return mm;
  const next = { ...mm, root };
  // A valid branch can become too deep when attached to another tree.
  if (action === 'add' && !readMindmap({ mm: next })) return mm;
  return removed.size ? pruneExtras(next, removed, mm) : next;
}

// ── Boundaries (外框) and summaries (概要) ─────────────────────────
// Stored as { id, parent, from, to } over a run of sibling topics, where
// parent '' stands for the whole map (a run of just the central topic). A summary also has a
// topic of its own; a boundary may have a label, a dash ('solid' or 'dashed') and a fill ('none').

const WHOLE_MAP = '';
/** @type {ExtraField[]} */
const EXTRA_FIELDS = ['summaries', 'boundaries'];
// The board's own clipboard type: cards copied on a Folio board.
const CANVAS_CLIPBOARD = 'application/x-folio-canvas';

/** @param {MindmapExtra} entry */
function validExtra(entry) {
  return plainObject(entry) && typeof entry.id === 'string' && typeof entry.parent === 'string'
    && typeof entry.from === 'string' && typeof entry.to === 'string';
}

/** @param {MindmapExtra} entry @returns {entry is MindmapSummary} */
function validSummary(entry) {
  return validExtra(entry) && plainObject(entry.topic) && typeof entry.topic.id === 'string' && !!entry.topic.id
    && typeof entry.topic.text === 'string';
}

/** @param {MindmapData} mm @param {string} id */
function summaryOfTopic(mm, id) {
  return Array.isArray(mm.summaries) ? mm.summaries.find(/** @returns {entry is MindmapSummary} */ (entry) => validSummary(entry) && entry.topic.id === id) : undefined;
}

/** A summary's own topic when it and everything under it can be read (it can have subtopics). */
/** @param {MindmapExtra} entry */
function summaryTree(entry) {
  if (!validSummary(entry)) return null;
  /** @type {[MindmapTopic, number][]} */
  const pending = [[entry.topic, 0]];
  const ids = new Set();
  while (pending.length) {
    const [topic, depth] = /** @type {[MindmapTopic, number]} */ (pending.pop());
    if (!plainObject(topic) || typeof topic.id !== 'string' || !topic.id || ids.has(topic.id)
      || typeof topic.text !== 'string' || !Array.isArray(topic.children) || depth > 200) return null;
    ids.add(topic.id);
    for (const child of topic.children) pending.push([child, depth + 1]);
  }
  return entry.topic;
}

/** Where a topic is: in the map's tree, or under a summary (then `summary` names that summary). */
/** @param {MindmapData} mm @param {string} id @returns {TopicMatch | null} */
function locateTopic(mm, id) {
  const found = findTopic(mm.root, id);
  if (found) return found;
  for (const entry of Array.isArray(mm.summaries) ? mm.summaries : []) {
    const tree = summaryTree(entry);
    const match = tree && findTopic(tree, id);
    if (match && validSummary(entry)) return { ...match, summary: entry };
  }
  return null;
}

/** The topics from the root down to a topic of the tree. */
/** @param {MindmapTopic} root @param {string} id */
function topicPath(root, id) {
  /** @type {MindmapTopic[]} */
  const trail = [];
  /** @param {MindmapTopic} topic @returns {boolean} */
  const walk = (topic) => {
    trail.push(topic);
    if (topic.id === id) return true;
    for (const child of topic.children) if (walk(child)) return true;
    trail.pop();
    return false;
  };
  return walk(root) ? trail : null;
}

/** Text pasted onto a topic: one topic per line, without blank lines or list markers. */
/** @param {string} text */
function topicLines(text) {
  return String(text).split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:[-*+•]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)/, '').trim())
    .filter((line) => line.length > 0);
}

/** A branch as a Markdown outline (the plain text of copied topics). */
/** @param {MindmapTopic} topic @param {number} [depth] @returns {string[]} */
function topicOutline(topic, depth = 0) {
  return [`${'  '.repeat(depth)}- ${topic.text.replace(/\s*\n\s*/g, ' ')}`, ...topic.children.flatMap((child) => topicOutline(child, depth + 1))];
}

/** The picked topics without those inside another picked one's branch. */
/** @param {MindmapData} mm @param {string[]} ids */
function outermostTopics(mm, ids) {
  const present = ids.map(id => findTopic(mm.root, id)?.topic).filter(topic => topic !== undefined);
  return present.filter(topic => !present.some(other => other !== topic && findTopic(other, topic.id)));
}

/** The sibling run of an entry: its parent's children from `from` to `to`, or null when gone. */
/** @param {MindmapData} mm @param {MindmapExtra} entry */
function extraRun(mm, entry) {
  if (!validExtra(entry)) return null;
  const parent = entry.parent === WHOLE_MAP ? { id: WHOLE_MAP, children: [mm.root] } : findTopic(mm.root, entry.parent)?.topic;
  if (!parent) return null;
  const a = parent.children.findIndex((child) => child.id === entry.from);
  const b = parent.children.findIndex((child) => child.id === entry.to);
  const found = [a, b].filter((index) => index >= 0);
  if (found.length === 0) return null;
  const lo = Math.min(...found);
  const hi = Math.max(...found);
  return { parent, lo, hi, topics: parent.children.slice(lo, hi + 1) };
}

/**
 * Drop entries whose run is gone and re-anchor the rest on their run's ends. Entries Folio cannot
 * read are kept as they are, unless they name a topic in `removed`.
 */
/** @param {MindmapData} mm @param {Set<string>} [removed] @param {MindmapData | null} [before] */
function pruneExtras(mm, removed = new Set(), before = null) {
  if (!EXTRA_FIELDS.some((field) => Array.isArray(mm[field]))) return mm;
  const next = { ...mm };
  for (const field of EXTRA_FIELDS) {
    if (!Array.isArray(mm[field])) continue;
    const kept = [];
    for (const entry of mm[field]) {
      if (!validExtra(entry)) {
        if (!plainObject(entry) || !['parent', 'from', 'to'].some((key) => typeof entry[key] === 'string' && removed.has(entry[key]))) kept.push(entry);
        continue;
      }
      // A run that lost its first or last topic keeps the topics of it that are still there.
      const old = before && extraRun(before, entry);
      const parent = entry.parent === WHOLE_MAP ? { children: [mm.root] } : findTopic(mm.root, entry.parent)?.topic;
      const survivors = old && parent ? old.topics.filter((topic) => parent.children.some((child) => child.id === topic.id)) : [];
      const run = survivors.length ? { topics: survivors } : extraRun(mm, entry);
      if (!run) continue;
      const from = run.topics[0].id;
      const to = /** @type {MindmapTopic} */ (run.topics.at(-1)).id;
      kept.push(entry.from === from && entry.to === to ? entry : { ...entry, from, to });
    }
    next[field] = kept;
  }
  return next;
}

/**
 * Add a boundary or a summary around one topic, or around several: then the run is the stretch of
 * siblings (under the topics' closest common parent) that holds them all. Returns { mm, id } (id:
 * the entry's, or the summary topic's).
 */
/** @param {MindmapData} mm @param {string|string[]} ids @param {string} kind */
function addExtra(mm, ids, kind) {
  const existing = kind === 'summary' ? mm.summaries : mm.boundaries;
  if (existing !== undefined && !Array.isArray(existing)) return null;
  const paths = /** @type {MindmapTopic[][]} */ ((Array.isArray(ids) ? ids : [ids]).map((id) => topicPath(mm.root, id)).filter(Boolean));
  if (!paths.length) return null;
  let shared = 0;
  while (paths.every((path) => path.length > shared + 1 && path[shared + 1].id === paths[0][shared + 1].id)) shared += 1;
  // paths[*][shared] is the closest topic they all sit under (or are).
  let parent = paths[0][shared - 1] || null;
  let from = paths[0][shared];
  let to = from;
  if (!paths.some((path) => path.length === shared + 1)) {
    parent = paths[0][shared];
    const children = parent.children;
    const indices = paths.map((path) => children.indexOf(path[shared + 1]));
    let lo = Math.min(...indices), hi = Math.max(...indices);
    // Beside the central topic of a two-sided map a run keeps to one side.
    if (mm.layout === 'both' && parent.id === mm.root.id) {
      const side = rootSide(children[lo], lo);
      for (let i = lo; i <= hi; i++) if (rootSide(children[i], i) !== side) { lo = hi = indices[0]; break; }
    }
    from = children[lo];
    to = children[hi];
  }
  /** @type {MindmapExtra & {topic?:MindmapTopic}} */
  const entry = { id: topicId(), parent: parent ? parent.id : WHOLE_MAP, from: from.id, to: to.id };
  if (kind === 'summary') {
    entry.topic = newTopic('概要');
    return { mm: { ...mm, summaries: [...(mm.summaries || []), /** @type {MindmapSummary} */ (entry)] }, id: /** @type {MindmapTopic} */ (entry.topic).id };
  }
  return { mm: { ...mm, boundaries: [...(mm.boundaries || []), entry] }, id: entry.id };
}

/** Change one boundary or summary: 'grow-start', 'grow-end', 'shrink-start', 'shrink-end', 'delete', or fields. */
/** @param {MindmapData} mm @param {ExtraField} field @param {string} id @param {ExtraEdit} change */
function extraChange(mm, field, id, change) {
  const list = Array.isArray(mm[field]) ? mm[field] : [];
  const index = list.findIndex((entry) => validExtra(entry) && entry.id === id);
  if (index < 0) return mm;
  const entry = list[index];
  /** @type {MindmapExtra | null} */
  let next = entry;
  if (change === 'delete') next = null;
  else if (typeof change === 'string') {
    const run = extraRun(mm, entry);
    if (!run) return mm;
    let { lo, hi } = run;
    if (change === 'grow-start') lo -= 1;
    if (change === 'grow-end') hi += 1;
    if (change === 'shrink-start') lo += 1;
    if (change === 'shrink-end') hi -= 1;
    const children = run.parent.children;
    if (lo < 0 || hi >= children.length || lo > hi) return mm;
    // A run beside the central topic of a two-sided map stays on one side.
    if (mm.layout === 'both' && run.parent.id === mm.root.id) {
      const side = rootSide(children[lo], lo);
      for (let i = lo; i <= hi; i++) if (rootSide(children[i], i) !== side) return mm;
    }
    next = { ...entry, from: children[lo].id, to: children[hi].id };
  } else {
    next = { ...entry, ...change };
    for (const [key, value] of Object.entries(change)) if (value === undefined) delete next[key];
  }
  const entries = list.flatMap((item, i) => i === index ? (next ? [next] : []) : [item]);
  const result = { ...mm, [field]: entries };
  if (!entries.length) delete result[field];
  return result;
}

/** @param {MindmapData} mm @param {MindmapSummary} summary @param {string} action @param {TopicValue} [value] */
function summaryTopicChange(mm, summary, action, value) {
  if (action === 'delete') return extraChange(mm, 'summaries', summary.id, 'delete');
  const topic = summary.topic;
  let changed = topic;
  if (action === 'text' && typeof value === 'string' && topic.text !== value) changed = { ...topic, text: value };
  if (action === 'style') changed = { ...topic, style: { ...topic.style, .../** @type {MindmapTopicStyle} */ (value) } };
  if (changed === topic) return mm;
  return extraChange(mm, 'summaries', summary.id, { topic: changed });
}

/** Every topic id in a subtree. */
/** @param {MindmapTopic} topic @param {Set<string>} [ids] */
function subtreeIds(topic, ids = new Set()) {
  const pending = [topic];
  while (pending.length) {
    const next = /** @type {MindmapTopic} */ (pending.pop());
    ids.add(next.id);
    pending.push(...next.children);
  }
  return ids;
}

/**
 * Take a topic and its branch out of a map. Returns { mm, topic, extras }: the map without it,
 * the branch (as a new central topic), and the boundaries and summaries that lay inside it.
 */
/** @param {MindmapData} mm @param {string} id */
function extractTopic(mm, id) {
  const match = findTopic(mm.root, id);
  if (!match?.parent) return null;
  const inside = subtreeIds(match.topic);
  /** @type {Extras} */
  const extras = {};
  const root = updateTree(mm.root, id, () => null);
  if (!root) return null;
  const rest = { ...mm, root };
  for (const field of EXTRA_FIELDS) {
    if (!Array.isArray(mm[field])) continue;
    const moved = mm[field].filter((entry) => validExtra(entry) && entry.parent !== WHOLE_MAP && inside.has(entry.parent));
    if (moved.length) extras[field] = moved;
    rest[field] = mm[field].filter((entry) => !moved.includes(entry));
  }
  const { side, ...topic } = match.topic;
  return { mm: pruneExtras(rest, inside, mm), topic, extras };
}

/** Give a branch fresh ids where they clash with a map's, and follow them in its extras. */
/** @param {MindmapData} mm @param {MindmapTopic} topic @param {Extras} extras */
function freshBranch(mm, topic, extras) {
  const taken = subtreeIds(mm.root);
  for (const entry of Array.isArray(mm.summaries) ? mm.summaries : []) {
    const tree = summaryTree(entry);
    if (tree) subtreeIds(tree, taken);
    else if (validSummary(entry)) taken.add(entry.topic.id);
  }
  /** @type {Map<string,string>} */
  const renamed = new Map();
  /** @param {MindmapTopic} item @returns {MindmapTopic} */
  const copy = (item) => {
    const id = taken.has(item.id) || renamed.has(item.id) ? topicId() : item.id;
    if (id !== item.id) renamed.set(item.id, id);
    return { ...item, id, children: item.children.map(copy) };
  };
  const branch = copy(topic);
  if (!renamed.size) return { topic: branch, extras };
  /** @param {string} value */
  const map = (value) => renamed.get(value) ?? value;
  /** @type {Extras} */
  const moved = {};
  for (const field of EXTRA_FIELDS) {
    if (extras[field]) moved[field] = extras[field].map((entry) => ({
      ...entry, parent: map(entry.parent), from: map(entry.from), to: map(entry.to),
    }));
  }
  return { topic: branch, extras: moved };
}

/** Attach a branch (from extractTopic) under a topic of another map. */
/** @param {MindmapData} mm @param {string} targetId @param {MindmapTopic} topic @param {Extras} [extras] */
function graftTopic(mm, targetId, topic, extras = {}) {
  if (!findTopic(mm.root, targetId)) return null;
  // Never replace opaque extension data with a new list or discard incoming extras.
  if (EXTRA_FIELDS.some(field => extras[field]?.length && mm[field] !== undefined && !Array.isArray(mm[field]))) return null;
  const fresh = freshBranch(mm, topic, extras);
  const root = updateTree(mm.root, targetId, (target) => {
    const side = mm.layout === 'both' && target.id === mm.root.id ? rootSide({}, target.children.length) : undefined;
    return { ...target, collapsed: false, children: [...target.children, { ...fresh.topic, ...(side ? { side } : {}) }] };
  });
  if (!root) return null;
  const next = readMindmap({ mm: { ...mm, root } });
  if (!next) return null;
  for (const field of EXTRA_FIELDS) {
    if (fresh.extras[field]?.length) next[field] = [...(mm[field] || []), ...fresh.extras[field]];
  }
  return next;
}

/** A new mind map card around a branch, in the look of the map it came from. */
/** @param {MindmapTopic} topic @param {MindmapData} base @param {Extras} [extras] @returns {MindmapFields} */
function mindmapFromTopic(topic, base, extras = {}) {
  /** @type {MindmapData} */
  const mm = { root: topic, layout: base.layout || 'right', theme: base.theme || 'classic', size: base.size || 'normal', align: !!base.align };
  for (const key of ['line', 'branchColor']) if (base[key] !== undefined) mm[key] = base[key];
  for (const field of EXTRA_FIELDS) if (extras[field]?.length) mm[field] = extras[field];
  const { bounds } = layoutMindmap(mm);
  const ox = Math.ceil(14 - bounds.left);
  const oy = Math.ceil(14 - bounds.top);
  return {
    type: 'text', text: topic.text, width: Math.ceil(bounds.right + ox + 14), height: Math.ceil(bounds.bottom + oy + 14),
    folio: { kind: 'mindmap', mm, ox, oy },
  };
}

/** @param {KeyboardEvent} event */
function mapKeyboardAction(event) {
  if (event.isComposing || event.keyCode === 229 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return '';
  const key = event.key;
  if (key === 'Tab') return 'add';
  if (key === 'Enter') return 'sibling';
  if (key === 'Delete' || key === 'Backspace') return 'delete';
  if (key === 'F2') return 'edit';
  if (key === 'F10') return 'actions';
  if (key === 'Escape') return 'board';
  return ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(key) ? key : '';
}

/** @param {TopicRects} topicRects @param {string} id @param {string} direction */
function nextVisibleTopic(topicRects, id, direction) {
  const origin = topicRects.get(id);
  if (!origin) return null;
  const horizontal = direction === 'ArrowLeft' || direction === 'ArrowRight';
  const sign = direction === 'ArrowLeft' || direction === 'ArrowUp' ? -1 : 1;
  /** @param {Rect} box */
  const center = (box) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
  const start = center(origin);
  /** @type {string|null} */
  let closest = null;
  let bestScore = Infinity;
  for (const [other, rect] of topicRects) {
    const target = center(rect);
    const dx = target.x - start.x;
    const dy = target.y - start.y;
    const primary = sign * (horizontal ? dx : dy);
    if (primary < 1) continue;
    const across = horizontal ? dy : dx;
    const score = Math.hypot(primary, across * 2.5);
    if (score < bestScore) {
      closest = other;
      bestScore = score;
    }
  }
  return closest;
}

/** @param {MindmapTopic} topic @param {number} scale @param {boolean} root @param {number} [base] */
function topicSize(topic, scale, root, base = root ? 18 : 14) {
  const requested = topic.style?.fontSize;
  const fontSize = (typeof requested === 'number' && Number.isFinite(requested) && requested >= 8 && requested <= 72 ? requested : base) * scale;
  const maxUnits = root ? 19 : 22;
  let measured = 0;
  let lineCount = 0;
  for (const line of topic.text.split('\n')) {
    const units = Array.from(line).reduce((sum, char) => sum + (/^[\u0020-\u024f]$/.test(char) ? 0.59 : 1), 0);
    measured = Math.max(measured, Math.min(units, maxUnits));
    lineCount += Math.max(1, Math.ceil(units / maxUnits));
  }
  return {
    fontSize,
    width: Math.ceil(Math.max(root ? 104 : 96, measured * fontSize + 38)),
    height: Math.ceil(Math.max(root ? 42 : 31, lineCount * fontSize * 1.42 + 12)),
  };
}

/** @param {MindmapData} mm */
function layoutMindmap(mm) {
  const layout = mm.layout && ['left', 'both', 'down', 'up', 'list', 'timeline'].includes(mm.layout) ? mm.layout : 'right';
  const timeline = layout === 'timeline';
  const vertical = layout === 'down' || layout === 'up' || timeline;
  const scale = mm.size === 'compact' ? 0.85 : mm.size === 'large' ? 1.22 : 1;
  const gap = (layout === 'timeline' ? 78 : 58) * scale;
  const spread = 13 * scale;
  /** @type {number[]} */
  const levels = [];
  /** @type {TopicBox[]} */
  const rects = [];
  /** @param {MindmapTopic} topic @param {TopicBox|null} parent @param {number} depth @param {number} branch @returns {TopicBox} */
  const make = (topic, parent, depth, branch) => {
    /** @type {TopicBox} */
    const box = { topic, parent, depth, branch, x: 0, y: 0, span: 0, children: [], ...topicSize(topic, scale, depth === 0, mapLook(mm, depth).size) };
    rects.push(box);
    const cross = vertical ? box.width : box.height;
    levels[depth] = Math.max(levels[depth] || 0, vertical ? box.height : box.width);
    box.children = topic.collapsed ? [] : topic.children.map((child, i) => make(child, box, depth + 1, depth ? branch : i));
    box.span = Math.max(cross, box.children.reduce((sum, child) => sum + child.span + spread, -spread));
    return box;
  };
  const root = make(mm.root, null, 0, 0);
  root.x = -root.width / 2;
  root.y = -root.height / 2;

  /** @param {TopicBox[]} children @param {number} center @param {string} side */
  const placeBranch = (children, center, side) => {
    const total = children.reduce((sum, child) => sum + child.span + spread, -spread);
    let position = center - total / 2;
    for (const child of children) {
      const axisCenter = position + child.span / 2;
      const parent = /** @type {TopicBox} */ (child.parent);
      if (vertical) {
        child.x = axisCenter - child.width / 2;
        const extent = mm.align && !parent.summary ? levels[parent.depth] : parent.height;
        child.y = side === 'up' ? parent.y + parent.height - extent - gap - child.height : parent.y + extent + gap;
      } else {
        const extent = mm.align && !parent.summary ? levels[parent.depth] : parent.width;
        child.x = side === 'left' ? parent.x + parent.width - extent - gap - child.width : parent.x + extent + gap;
        child.y = axisCenter - child.height / 2;
      }
      placeBranch(child.children, axisCenter, side);
      position += child.span + spread;
    }
  };

  if (timeline) {
    let x = root.x + root.width + gap;
    for (const [i, child] of root.children.entries()) {
      const isAbove = i % 2 === 0;
      const center = x + child.span / 2;
      child.x = center - child.width / 2;
      child.y = isAbove ? -34 * scale - child.height : 34 * scale;
      placeBranch(child.children, center, isAbove ? 'up' : 'down');
      x += child.span + spread * 2;
    }
  } else if (layout === 'list') {
    let y = root.y + root.height + spread;
    for (const child of rects.slice(1)) {
      child.x = root.x + child.depth * 28;
      child.y = y;
      y += child.height + spread;
    }
  } else if (layout === 'both') {
    /** @type {TopicBox[]} */
    const left = [];
    /** @type {TopicBox[]} */
    const right = [];
    root.children.forEach((box, i) => (rootSide(box.topic, i) === 'left' ? left : right).push(box));
    placeBranch(left, 0, 'left');
    placeBranch(right, 0, 'right');
  } else if (layout === 'left' || layout === 'down' || layout === 'up') {
    placeBranch(root.children, 0, layout);
  } else {
    placeBranch(root.children, 0, 'right');
  }

  // A summary's own subtopics grow out past it, on its side, like the topics one level below its run.
  /** @param {TopicBox} box @param {string} side */
  const growSummary = (box, side) => {
    if (!box.summary || !box.first) return;
    const tree = summaryTree(box.summary);
    if (!tree || tree.collapsed || !tree.children.length) return;
    const across = side === 'left' || side === 'right' ? 'right' : 'down';
    const depth = Math.max(2, box.first.depth + 1);
    box.children = tree.children.map((child) => make(child, box, depth, box.branch));
    /** @param {TopicBox} item */
    const mark = (item) => { item.via = across; item.children.forEach(mark); };
    box.children.forEach(mark);
    placeBranch(box.children, across === 'right' ? box.y + box.height / 2 : box.x + box.width / 2, side);
  };
  const extras = layoutExtras(mm, rects, layout, scale, growSummary);
  const bounds = { left: root.x, top: root.y, right: root.x + root.width, bottom: root.y + root.height };
  for (const box of [...rects, ...extras.boundaries, ...extras.summaries.map((item) => item.box)]) {
    bounds.left = Math.min(bounds.left, box.x);
    bounds.top = Math.min(bounds.top, box.y);
    bounds.right = Math.max(bounds.right, box.x + box.width);
    bounds.bottom = Math.max(bounds.bottom, box.y + box.height);
  }
  return { rects, bounds, direction: layout, extras };
}

/** Where boundaries and summaries go: around (or beside) their run's visible branches. */
/** @param {MindmapData} mm @param {TopicBox[]} rects @param {string} layout @param {number} scale @param {(box:TopicBox,side:string)=>void} growSummary */
function layoutExtras(mm, rects, layout, scale, growSummary) {
  /** @type {LayoutExtras} */
  const extras = { boundaries: [], summaries: [] };
  if (!EXTRA_FIELDS.some((field) => Array.isArray(mm[field]))) return extras;
  const byId = new Map(rects.map((box) => [box.topic.id, box]));
  /** @param {MindmapExtra} entry */
  const around = (entry) => {
    const run = extraRun(mm, entry);
    const first = run && byId.get(run.topics[0].id);
    if (!first) return null;
    const area = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity, first };
    /** @param {TopicBox} box */
    const visit = (box) => {
      area.left = Math.min(area.left, box.x);
      area.top = Math.min(area.top, box.y);
      area.right = Math.max(area.right, box.x + box.width);
      area.bottom = Math.max(area.bottom, box.y + box.height);
      box.children.forEach(visit);
    };
    for (const topic of run.topics) {
      const box = byId.get(topic.id);
      if (box) visit(box);
    }
    return area;
  };
  const pad = 8 * scale;
  for (const entry of Array.isArray(mm.boundaries) ? mm.boundaries : []) {
    const area = around(entry);
    if (!area) continue;
    const tab = typeof entry.label === 'string' && entry.label.trim() ? Math.round(20 * scale) : 0;
    extras.boundaries.push({
      entry, first: area.first, tab,
      x: area.left - pad, y: area.top - pad - tab, width: area.right - area.left + pad * 2, height: area.bottom - area.top + pad * 2 + tab,
    });
  }
  const gap = 8 * scale;
  const depth = 14 * scale;
  for (const entry of Array.isArray(mm.summaries) ? mm.summaries : []) {
    if (!validSummary(entry) || byId.has(entry.topic.id)) continue;
    const area = around(entry);
    if (!area) continue;
    const first = area.first;
    const side = layout === 'down' || layout === 'up' || layout === 'left' ? layout
      : layout === 'timeline' ? (first.y < 0 ? 'up' : 'down')
      : layout === 'both' && first.x + first.width / 2 < 0 ? 'left' : 'right';
    const size = topicSize(entry.topic, scale, false, mapLook(mm, 2).size);
    /** @type {TopicBox} */
    const box = { topic: entry.topic, x: 0, y: 0, span: 0, parent: null, depth: 1, branch: first.branch, children: [], summary: entry, first, side, ...size };
    let brace;
    if (side === 'right' || side === 'left') {
      const base = side === 'right' ? area.right + gap : area.left - gap;
      const tip = side === 'right' ? base + depth : base - depth;
      box.x = side === 'right' ? tip + gap : tip - gap - box.width;
      box.y = (area.top + area.bottom) / 2 - box.height / 2;
      brace = { vertical: false, base, tip, from: area.top, to: area.bottom };
    } else {
      const base = side === 'down' ? area.bottom + gap : area.top - gap;
      const tip = side === 'down' ? base + depth : base - depth;
      box.y = side === 'down' ? tip + gap : tip - gap - box.height;
      box.x = (area.left + area.right) / 2 - box.width / 2;
      brace = { vertical: true, base, tip, from: area.left, to: area.right };
    }
    extras.summaries.push({ entry, first, side, brace, box });
    growSummary?.(box, side);
  }
  return extras;
}

/** A curly brace from `from` to `to` along one edge, pointing out to `tip`. */
/** @param {Brace} options @param {Point} anchor */
function bracePath({ vertical, base, tip, from, to }, anchor) {
  const mid = (from + to) / 2;
  const bend = base + (tip - base) * 0.5;
  /** @param {number} along @param {number} across */
  const at = (along, across) => vertical ? `${along + anchor.x} ${across + anchor.y}` : `${across + anchor.x} ${along + anchor.y}`;
  return `M ${at(from, base)} C ${at(from, bend)} ${at(mid, base)} ${at(mid, tip)} C ${at(mid, base)} ${at(to, bend)} ${at(to, base)}`;
}

/** @param {CanvasNode} node @param {ReturnType<typeof layoutMindmap>} geometry */
function mapAnchor(node, geometry) {
  return {
    x: typeof node.folio?.ox === 'number' && Number.isFinite(node.folio.ox) ? node.folio.ox : Math.round(-geometry.bounds.left + 14),
    y: typeof node.folio?.oy === 'number' && Number.isFinite(node.folio.oy) ? node.folio.oy : Math.round(-geometry.bounds.top + 14),
  };
}

/** @param {CanvasNode} node @param {MindmapData} previous @param {MindmapData} next */
function mindmapPatch(node, previous, next) {
  const before = mapAnchor(node, layoutMindmap(previous));
  const { bounds } = layoutMindmap(next);
  const ox = Math.ceil(-bounds.left + 14);
  const oy = Math.ceil(-bounds.top + 14);
  return {
    x: node.x + before.x - ox, y: node.y + before.y - oy,
    width: Math.ceil(bounds.right + ox + 14), height: Math.ceil(bounds.bottom + oy + 14),
    folio: { ...node.folio, mm: next, ox, oy },
    ...(previous.root.text !== next.root.text ? { text: next.root.text } : {}),
  };
}

/** @param {TopicBox} box @param {string} direction @param {Point} anchor @param {string} [mode] */
function branchPath(box, direction, anchor, mode) {
  const from = /** @type {TopicBox} */ (box.parent);
  if (direction === 'timeline' && box.depth === 1) {
    const sx = from.x + from.width + anchor.x;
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
  const mx = (sx + tx) / 2;
  const my = (sy + ty) / 2;
  const start = `M ${sx} ${sy}`;
  if (mode === 'straight') return `${start} L ${tx} ${ty}`;
  if (direction === 'list') return `${start} V ${ty} H ${tx}`;
  if (mode === 'elbow') return vertical ? `${start} V ${my} H ${tx} V ${ty}` : `${start} H ${mx} V ${ty} H ${tx}`;
  if (mode === 'arc') return vertical ? `${start} Q ${sx} ${ty} ${tx} ${ty}` : `${start} Q ${tx} ${sy} ${tx} ${ty}`;
  if (mode === 'rounded' || mode === 'brace') {
    const r = Math.min(mode === 'brace' ? 14 : 7, Math.abs(tx - sx) / 4, Math.abs(ty - sy) / 3);
    const rx = Math.sign(tx - sx) * r;
    const ry = Math.sign(ty - sy) * r;
    return vertical
      ? `${start} V ${my - ry} Q ${sx} ${my} ${sx + rx} ${my} H ${tx - rx} Q ${tx} ${my} ${tx} ${my + ry} V ${ty}`
      : `${start} H ${mx - rx} Q ${mx} ${sy} ${mx} ${sy + ry} V ${ty - ry} Q ${mx} ${ty} ${mx + rx} ${ty} H ${tx}`;
  }
  return vertical ? `${start} C ${sx} ${my} ${tx} ${my} ${tx} ${ty}` : `${start} C ${mx} ${sy} ${mx} ${ty} ${tx} ${ty}`;
}

/** @param {TopicBox} box @param {MindmapData} mm */
function branchAppearance(box, mm) {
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

/** @param {HTMLElement} el @param {TopicBox} box @param {MindmapData} mm */
function topicAppearance(el, box, mm) {
  const look = mapLook(mm, box.summary ? 2 : box.depth);
  const branch = box.branchColor || GRAPHITE;
  const style = plainObject(box.topic.style) ? box.topic.style : {};
  const shape = style.shape && ['rect', 'rounded-sm', 'rounded', 'pill', 'underline'].includes(style.shape) ? style.shape : look.shape;
  el.dataset.level = box.depth === 0 && !box.summary ? 'root' : box.depth === 1 ? 'l1' : 'l2';
  el.dataset.shape = shape;
  // The theme's level look.
  /** @type {(width:number)=>string} */
  const lineWidth = (width) => shape === 'underline' ? `0 0 ${width}px` : `${width}px`;
  el.style.background = shape === 'underline' && look.shape !== 'underline' ? 'transparent' : mapFill(look.fill, branch);
  el.style.borderColor = shape === 'underline' || look.border ? (look.borderColor === 'branch' ? branch : look.borderColor) : 'transparent';
  el.style.borderWidth = shape === 'underline' || look.border ? lineWidth(look.borderWidth) : '0';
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
    if (el.style.borderWidth === '0px') el.style.borderWidth = lineWidth(1.5);
  }
  if (style.border === true && el.style.borderWidth === '0px') {
    el.style.borderWidth = lineWidth(1.5);
    if (el.style.borderColor === 'transparent') el.style.borderColor = branch;
  }
  el.classList.toggle('folio-topic-borderless', style.border === false);
  // Without a border the line keeps its width (so the topic keeps its size) and the stylesheet hides it.
  if (style.border === false) el.style.removeProperty('border-color');
  if (typeof style.borderWidth === 'number' && Number.isFinite(style.borderWidth) && style.borderWidth >= 0 && style.borderWidth <= 10) el.style.borderWidth = lineWidth(style.borderWidth);
  if (style.borderDash && style.border !== false) el.style.borderStyle = style.borderDash === 'solid' ? 'solid' : style.borderDash === 'dotted' ? 'dotted' : 'dashed';
  const color = safeColor(style.textColor);
  if (color) el.style.color = color;
  if (style.bold === true || style.bold === false) el.style.fontWeight = style.bold ? '700' : '400';
  el.classList.toggle('folio-topic-italic', !!style.italic);
  el.style.textDecoration = [style.underline && 'underline', style.strike && 'line-through'].filter(Boolean).join(' ');
}

const MAP_THEME_NAMES = ['经典', '鲜明', '蓝色', '商务', '柔和', '靛青', '轮廓', '天蓝', '极简', '单色', '藏蓝', '括线'];

/** @param {HTMLElement} parent @param {MindmapData["layout"]} layout @param {string} theme */
function mapExample(parent, layout, theme) {
  /** @type {MindmapData} */
  const mm = {
    layout, theme, size: 'compact',
    root: { id: 'example-root', text: '', children: [
      { id: 'example-left', text: '', children: [{ id: 'example-child', text: '', children: [] }] },
      { id: 'example-right', text: '', children: [] },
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
    const rx = { rect: 0, 'rounded-sm': 3, pill: box.height / 2 }[/** @type {"rect"|"rounded-sm"|"pill"} */ (look.shape)] ?? 8;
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

/** @param {HTMLElement} body @param {CanvasNode} node @param {MindmapData} mm @param {MapBindings} bindings */
function drawMindmap(body, node, mm, bindings) {
  body.classList.add('folio-mindmap');
  const geometry = layoutMindmap(mm);
  const anchor = mapAnchor(node, geometry);
  const sheet = svg(body, 'svg', { class: 'folio-mindmap-branches', 'aria-hidden': 'true' });
  /** @type {TopicRects} */
  const topicRects = new Map();
  /** @param {TopicBox} box */
  const place = (box) => {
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
    topic.setAttribute('aria-label', (summary ? '概要：' : '') + (box.topic.text || '空白主题'));
    topic.setAttribute('aria-keyshortcuts', 'Tab Enter Delete Backspace F2 F10 ArrowLeft ArrowRight ArrowUp ArrowDown Escape');
    topic.title = summary ? 'Tab 新建子主题 · F2 编辑概要 · Delete 删除概要 · 方向键导航'
      : box.parent ? 'Tab 新建子主题 · Enter 新建同级 · F2 编辑 · Delete 删除分支 · 方向键导航'
      : 'Tab 或 Enter 新建子主题 · F2 编辑 · 方向键导航';
    topicAppearance(topic, box, mm);
    const contents = element(topic, 'div', 'folio-map-topic-text', box.topic.text);
    /** @type {[number,number,boolean,boolean] | null} */
    let press;
    contents.addEventListener('pointerdown', (event) => {
      // Shift or ⌘ on a topic of the map being worked in picks more topics (not more cards).
      const adding = (event.shiftKey || event.metaKey || event.ctrlKey) && event.button === 0 && Boolean(bindings.canPick?.());
      if (adding) event.stopPropagation();
      press = [event.clientX, event.clientY, adding || bindings.boardOwnsPointer() || event.shiftKey || event.metaKey || event.ctrlKey, adding];
      if (box.parent && !press[2] && !event.altKey && event.button === 0 &&
          !/** @type {HTMLElement} */ (event.target).closest('textarea,input,[contenteditable]')) {
        bindings.drag(box.topic.id, event);
      }
    });
    contents.addEventListener('click', (event) => {
      if (press?.[3]) bindings.pick?.(box.topic.id);
      else if (!press?.[2] && (!press || Math.hypot(event.clientX - press[0], event.clientY - press[1]) < 4)) {
        bindings.select(box.topic.id, true);
      }
      press = null;
    });
    contents.addEventListener('dblclick', (event) => {
      event.stopPropagation();
      bindings.edit(box.topic, contents);
    });
    let toggle;
    if (box.topic.children?.length && (!box.summary || summaryTree(box.summary))) {
      toggle = button(topic, box.topic.collapsed ? '+' : '−', () => {
        bindings.change(box.topic.id, 'collapse');
      }, 'folio-map-toggle', box.topic.collapsed ? '展开分支' : '折叠分支');
      toggle.setAttribute('aria-expanded', String(!box.topic.collapsed));
      const { direction } = geometry;
      const parent = box.parent;
      toggle.dataset.side = summary ? box.side
        : box.via && parent ? (box.via === 'down' ? (box.y < parent.y ? 'up' : 'down') : (box.x < parent.x ? 'left' : 'right'))
        : direction === 'down' || direction === 'list' ? 'down'
        : direction === 'up' || direction === 'left' ? direction
        : direction === 'timeline' && parent ? (box.y < 0 ? 'up' : 'down')
        : direction === 'both' && (parent ? box.x < parent.x
          : box.topic.children.every((child, i) => rootSide(child, i) === 'left')) ? 'left' : 'right';
    }
    topicRects.set(box.topic.id, {
      x, y, width: box.width, height: box.height, topic: box.topic, contents, el: topic, toggle, summary: box.summary,
    });
  };
  const widths = mapTheme(mm).widths;
  for (const box of geometry.rects) {
    // A summary's subtopics take its colour (the colour of the run it sums up).
    if (box.parent?.summary && !box.parent.branchColor) box.parent.branchColor = box.parent.first?.branchColor || GRAPHITE;
    const { color, line } = branchAppearance(box, mm);
    if (box.parent) {
      svg(sheet, 'path', {
        d: branchPath(box, box.via || geometry.direction, anchor, line), fill: 'none', stroke: color,
        'stroke-width': box.depth === 1 ? widths[0] : widths[1], 'stroke-linejoin': 'round', 'vector-effect': 'non-scaling-stroke',
      });
    }
    place(box);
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
      label.title = '双击编辑外框标题';
      label.addEventListener('click', () => bindings.select(frame.first.topic.id, true));
      label.addEventListener('dblclick', (event) => {
        event.stopPropagation();
        bindings.editBoundary(entry.id, label);
      });
    }
  }
  for (const item of geometry.extras.summaries) {
    const color = item.first.branchColor || GRAPHITE;
    svg(sheet, 'path', {
      class: 'folio-map-summary-brace', d: bracePath(item.brace, anchor), fill: 'none', stroke: color,
      'stroke-width': 1.5, 'stroke-linecap': 'round', 'vector-effect': 'non-scaling-stroke',
    });
    item.box.branchColor = color;
    place(item.box);
  }
  return topicRects;
}

/**
 * @param {HTMLElement} host
 * @param {import("./types").CanvasNode} initialNode
 * @param {import("./types").CardContext} inputContext
 */
function renderCard(host, initialNode, inputContext) {
  let node = initialNode;
  const ctx = { ...inputContext };
  /** @type {ActiveEditor | null} */
  let editor = null;
  /** @type {string | null} */
  let selectedTopic = null;
  // More topics picked with Shift or ⌘ besides the selected one (for a boundary, copy or delete).
  /** @type {Set<string>} */
  let pickedTopics = new Set();
  /** @type {TopicRects} */
  let topicRects = new Map();
  /** @type {HTMLElement} */
  let card;
  /** @type {HTMLElement | null} */
  let editTarget = null;
  /** @type {HTMLElement | null} */
  let columnBody = null;
  /** @type {ResizeObserver | null} */
  let bodyWatch = null; // follows the container body's rendered height (see watchColumnBody)
  let bodyRefit = false; // the body was just saved: fit the band to its rendered text once
  let disposed = false;
  /** @type {{type:string, panel:HTMLElement, anchor:HTMLElement, life:AbortController, resize:ResizeObserver, reposition:(fresh?:boolean)=>void} | null} */
  let tools = null;
  /** @type {ReturnType<CardContext["renderTable"]> | null} */
  let table = null;
  let applying = false;
  /** @type {CardMedia} */
  let media = {};
  /** @type {GifPlayer | null} */
  let gif = null;
  // Kanban and calendar cards: state kept across redraws (an open day, an inline edit).
  /** @type {CardUiState} */
  const widgetState = {};
  let taskSignature = '';

  /** @param {Partial<CanvasNode>} fields @param {PatchOptions} [options] */
  function patch(fields, options) {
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

  /** @param {FolioNodeData} fields @param {PatchOptions} [options] */
  function patchVC(fields, options) {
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

  /** @param {string|undefined} color @param {string} [variant] */
  function patchColor(color, variant) {
    const fields = cardColorPatch(node, color, variant);
    return fields.color === node.color && !fields.folio ? true : patch(fields);
  }

  function focusBoard() {
    if (host.isConnected) /** @type {HTMLElement} */ (host.closest('[tabindex]'))?.focus({ preventScroll: true });
  }

  /** @param {string | undefined} id */
  function focusTopic(id) {
    const current = id && topicRects.get(id);
    if (current) current.el.focus({ preventScroll: true });
    else focusBoard();
  }

  /** @param {string} id */
  function editTopic(id, selectAll = false) {
    const current = topicRects.get(id);
    if (!current) return false;
    selectTopic(id);
    return startEditor(current.contents, current.topic.text, '编辑思维导图主题',
      (text) => changeTopic(id, 'text', text), { topicId: id, selectAll });
  }

  /** @param {string} id @param {string} action @param {TopicValue} [value] @param {{focus?:boolean,editNew?:boolean}} [options] */
  function changeTopic(id, action, value, { focus = false, editNew = false } = {}) {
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
    patch(mindmapPatch(node, mm, next));
    if (editNew) editTopic(selectedTopic, true);
    else if (focus) focusTopic(selectedTopic);
  }

  /** The selected topic and those picked with it, in that order. */
  function topicSelection() {
    if (!selectedTopic) return [];
    return [selectedTopic, ...[...pickedTopics].filter((id) => id !== selectedTopic && topicRects.has(id))];
  }

  /** @param {string} id */
  function pickTopic(id) {
    if (!selectedTopic || id === selectedTopic) return;
    closeTools();
    if (pickedTopics.has(id)) pickedTopics.delete(id);
    else pickedTopics.add(id);
    paintTopics();
    ctx.onToolsChange?.();
  }

  function paintTopics() {
    let picking = false;
    /** @type {HTMLElement | null} */
    let layer = null;
    for (const { topic, el, toggle } of topicRects.values()) {
      const active = ctx.selected && selectedTopic === topic.id;
      const picked = Boolean(ctx.selected && !active && selectedTopic && pickedTopics.has(topic.id));
      el.dataset.picked = String(picked);
      el.dataset.active = String(Boolean(active));
      el.tabIndex = active ? 0 : -1;
      if (toggle) toggle.hidden = !active;
      picking ||= picked;
      layer ||= el.parentElement;
    }
    if (layer) layer.dataset.picking = String(picking);
  }

  /** @param {string} id */
  function selectTopic(id, keepPicked = false) {
    if (id !== selectedTopic) closeTools();
    if (!keepPicked) pickedTopics = new Set();
    selectedTopic = id;
    paintTopics();
    ctx.onToolsChange?.();
  }

  /** @param {string} id @param {PointerEvent} event */
  function dragTopic(id, event) {
    if (!ctx.trackTopic) return;
    const mm = readMindmap(node.folio);
    const origin = mm && findTopic(mm.root, id);
    if (!origin?.parent) return;
    event.stopPropagation();
    const dom = host.ownerDocument;
    /** @type {HTMLElement | null} */
    let marked;
    /** @type {HTMLElement | null} */
    let ghost;
    const clear = () => {
      marked?.classList.remove('is-reparent-target');
      marked = null;
    };
    const finish = () => {
      clear();
      ghost?.remove();
      ghost = null;
    };
    /** @param {PointerEvent} pointer */
    const moved = (pointer) => Math.hypot(pointer.clientX - event.clientX, pointer.clientY - event.clientY) >= 5;
    // A topic of this map (not the branch's own parent or inside it), or of another map.
    /** @param {PointerEvent} pointer */
    const targetAt = (pointer) => {
      if (!moved(pointer)) return null;
      const hit = /** @type {HTMLElement | null} */ (dom.elementFromPoint(pointer.clientX, pointer.clientY)?.closest('[data-topic-id]'));
      if (!hit || hit.dataset.summary === 'true') return null;
      if (!host.contains(hit)) return hit.closest('.folio-mindmap') ? hit : null;
      const target = hit.dataset.topicId;
      return !target || target === origin.parent?.id || findTopic(origin.topic, target) ? null : hit;
    };
    ctx.trackTopic(event, (pointer) => {
      if (moved(pointer)) {
        ghost ??= element(dom.body, 'div', 'folio-topic-ghost', origin.topic.text.trim() || '空白主题');
        ghost.style.left = `${pointer.clientX + 14}px`;
        ghost.style.top = `${pointer.clientY + 10}px`;
      }
      const target = targetAt(pointer);
      if (ghost) ghost.dataset.mode = target ? 'attach' : host.contains(dom.elementFromPoint(pointer.clientX, pointer.clientY)) ? 'stay' : 'split';
      if (target === marked) return;
      clear();
      marked = target;
      marked?.classList.add('is-reparent-target');
    }, (pointer) => {
      const target = targetAt(pointer);
      finish();
      if (!moved(pointer)) return;
      if (target && host.contains(target)) {
        if (!ctx.selected) ctx.select?.();
        changeTopic(id, 'move', target.dataset.topicId, { focus: true });
        return;
      }
      // Onto another map, or out onto the canvas: the board moves the branch between cards.
      ctx.dropTopic?.(node.id, id, pointer, target);
    }, finish);
  }

  /** @param {ExtraField} field @param {string} id @param {ExtraEdit} change */
  function changeExtra(field, id, change) {
    const mm = readMindmap(node.folio);
    const next = mm && extraChange(mm, field, id, change);
    if (!next || next === mm) return false;
    patch(mindmapPatch(node, mm, next));
    return true;
  }

  /** @param {string} kind */
  function addMapExtra(kind) {
    const mm = readMindmap(node.folio);
    if (!mm) return false;
    const id = selectedTopic || mm.root.id;
    const ids = topicSelection().filter((item) => findTopic(mm.root, item));
    const added = addExtra(mm, ids.length ? ids : id, kind);
    if (!added) return;
    closeTools();
    patch(mindmapPatch(node, mm, added.mm));
    if (kind === 'summary') editTopic(added.id, true);
    else focusTopic(id);
  }

  /** ⌘C / ⌘X on topics: each picked branch goes out as a mind map of its own (and an outline as text). */
  /** @param {ClipboardEvent} event @param {boolean} cut */
  function copyTopics(event, cut) {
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
  /** @param {ClipboardEvent} event @param {boolean} hasBundle */
  function pasteTopics(event, hasBundle) {
    if (cardKind(node) !== 'mindmap' || !ctx.selected || editor || !selectedTopic || !event.clipboardData) return false;
    if (/** @type {HTMLElement} */ (event.target)?.closest?.('input,textarea,[contenteditable="true"]')) return false;
    const mm = readMindmap(node.folio);
    if (!mm || !findTopic(mm.root, selectedTopic)) return false;
    const data = event.clipboardData;
    const plain = data.getData('text/plain') || '';
    let bundle = hasBundle ? data.getData(CANVAS_CLIPBOARD) : '';
    if (!bundle && /^\s*\{/.test(plain)) bundle = plain;
    let next = mm;
    /** @type {string[]} */
    const made = [];
    // Stage the whole paste before patching. A failed attachment must not select
    // the previous last child or leave a partially pasted selection.
    const parentId = selectedTopic;
    const rejectPaste = () => {
      // This was a topic paste, not a request to create unrelated cards.
      event.preventDefault();
      return true;
    };
    /** @param {MindmapData | null} updated */
    const attached = (updated) => {
      if (!updated || updated === next) return false;
      const child = findTopic(updated.root, parentId)?.topic.children.at(-1);
      if (!child) return false;
      made.push(child.id);
      next = updated;
      return true;
    };
    if (bundle) {
      /** @type {CanvasData} */
      let payload;
      try { payload = /** @type {(input:string)=>CanvasData} */ (JSON.parse)(bundle); } catch { return false; }
      const maps = Array.isArray(payload?.nodes) ? payload.nodes.map((item) => item?.folio?.kind === 'mindmap' && readMindmap(item.folio)) : [];
      // Cards that are not all mind maps paste onto the board as cards.
      if (!maps.length || maps.some((map) => !map)) return false;
      for (const map of /** @type {MindmapData[]} */ (maps)) {
        /** @type {Extras} */
        const extras = {};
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
    patch(mindmapPatch(node, mm, next));
    selectedTopic = made[0];
    pickedTopics = new Set(made.slice(1));
    paintTopics();
    focusTopic(made[0]);
    return true;
  }

  /** Delete the picked branches together (one undo step). */
  /** @param {string[]} ids */
  function deleteTopics(ids) {
    const mm = readMindmap(node.folio);
    if (!mm) return;
    let next = mm;
    for (const id of ids) next = topicChange(next, id, 'delete');
    if (next === mm) return;
    selectedTopic = locateTopic(mm, ids[0])?.parent?.id || next.root.id;
    pickedTopics = new Set();
    patch(mindmapPatch(node, mm, next));
    focusTopic(selectedTopic);
  }

  /** @param {string} id @param {HTMLElement} label */
  function editBoundary(id, label) {
    const mm = readMindmap(node.folio);
    const entry = mm?.boundaries?.find((item) => validExtra(item) && item.id === id);
    if (!entry) return false;
    if (!ctx.selected) ctx.select?.();
    return startEditor(label, typeof entry.label === 'string' ? entry.label : '', '编辑外框标题',
      (text) => changeExtra('boundaries', id, { label: text.trim() || undefined }), { singleLine: true });
  }

  /** The boundary and summary controls for the runs this topic belongs to (or the summary it is). */
  /** @param {HTMLElement} drawer @param {MindmapData} mm @param {MindmapTopic} topic */
  function extraControls(drawer, mm, topic) {
    const own = summaryOfTopic(mm, topic.id);
    if (!own) {
      element(drawer, 'div', 'folio-popover-label', '外框与概要');
      optionStrip(drawer, {
        field: 'mapExtra', tiles: true,
        options: [
          { value: 'boundary', label: '添加外框', art: art.boundary(), text: '添加外框' },
          { value: 'summary', label: '添加概要', art: art.summary(), text: '添加概要' },
        ],
        onChange: (value) => { addMapExtra(value); return false; },
      });
    }
    /** @param {MindmapExtra} entry */
    const covers = (entry) => extraRun(mm, entry)?.topics.some((item) => item.id === topic.id);
    /** @param {HTMLElement} parent @param {ExtraField} field @param {MindmapExtra} entry */
    const spans = (parent, field, entry) => optionStrip(parent, {
      title: '范围', field: field === 'boundaries' ? 'boundarySpan' : 'summarySpan', tiles: true,
      options: [['grow-start', '含前一项'], ['grow-end', '含后一项'], ['shrink-start', '去掉首项'], ['shrink-end', '去掉末项']]
        .map(([value, label]) => ({ value, label, art: art.span(value), text: label })),
      onChange: (value) => { changeExtra(field, entry.id, value); return false; },
    });
    const boundaries = (Array.isArray(mm.boundaries) ? mm.boundaries : []).filter((entry) => validExtra(entry) && covers(entry));
    for (const entry of own ? [] : boundaries) {
      const section = element(drawer, 'div', 'folio-map-extra');
      section.dataset.boundaryId = entry.id;
      element(section, 'div', 'folio-popover-label', '外框');
      const title = control(element(section, 'input', 'folio-map-extra-title'));
      title.type = 'text';
      title.placeholder = '外框标题（可留空）';
      title.value = typeof entry.label === 'string' ? entry.label : '';
      title.setAttribute('aria-label', '外框标题');
      title.addEventListener('change', () => changeExtra('boundaries', entry.id, { label: title.value.trim() || undefined }));
      title.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' && !event.isComposing) title.blur();
      });
      optionStrip(section, {
        title: '线型', field: 'boundaryDash', value: entry.dash && ['solid', 'dotted'].includes(entry.dash) ? entry.dash : 'dashed', tiles: true,
        options: [['dashed', '虚线'], ['dotted', '点线'], ['solid', '实线']]
          .map(([value, label]) => ({ value, label, art: art.border(value), text: label })),
        onChange: (value) => changeExtra('boundaries', entry.id, { dash: value === 'solid' || value === 'dotted' ? value : undefined }),
      });
      optionStrip(section, {
        title: '填充', field: 'boundaryFill', value: entry.fill === 'none' ? 'none' : 'tint', tiles: true,
        options: [['tint', '淡色'], ['none', '无']].map(([value, label]) => ({ value, label, art: art.tint(value === 'tint'), text: label })),
        onChange: (value) => changeExtra('boundaries', entry.id, { fill: value === 'none' ? 'none' : undefined }),
      });
      spans(section, 'boundaries', entry);
      const remove = button(section, '删除外框', () => {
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
      element(section, 'div', 'folio-popover-label', own ? '概要范围' : `概要：${entry.topic.text.trim().slice(0, 24) || '空白概要'}`);
      spans(section, 'summaries', entry);
      const remove = button(section, '删除概要', () => {
        closeTools();
        changeExtra('summaries', entry.id, 'delete');
        focusTopic(own ? extraRun(mm, own)?.topics[0]?.id : topic.id);
      }, 'folio-map-extra-remove');
      remove.dataset.danger = 'true';
    }
  }

  /** @param {HTMLElement} drawer @param {MindmapData} mm @param {MindmapTopic} topic */
  function topicActions(drawer, mm, topic) {
    const label = topic.text.trim().replace(/\s+/g, ' ') || '空白主题';
    element(drawer, 'p', 'folio-topic-selection', label);
    if (summaryOfTopic(mm, topic.id)) {
      const actions = element(drawer, 'div', 'folio-topic-commands');
      button(actions, '编辑概要', () => editTopic(topic.id));
      extraControls(drawer, mm, topic);
      return;
    }
    const actions = element(drawer, 'div', 'folio-topic-commands');
    button(actions, '编辑主题', () => editTopic(topic.id));
    button(actions, '添加子主题', () => changeTopic(topic.id, 'add', '新主题', { editNew: true }));
    const match = findTopic(mm.root, topic.id);
    if (!match?.parent) {
      extraControls(drawer, mm, topic);
      return;
    }
    button(actions, '添加同级主题', () => changeTopic(topic.id, 'sibling', '新主题', { editNew: true }));
    const remove = button(actions, '删除分支', () => {
      closeTools();
      changeTopic(topic.id, 'delete', undefined, { focus: true });
    }, null, '删除主题及其分支');
    remove.dataset.danger = 'true';
    const candidates = [...topicRects.values()].filter((item) => item.topic.id !== match.parent?.id
      && !findTopic(match.topic, item.topic.id));
    const options = candidates.map((item) =>
      [item.topic.id, item.topic.text.trim().replace(/\s+/g, ' ').slice(0, 42) || '空白主题']);
    const list = selectField(drawer, '移动到', [['', options.length ? '选择新父主题' : '暂无可选主题'], ...options], '', (id) => {
      if (!id) return;
      closeTools();
      changeTopic(topic.id, 'move', id, { focus: true });
    });
    list.setAttribute('aria-label', '选择主题的新父主题');
    list.disabled = !options.length;
    extraControls(drawer, mm, topic);
  }

  /** @param {HTMLElement} drawer */
  function imageSettings(drawer) {
    /** @param {string} field @param {string|boolean|number} value */
    const setVC = (field, value) => node.folio?.[field] === value || patchVC({ [field]: value });
    const framed = () => node.folio?.showName !== false;
    optionStrip(drawer, {
      title: '尺寸', field: 'imageSize', tiles: true,
      options: /** @type {[number,string][]} */ ([[1, '原尺寸'], [0.75, '75%'], [0.5, '50%'], [0.25, '25%']])
        .map(([value, label]) => ({ value, label, art: art.size(value), text: label })),
      onChange: (value) => {
        const picture = /** @type {HTMLImageElement} */ (card?.querySelector('.folio-file-preview'));
        const apply = () => {
          if (disposed || !picture.naturalWidth || !picture.naturalHeight) return;
          // The size of the part shown; a caption under the picture keeps its height.
          const shown = cropOf(node);
          const extra = Number(node.folio?.descH) || 0;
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
      title: '比例', field: 'lockRatio', value: locksRatio(node), tiles: true,
      options: /** @type {[boolean, string][]} */ ([[true, '锁定'], [false, '自由']]).map(([value, label]) => ({ value, label, art: art.ratio(value), text: label })),
      onChange: (value) => setVC('lockRatio', value),
    });
    const { radius, shadow } = node.folio || {};
    optionStrip(drawer, {
      title: '圆角', field: 'radius', value: typeof radius === 'number' && RADII.includes(radius) ? radius : 7, tiles: true,
      options: /** @type {[number, string][]} */ ([[0, '直角'], [7, '标准'], [14, '圆润'], [24, '大圆角']])
        .map(([value, label]) => ({ value, label, art: art.radius(Math.min(value, 12)), text: label })),
      onChange: (value) => setVC('radius', value),
    });
    optionStrip(drawer, {
      title: '阴影', field: 'shadow', value: shadow && SHADOWS.includes(shadow) ? shadow : 'none', tiles: true,
      options: [['none', '无'], ['soft', '柔和'], ['lifted', '浮起']]
        .map(([value, label], level) => ({ value, label, art: art.shadow(level), text: label })),
      onChange: (value) => setVC('shadow', value),
    });
    flipStrip(drawer);
    optionStrip(drawer, {
      title: '文件名', field: 'showName', value: framed(), tiles: true,
      options: /** @type {[boolean, string][]} */ ([[true, '显示'], [false, '隐藏']]).map(([value, label]) => ({ value, label, art: art.caption(value), text: label })),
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
  /** @param {HTMLElement} drawer */
  function flipStrip(drawer) {
    const block = element(drawer, 'div', 'fc-option-block');
    element(block, 'div', 'fc-option-title', '翻转');
    const strip = element(block, 'div', 'fc-option-strip');
    strip.setAttribute('role', 'group');
    strip.setAttribute('aria-label', '翻转');
    strip.dataset.appearanceField = 'flip';
    strip.dataset.stretch = 'true';
    strip.dataset.tiles = 'true';
    strip.dataset.columns = '2';
    for (const [axis, field, label] of [['h', 'flipH', '水平翻转'], ['v', 'flipV', '垂直翻转']]) {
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
  /** @param {HTMLElement} drawer */
  function linkField(drawer) {
    const block = element(drawer, 'div', 'fc-option-block');
    element(block, 'div', 'fc-option-title', '链接');
    const row = element(block, 'div', 'folio-media-link-field');
    ctx.icon?.(row, 'globe');
    const input = control(element(row, 'input', 'folio-media-link-input'));
    input.type = 'url';
    input.placeholder = '粘贴网址，回车保存';
    input.value = string(node.folio?.link);
    input.setAttribute('aria-label', '图片链接');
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
      }, 'folio-media-link-clear', '移除链接');
      ctx.icon?.(clear, 'x');
    }
  }

  /**
   * A picture's link strip and caption are part of the card: its height is the picture's plus
   * theirs. The height already counted is kept in folio.descH, so opening a
   * board never resizes anything; only editing the caption or link does, in the same undo step.
   */
  function fitMediaExtras() {
    window.setTimeout(() => {
      if (disposed || editor || !card?.isConnected) return;
      // Each one's own height and margins (the capsules sit a little apart from the picture).
      /** @param {HTMLElement | null} el */
      const measure = (el) => {
        if (!el || el.hidden || !el.isConnected) return 0;
        const style = /** @type {ViewWindow} */ (el.ownerDocument.defaultView).getComputedStyle(el);
        return Math.ceil(el.offsetHeight + (Number.parseFloat(style.marginTop) || 0) + (Number.parseFloat(style.marginBottom) || 0));
      };
      const height = measure(card.querySelector('.folio-media-link')) + measure(card.querySelector('.folio-media-desc'));
      const counted = Number(node.folio?.descH) || 0;
      if (height === counted) return;
      const folio = { ...node.folio };
      if (height) folio.descH = height;
      else delete folio.descH;
      patch({ height: Math.max(24, Math.round(node.height - counted + height)), folio }, { history: false });
    }, 40);
  }

  function editDescription() {
    if (!media.desc || editor) return false;
    if (!ctx.selected) ctx.select?.();
    media.desc.hidden = false;
    card.dataset.mediaExtras = 'true';
    return startEditor(media.desc, string(node.folio?.desc), '编辑说明', (text) => {
      const value = text.replace(/\s+$/, '');
      if (value === string(node.folio?.desc)) return;
      const folio = { ...node.folio };
      if (value) folio.desc = value;
      else delete folio.desc;
      if (patch({ folio })) fitMediaExtras();
    }, { toolbar: true });
  }

  /** File, picture and video details. */
  /** @param {HTMLElement} drawer */
  function infoSettings(drawer) {
    const file = ctx.app?.vault?.getAbstractFileByPath?.(string(node.file));
    const grid = element(drawer, 'div', 'folio-info');
    /** @param {string} title */
    const section = (title) => element(grid, 'div', 'folio-info-section', title);
    /** @param {string} label @param {string|number|undefined} value */
    const row = (label, value) => {
      if (!value) return;
      element(grid, 'div', 'folio-info-label', label);
      element(grid, 'div', 'folio-info-value', String(value));
    };
    section('文件');
    row('名称', file?.name || string(node.file).split('/').at(-1));
    const folder = file?.parent?.path;
    row('位置', folder && folder !== '/' ? folder : '库根目录');
    const mediaFile = isVaultFile(file) ? file : null;
    row('格式', (mediaFile?.extension || string(node.file).split('.').at(-1) || '').toUpperCase());
    row('大小', formatBytes(mediaFile?.stat?.size));
    if (mediaFile?.stat?.mtime) row('修改时间', new Date(mediaFile.stat.mtime).toLocaleString('zh-CN', { hour12: false }));
    const picture = media.image;
    if (picture?.naturalWidth) {
      const w = picture.naturalWidth, h = picture.naturalHeight;
      section('图片');
      row('原始尺寸', `${w} × ${h} px`);
      row('宽高比', aspectLabel(w, h));
      row('像素', `${((w * h) / 1e6).toFixed(2)} MP`);
      if (isCropped(node)) {
        const shown = cropOf(node);
        row('裁剪后', `${Math.round(w * shown.w)} × ${Math.round(h * shown.h)} px`);
      }
      const flip = flipOf(node);
      if (flip.h || flip.v) row('翻转', [flip.h && '水平', flip.v && '垂直'].filter(Boolean).join('、'));
      if (gif && gif.count > 1) row('帧数', `${gif.count} 帧`);
    }
    const video = media.video;
    if (video?.videoWidth) {
      section('视频');
      row('尺寸', `${video.videoWidth} × ${video.videoHeight} px`);
      row('宽高比', aspectLabel(video.videoWidth, video.videoHeight));
      row('时长', formatDuration(video.duration));
    }
  }

  /** @param {HTMLElement} drawer @param {MindmapData} mm */
  function mapSettings(drawer, mm) {
    /** @param {string} field @param {string|boolean} value */
    const change = (field, value) => {
      const current = readMindmap(node.folio);
      if (current && current[field] !== value) patch(mindmapPatch(node, current, { ...current, [field]: value }));
    };
    const layout = mm.layout && MAP_LAYOUTS.some(([value]) => value === mm.layout) ? mm.layout : 'right';
    const theme = mm.theme && MAP_THEMES.includes(mm.theme) ? mm.theme : 'classic';
    /** @template {string} V @param {string} field @param {string} title @param {[V,string][]} entries @param {V} current @param {(button:HTMLElement,value:V)=>void} example */
    const choices = (field, title, entries, current, example) => {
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
    choices('layout', '布局', MAP_LAYOUTS, layout, (option, value) => mapExample(option, value, theme));
    choices('theme', '主题', MAP_THEMES.map(/** @returns {[string,string]} */ (value, i) => [value, MAP_THEME_NAMES[i]]), theme,
      (option, value) => mapExample(option, layout, value));
    optionStrip(drawer, {
      title: '尺寸', value: mm.size || 'normal', tiles: true,
      options: [['compact', '紧凑'], ['normal', '常规'], ['large', '大号']]
        .map(([value, label], level) => ({ value, label, art: art.scale(level), text: label })),
      onChange: (value) => change('size', value),
    }).dataset.mapField = 'size';
  }

  /** @param {HTMLElement} anchor */
  function openTopicStyle(anchor) {
    const id = selectedTopic;
    if (!id) return false;
    const mm = readMindmap(node.folio);
    const topic = mm && (findTopic(mm.root, id)?.topic || summaryOfTopic(mm, id)?.topic);
    if (!topic) return false;
    return showTools('topic-style', '主题样式', anchor, (drawer) => {
      const style = topic.style || {};
      /** @param {string} key @param {string|number|boolean|undefined} value */
      const change = (key, value) => changeTopic(id, 'style', { [key]: value });
      const shapes = [['', '主题默认', 'default'], ['rect', '直角'], ['rounded', '圆角'], ['pill', '胶囊'], ['underline', '下划线']];
      optionStrip(drawer, {
        title: '形状', field: 'topicShape', value: style.shape || '',
        options: shapes.map(([value, label, artKind]) => ({ value, label, art: art.shape(artKind || value) })),
        onChange: value => change('shape', value || undefined),
      });
      fontSizeStrip(drawer, '字号', 'topicFontSize', style.fontSize, [12, 14, 16, 18, 22, 28, 36, 48, 64], '默认',
        value => change('fontSize', value ? Number(value) : undefined));
      const format = element(drawer, 'div', 'fc-option-strip folio-topic-format');
      format.setAttribute('role', 'group');
      format.setAttribute('aria-label', '文字样式');
      for (const [key, label, glyph, css] of /** @type {const} */ ([['bold', '粗体', 'B', { fontWeight: '750' }], ['italic', '斜体', 'I', { fontStyle: 'italic', fontFamily: 'Georgia, serif' }]])) {
        const toggle = button(format, '', () => {
          const active = toggle.getAttribute('aria-pressed') === 'true';
          change(key, !active);
          toggle.setAttribute('aria-pressed', String(!active));
        }, 'fc-option', label);
        art.glyph(glyph, css)(toggle);
        toggle.setAttribute('aria-pressed', String(style[/** @type {"bold"|"italic"} */ (key)] ?? (key === 'bold' && topic === mm.root)));
      }
      surfaceColors(drawer, '主题填充', style.fill, value => change('fill', value || undefined), { empty: '主题默认' });
      button(drawer, '透明填充', () => change('fill', 'none'));
      surfaceColors(drawer, '主题文字颜色', style.textColor, value => change('textColor', value || undefined));
      surfaceColors(drawer, '分支颜色', topic.branchColor, value => changeTopic(id, 'branchColor', value));
      borderStyleStrip(drawer, '主题边框', 'topicBorder', style.border === false ? 'none' : style.borderDash || '', value => changeTopic(id, 'style', {
        border: value ? value !== 'none' : undefined, borderDash: value && value !== 'none' ? value : undefined,
      }), { withDefault: true });
      borderWidthStrip(drawer, '主题边框粗细', 'topicBorderWidth', style.borderWidth,
        value => change('borderWidth', value ? Number(value) : undefined), { withDefault: true });
      surfaceColors(drawer, '主题边框颜色', style.borderColor, value => change('borderColor', value || undefined));
    });
  }

  /** @param {SwatchChanges} changes */
  function setSwatch(changes) {
    const fields = swatchPatch(node, changes);
    return !fields || patch(fields);
  }

  function shuffleSwatch() {
    return setSwatch({ color: randomNamedColor(swatchData(node).color).hex });
  }

  /** @param {HTMLElement | null} flash */
  function copySwatch(flash) {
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
    const input = /** @type {HTMLInputElement} */ (card?.querySelector('.folio-swatch-input'));
    if (!input) return false;
    input.click();
    return true;
  }

  /** @param {HTMLElement} parent @param {string} className @param {string} label @param {string[]} draw @param {(button:HTMLButtonElement)=>void} run */
  function swatchButton(parent, className, label, draw, run) {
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
  /** @param {HTMLElement} button @param {()=>void} run */
  function armOnPress(button, run) {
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

  /** @param {HTMLElement} body */
  function renderSwatch(body) {
    const { color, name, description } = swatchData(node);
    const hex = color ? fullHex(color) : '#888888';
    const shown = name || nearestColorName(hex);
    body.classList.add('folio-swatch');
    const area = element(body, 'div', 'folio-swatch-area');
    area.style.backgroundColor = hex;
    area.style.setProperty('--folio-swatch-ink', inkOn(hex));
    const code = element(area, 'button', 'folio-swatch-code', color || '—');
    code.type = 'button';
    code.setAttribute('aria-label', '拷贝色码 ' + (color || ''));
    code.title = '拷贝色码';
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
    swatchButton(area, 'folio-swatch-pick', '更换颜色', [
      'm2 22 1-1h3l9-9', 'M3 21v-3l9-9', 'm15 6 3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3l.4.4Z',
    ], () => pickSwatch());
    const bar = element(body, 'div', 'folio-swatch-bar');
    const label = element(bar, 'div', 'folio-swatch-name', shown);
    label.title = shown;
    swatchButton(bar, 'folio-swatch-shuffle', '随机颜色', [
      'M2 18h1.4c1.3 0 2.5-.6 3.3-1.7l6.1-8.6c.7-1.1 2-1.7 3.3-1.7H22', 'm18 2 4 4-4 4',
      'M2 6h1.9c1.5 0 2.9.9 3.6 2.2', 'M22 18h-5.9c-1.3 0-2.6-.7-3.3-1.8l-.5-.8', 'm18 14 4 4-4 4',
    ], () => shuffleSwatch());
    if (description.trim()) markdown(element(body, 'div', 'folio-swatch-markdown'), description, ctx);
  }

  /** @param {HTMLElement} drawer */
  function swatchSettings(drawer) {
    const current = swatchData(node);
    const form = element(drawer, 'form', 'folio-swatch-form');
    const colorRow = element(form, 'label', 'folio-card-field');
    element(colorRow, 'span', null, '颜色');
    const controls = element(colorRow, 'span', 'folio-swatch-inputs');
    const color = control(element(controls, 'input', 'folio-swatch-hex'));
    color.type = 'text';
    color.setAttribute('aria-label', '色卡颜色');
    color.placeholder = '#RRGGBB';
    color.value = current.color;
    const picker = control(element(controls, 'input', 'folio-card-custom-color'));
    picker.type = 'color';
    picker.setAttribute('aria-label', '选择色卡颜色');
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
    element(nameRow, 'span', null, '名称');
    const name = control(element(nameRow, 'input', 'folio-swatch-name-input'));
    name.type = 'text';
    name.setAttribute('aria-label', '色卡名称');
    name.value = current.name;
    name.placeholder = nearestColorName(current.color || '#888888');
    // Traditional colours, one hue family per row: a click applies at once.
    const grid = element(form, 'div', 'folio-swatch-picks');
    grid.setAttribute('role', 'group');
    grid.setAttribute('aria-label', '传统色');
    for (const row of PICKS) for (const pick of row) {
      const chip = control(element(grid, 'button', 'folio-swatch-chip'));
      chip.type = 'button';
      chip.style.backgroundColor = pick.hex;
      chip.title = pick.name + ' ' + pick.hex;
      chip.setAttribute('aria-label', pick.name);
      chip.setAttribute('aria-pressed', String(swatchColor(current.color) === pick.hex));
      chip.addEventListener('click', () => {
        if (setSwatch({ color: pick.hex })) closeTools(true);
      });
    }
    const shuffle = control(element(form, 'button', 'folio-swatch-random', '随机传统色'));
    shuffle.type = 'button';
    shuffle.addEventListener('click', () => {
      if (shuffleSwatch()) closeTools(true);
    });
    const save = element(form, 'button', 'folio-popover-apply', '保存');
    save.type = 'submit';
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const changedColor = color.value !== current.color;
      if (changedColor && !swatchColor(color.value)) {
        color.setCustomValidity('请输入 #RGB 或 #RRGGBB 十六进制颜色。');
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

  /** @param {import("./types").CardKind} look */
  function changeLook(look) {
    if (look === cardKind(node)) return;
    const folio = { ...node.folio, kind: look };
    delete folio.border;
    if (look === 'text') folio.markdown = true;
    return patch({ folio });
  }

  /** @param {CanvasNode} sample */
  function previewPaint(sample) {
    paintColors(card, sample, cardKind(node));
    const frame = card.querySelector(':scope > .folio-card-frame rect');
    if (frame && card.dataset.border !== 'none') frame.setAttribute('stroke', borderPaint(sample));
    if (isBarePicture(node)) card.style.setProperty('--folio-picture-border-color', borderPaint(sample));
  }

  /** @param {HTMLElement} drawer @param {"color"|"font"|"border"} type */
  function styleRibbon(drawer, type) {
    const columnInk = type === 'font' && cardKind(node) === 'column';
    const key = type === 'font' ? 'fontColor' : 'borderColor';
    const value = type === 'color' ? cardTone(node)?.hex || (node.color && '原有配色') : string(node.folio?.[key]);
    /** @type {(color?:string)=>Partial<CanvasNode>} */
    const patchFor = color => type === 'color' ? cardColorPatch(node, color, color ? VERSION : undefined)
      : { folio: { ...node.folio, [key]: color } };
    const ribbon = colorRibbon(drawer, type, {
      background: surfaceHex(card),
      current: value,
      label: { color: '卡片背景', font: '字体颜色', border: '边框颜色' }[type],
      reset: { color: '跟随主题', font: '自动字色', border: '自动边框' }[type],
      choose: color => {
        if (columnInk) return patchVC({ fontColor: color });
        if (type !== 'color' && !color && !node.folio?.[key]) return true;
        return patch(patchFor(color));
      },
      preview: color => {
        previewPaint(color ? { ...node, ...patchFor(color) } : node);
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
    panel.dispatchEvent(new /** @type {ViewWindow} */ (panel.ownerDocument.defaultView).Event('folio-close'));
    delete host.dataset.styling;
    life.abort();
    resize?.disconnect();
    if (anchor.hasAttribute('aria-haspopup')) anchor.setAttribute('aria-expanded', 'false');
    else anchor.removeAttribute('aria-expanded');
    panel.remove();
    if (restoreFocus && anchor.isConnected) anchor.focus({ preventScroll: true });
  }

  /** @param {string} type @param {string} label @param {HTMLElement} anchor @param {(drawer:HTMLElement)=>HTMLElement|void} render */
  function showTools(type, label, anchor, render) {
    if (disposed || editor || !ctx.selected || !anchor?.isConnected) return false;
    if (tools?.type === type) {
      closeTools(true);
      return true;
    }
    closeTools();
    const dom = host.ownerDocument;
    const win = /** @type {ViewWindow} */ (dom.defaultView);
    const view = host.closest('.fc-view');
    const panel = control(element(view || dom.body, 'div', 'folio-card-popover'));
    panel.dataset.tool = type;
    // While its colour or border is being chosen, the card shows its own border, not the selection's.
    const styling = ['color', 'font', 'border'].includes(type);
    if (styling) host.dataset.styling = 'true';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', label);
    panel.tabIndex = -1;
    anchor.setAttribute('aria-expanded', 'true');
    const header = element(panel, 'div', 'folio-popover-header');
    element(header, 'strong', null, label);
    button(header, '×', () => closeTools(true), 'folio-popover-close', '关闭设置');
    const drawer = element(panel, 'div', 'folio-popover-body');
    const initialFocus = render(drawer);
    // The panel is placed beside its anchor once. Choices inside it can resize the card (a
    // mind-map theme, a font size) and move the anchor with it; the panel then stays where it
    // was opened, only kept inside the view, so the next choice is still under the pointer.
    // Panning or zooming the board closes it, and a window or view resize places it afresh.
    /** @type {(Point & {bottom?:number}) | null} */
    let placed = null;
    /** @param {Point & {bottom?:number}} position */
    const keepInView = (position) => {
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
      panel.style.left = parseFloat(panel.style.left || '0') + (position.x + dx - rect.left) + 'px';
      panel.style.top = parseFloat(panel.style.top || '0') + (y + dy - rect.top) + 'px';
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
      if (styling && anchor.parentElement) {
        const target = anchor.getBoundingClientRect();
        const group = anchor.parentElement.getBoundingClientRect();
        const above = target.bottom <= host.getBoundingClientRect().top;
        const left = (group.left + group.right - panel.offsetWidth) / 2;
        positionPopup(panel, { left, top: target.top, bottom: target.bottom },
          { within: view, side: above ? 'above' : 'below', preferredRoom: 200 });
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
      if (!panel.contains(/** @type {Node | null} */ (event.target)) && !anchor.contains(/** @type {Node | null} */ (event.target))) closeTools();
    }, { capture: true, signal: life.signal });
    panel.addEventListener('focusout', (event) => {
      const next = event.relatedTarget;
      if (next && !panel.contains(/** @type {Node} */ (next)) && !anchor.contains(/** @type {Node} */ (next))) closeTools();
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

  /** @param {HTMLElement} anchor */
  function openTopicTools(anchor) {
    const mm = readMindmap(node.folio);
    if (!mm) return false;
    const id = selectedTopic || mm.root.id;
    const topic = findTopic(mm.root, id)?.topic || summaryOfTopic(mm, id)?.topic;
    if (!topic) return false;
    return showTools('topic', '主题操作', anchor, (drawer) => topicActions(drawer, mm, topic));
  }

  /** @returns {ToolCommand[]} */
  function getTools() {
    if (disposed || editor) return [];
    const kind = cardKind(node);
    /** @type {ToolCommand[]} */
    const toolsForCard = [];
    if (kind === 'mindmap') {
      const mm = readMindmap(node.folio);
      if (mm) toolsForCard.push(
        { label: '脑图设置', icon: 'network', popup: true, run: (anchor) => showTools('mindmap', '脑图设置', anchor, (drawer) => mapSettings(drawer, mm)) },
        { label: '主题操作', icon: 'git-branch', popup: true, run: openTopicTools },
        ...(selectedTopic ? [{ label: '主题样式', icon: 'palette', popup: true, run: openTopicStyle }] : []),
      );
    } else if (kind === 'swatch') {
      toolsForCard.push(
        { label: '编辑色卡', icon: 'palette', popup: true, run: (anchor) => showTools('swatch', '编辑色卡', anchor, swatchSettings) },
        { label: '更换颜色', icon: 'pipette', run: () => pickSwatch() },
        { label: '随机颜色', icon: 'shuffle', run: () => shuffleSwatch() },
        { label: '拷贝色码', icon: 'copy', run: () => copySwatch(card?.querySelector('.folio-swatch-code')) },
      );
    } else if (kind === 'table') {
      toolsForCard.push(...(table?.getTools() || []));
    } else if (kind === 'drawing') {
      toolsForCard.push({ label: '继续画', icon: 'pen-line', run: () => ctx.keepDrawing?.() });
    } else if (kind === 'kanban') {
      toolsForCard.push({ label: '添加列', icon: 'columns-3', run: () => /** @type {HTMLButtonElement} */ (card?.querySelector('.folio-kb-addcol'))?.click() });
    } else if (kind === 'calendar') {
      const view = widgetUI().view;
      const month = node.folio?.mode !== 'week';
      const locked = node.folio?.locked === true;
      toolsForCard.push(
        { label: '回到今天', icon: 'calendar-check', run: () => view((folio) => { delete folio.anchor; }) },
        { label: month ? '切换为周视图' : '切换为月视图', icon: month ? 'calendar-range' : 'calendar-days',
          run: () => view((folio) => { if (month) folio.mode = 'week'; else delete folio.mode; }) },
        { label: locked ? '解除锁定' : '锁定翻页', icon: locked ? 'lock' : 'lock-open', pressed: locked,
          run: () => view((folio) => { if (locked) delete folio.locked; else folio.locked = true; }) },
      );
    } else if (EDITABLE.has(kind) || REFERENCE_TYPES.has(kind)) {
      if (node.type === 'text' && CONVERTIBLE_TEXT.has(kind)) {
        toolsForCard.push({
          label: '文本类型', icon: 'repeat', popup: true,
          run: (anchor) => showTools('type', '文本类型', anchor, (drawer) => {
            for (const [next, label] of TEXT_KINDS) {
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
        const editLabel = kind === 'file' ? '更改文件' : REFERENCE_TYPES.has(kind) ? '更改网址'
          : ['group', 'column'].includes(kind) ? '编辑标题' : '编辑内容';
        // 更改文件 opens the system's file dialog; double-click still edits the path as text.
        if (kind === 'file' && ctx.replaceFile) toolsForCard.push({ label: editLabel, icon: 'file-up', run: () => ctx.replaceFile?.() });
        else toolsForCard.push({ label: editLabel, icon: 'pencil', run: edit });
        if (kind === 'file' && isImagePath(node.file)) {
          toolsForCard.push({ label: '图片', icon: 'image', popup: true, run: (anchor) => showTools('image', '图片', anchor, imageSettings) });
          if (media.image) toolsForCard.push({ label: '裁剪', icon: 'crop', run: () => ctx.startCrop?.() });
          if (node.folio?.showName === false) toolsForCard.push({
            label: '打开图片', icon: 'external-link', run: () => navigateFile(ctx, string(node.file), string(node.subpath), false),
          });
        }
        if (kind === 'file' && media.desc) {
          toolsForCard.push({ label: string(node.folio?.desc) ? '编辑说明' : '添加说明', icon: 'captions', run: editDescription });
          toolsForCard.push({ label: '信息', icon: 'info', popup: true, run: (anchor) => showTools('info', '信息', anchor, infoSettings) });
        }
        if (kind === 'column') toolsForCard.push({ label: '编辑容器正文', icon: 'align-left', run: editColumnBody });
      }
    }
    // The shared look of every card, in one order on every toolbar (the board puts these in the
    // middle section, after the card's own tools).
    const tone = cardTone(node);
    const colors = palette(node);
    const ink = safeColor(node.folio?.fontColor);
    /** @type {(colors:Partial<import("./palette").PaletteRecipe>)=>Record<string,string>} */
    const indicators = colors => ({
      font: (ink && ink !== 'auto' ? ink : ink === 'auto' || kind === 'text' ? colors.ink : colors.body) || 'var(--text-normal)',
      color: colors.fill || (kind === 'sticky' ? '#ffe68d' : 'var(--background-primary)'),
      border: safeColor(node.folio?.borderColor) || (tone && colors.accent) || GRAPHITE,
    });
    /** @param {"color"|"font"|"border"} type @param {string} label @param {string} icon */
    const appearance = (type, label, icon) => ({
      paint: indicators(colors)[type], nightPaint: tone && indicators(tone.night)[type],
      line: type === 'border' ? node.folio?.border || defaultBorder(kind, node) : undefined,
      label, icon, popup: true, part: 'style', run: (/** @type {HTMLButtonElement} */ anchor) => showTools(type, label, anchor, (drawer) =>
        appearanceSettings(drawer, node, kind, type, patchColor, patchVC, changeLook, () => styleRibbon(drawer, type))),
    });
    if (TEXT_STYLE_KINDS.has(kind)) toolsForCard.push(appearance('font', '字体与文字颜色', 'fc-style-font'));
    if (kind !== 'mindmap') toolsForCard.push(appearance('color', '卡片颜色', 'paintbrush'));
    toolsForCard.push(appearance('border', '边框', 'fc-style-edge'));
    return toolsForCard;
  }

  function paintSelection() {
    if (!card) return;
    card.dataset.selected = String(Boolean(ctx.selected));
    const kind = cardKind(node);
    if ((kind === 'group' || kind === 'column') && editTarget?.firstChild && !node.label && !editor) {
      editTarget.firstChild.textContent = ctx.selected ? LABELS[kind] : '';
    }
    if (kind === 'mindmap') paintTopics();
  }

  /**
   * A grip beside the paragraph under the pointer of a selected text card. Dragging it moves the
   * paragraph within the card, out onto the canvas as a new card, or into a note.
   */
  /** @param {HTMLElement} body */
  function mountParagraphGrip(body) {
    const doc = host.ownerDocument;
    const grip = control(element(card, 'button', 'folio-para-grip'));
    grip.type = 'button';
    grip.hidden = true;
    grip.setAttribute('aria-label', '拖动段落');
    grip.title = '拖动段落：在卡片内调整顺序，拖到画布上成为新卡片，拖到另一张文本上并入';
    ctx.icon?.(grip, 'grip-vertical');
    let current = -1;
    let dragging = false;
    // Only when the rendered blocks line up one to one with the source blocks.
    const blockElements = () => {
      const rendered = body.querySelector(':scope > .folio-card-rendered');
      if (!rendered) return null;
      const elements = [...rendered.children];
      const blocks = markdownBlocks(node.text);
      return blocks.length && elements.length === blocks.length ? elements : null;
    };
    /** @param {Element} el */
    const place = (el) => {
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
      /** @type {HTMLElement | null} */
      let ghost = null;
      /** @type {HTMLElement | null} */
      let line = null;
      let to = -1;
      dragging = true;
      elements[from].classList.add('folio-para-source');
      /** @param {PointerEvent} e */
      const inside = (e) => {
        const rect = card.getBoundingClientRect();
        return e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom;
      };
      /** @param {PointerEvent} e */
      const move = (e) => {
        if (!ghost) {
          if (Math.hypot(e.clientX - startX, e.clientY - startY) < 4) return;
          ghost = element(doc.body, 'div', 'folio-para-ghost');
          element(ghost, 'span', 'folio-para-ghost-text', taken.block.split('\n')[0].replace(/^\s*(?:#{1,6}\s+|[-*+]\s+(?:\[.\]\s+)?|>\s*)/, '').slice(0, 48) || '段落');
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
          hint.textContent = '调整顺序';
        } else {
          to = -1;
          line.hidden = true;
          hint.textContent = ctx.paragraphHint?.(e) === 'merge' ? '并入文本' : '新卡片';
        }
      };
      /** @param {PointerEvent} e @param {boolean} commit */
      const finish = (e, commit) => {
        doc.removeEventListener('pointermove', move, true);
        doc.removeEventListener('pointerup', up, true);
        doc.removeEventListener('pointercancel', cancel, true);
        ghost?.remove();
        line?.remove();
        ctx.paragraphHint?.(null);
        dragging = false;
        elements[from].classList.remove('folio-para-source');
        grip.hidden = true;
        if (!commit || !ghost) return;
        if (to >= 0) {
          const text = moveBlock(node.text, from, to);
          if (text !== node.text) patch({ text });
        } else ctx.dropParagraph?.(e, taken.block, taken.rest);
      };
      /** @param {PointerEvent} e */
      const up = (e) => finish(e, true);
      /** @param {PointerEvent} e */
      const cancel = (e) => finish(e, false);
      doc.addEventListener('pointermove', move, true);
      doc.addEventListener('pointerup', up, true);
      doc.addEventListener('pointercancel', cancel, true);
    });
  }

  /** The toolkit kanban.js and calendar.js draw with. */
  /** @returns {CalendarUi} */
  function widgetUI() {
    return {
      state: widgetState,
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
        inputContext.patch(fields, { history: false });
        redraw();
        ctx.onToolsChange?.();
      },
      redraw,
      panel: (type, label, anchor, render) => showTools(type, label, anchor, render),
      closePanel: () => closeTools(),
      nodes: () => ctx.nodes?.() || [],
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

  /** Dated to-dos in other cards, so a calendar redraws when one of them changes. */
  function datedTaskSignature() {
    return JSON.stringify((ctx.nodes?.() || []).filter((n) => n.id !== node.id).flatMap(datedTasks)
      .map(({ key, date, label, done, color }) => [key, date, label, done, color]));
  }

  function redraw() {
    if (disposed || editor || widgetState.editing) return;
    const kind = cardKind(node);
    const safeKind = SUPPORTED.has(kind) ? kind : 'unsupported';
    table?.dispose();
    table = null;
    gif?.destroy();
    gif = null;
    media = {};
    host.replaceChildren();
    card = element(host, 'div', `folio-card folio-card-${safeKind}`);
    card.dataset.kind = safeKind;
    // A card inside a container answers its first press through the container, whatever it holds
    // (a table's cells, a map's topics, a link): the press picks and drags the container.
    inertUntilSelected(card, () => Boolean(ctx.pressGoesOuter?.()));
    applyAppearance(card, node, kind);
    cardBorder(card, node, kind);
    const body = element(card, 'div', 'folio-card-body');
    if (CONVERTIBLE_TEXT.has(kind) && node.folio?.textAlign && TEXT_ALIGNMENT.some(([align]) => align === node.folio?.textAlign)) {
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
        topicRects = drawMindmap(body, node, mm, {
          boardOwnsPointer: () => Boolean(ctx.boardOwnsPointer?.()),
          select: (id, focus) => {
            if (!ctx.selected) ctx.select?.();
            selectTopic(id);
            if (focus) focusTopic(id);
          },
          canPick: () => Boolean(ctx.selected && selectedTopic && !ctx.boardOwnsPointer?.()),
          pick: pickTopic,
          edit: (topic) => editTopic(topic.id),
          editBoundary,
          drag: dragTopic,
          change: (id, action) => changeTopic(id, action, undefined, { focus: true }),
        });
        if (selectedTopic && !topicRects.has(selectedTopic)) selectedTopic = mm.root.id;
        for (const id of pickedTopics) if (!topicRects.has(id)) pickedTopics.delete(id);
      } else {
        element(body, 'div', 'folio-card-muted', '无法读取此思维导图。');
        if (node.text) element(body, 'div', 'folio-card-fallback', node.text);
      }
    } else if (kind === 'table') {
      table = ctx.renderTable(body, node, ctx);
    } else if (kind === 'drawing') {
      renderDrawing(body, node);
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
        columnBody.addEventListener('dblclick', (event) => {
          if (/** @type {HTMLElement} */ (event.target).closest('a,button,input,textarea,select')) return;
          event.stopPropagation();
          editColumnBody();
        });
      }
    } else if (kind === 'file') {
      media = renderFile(body, node, ctx) || {};
      editTarget = body;
      media.desc?.addEventListener('dblclick', (event) => {
        if (/** @type {HTMLElement} */ (event.target).closest('a, button, input')) return;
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
      renderLink(body, node);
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
      editTarget = renderText(body, node, ctx, kind);
      if (editTarget && node.type === 'text' && CONVERTIBLE_TEXT.has(kind)) mountParagraphGrip(body);
    } else {
      element(body, 'div', 'folio-card-muted', `未支持的卡片类型 · ${string(kind) || '未知'}`);
      const fallback = string(node.text) || string(node.label) || string(node.file) || string(node.url);
      if (fallback) element(body, 'div', 'folio-card-fallback', fallback);
    }
    paintSelection();
    if (editTarget) editTarget.addEventListener('dblclick', (event) => {
      if (!/** @type {HTMLElement} */ (event.target).closest('a, button, input, select, textarea')) {
        event.stopPropagation();
        edit();
      }
    });
  }

  /** @param {HTMLElement} target @param {string} source @param {string} label @param {SaveEdit} save @param {EditOptions} [options] */
  function startEditor(target, source, label, save, options = {}) {
    if (editor || !target || disposed) return false;
    closeTools();
    target.replaceChildren();
    const pane = options.reference ? element(target, 'div', 'folio-author-pane') : target;
    // Markdown bodies edit in Obsidian's live preview; single-line fields and plain hosts use inputs.
    const live = options.toolbar && !options.singleLine && !options.reference && ctx.app
      ? createLiveEditor(ctx.app, pane, { value: source, file: ctx.file }) : null;
    if (live) control(live.dom);
    /** @type {EditorInput} */
    const input = /** @type {EditorInput} */ (live || control(element(pane, options.singleLine ? 'input' : 'textarea', 'folio-card-editor')));
    if (options.singleLine) /** @type {HTMLInputElement} */ (input).type = 'text';
    if (options.reference) /** @type {HTMLInputElement | HTMLTextAreaElement} */ (input).placeholder = options.reference === 'file' ? '资料/笔记.md#标题' : 'https://example.com';
    if (!live) input.value = source;
    input.setAttribute('aria-label', label);
    /** @type {ActiveEditor} */
    const active = { input, source, save, options, live, target };
    editor = active;
    card.dataset.editing = 'true';
    // Styles that depend on an open editor follow these classes.
    target.classList.add('folio-editing-host');
    host.closest('.fc-frame')?.classList.add('is-card-editing');
    // A text card grows while its text outgrows it (the board keeps it out of the undo history).
    const growing = node.type === 'text' && CONVERTIBLE_TEXT.has(cardKind(node)) && !options.singleLine;
    if (growing) {
      const grow = () => {
        const body = card?.querySelector('.folio-card-body');
        if (!body || editor !== active || !body.isConnected) return;
        const extra = Math.ceil(body.scrollHeight - body.clientHeight);
        if (extra > 1) ctx.grow?.(node.height + extra);
      };
      input.addEventListener('input', () => window.setTimeout(grow, 0));
    }
    if (options.onInput) input.addEventListener('input', () => window.setTimeout(() => editor === active && options.onInput?.(), 0));
    const view = host.closest('.fc-view');
    const portal = view || host.ownerDocument.body;
    const lifecycle = new /** @type {ViewWindow} */ (host.ownerDocument.defaultView).AbortController();
    /** @type {{panel:HTMLElement,anchor:HTMLElement,from:number,to:number}|null} */
    let inkMenu;
    const closeInk = () => {
      if (!inkMenu) return;
      inkMenu.anchor.setAttribute('aria-expanded', 'false');
      inkMenu.panel.remove();
      inkMenu = null;
      delete pane.dataset.previewInk;
      pane.style.removeProperty('--folio-selection-color');
      pane.style.removeProperty('--folio-selection-bg');
    };
    /** @param {HTMLElement} anchor @param {"inline"|"highlight"} role */
    const openInk = (anchor, role) => {
      const toggle = inkMenu?.anchor === anchor;
      closeInk();
      if (toggle) return;
      const from = input.selectionStart, to = input.selectionEnd;
      const range = inlineRange(input.value, from, to);
      const panel = control(element(portal, 'div', 'folio-card-popover'));
      panel.dataset.tool = 'inline-color';
      panel.setAttribute('role', 'dialog');
      panel.setAttribute('aria-label', anchor.getAttribute('aria-label') || (role === 'inline' ? '选区字色' : '选区高亮'));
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
      if (!range) element(body, 'span', null, '请选择同一行内的文字，避开 HTML 标签。');
      else {
        const bg = surfaceHex(card);
        const foreground = range.inline || surfaceHex(card, 'color');
        const highlight = role === 'highlight';
        colorRibbon(body, role, {
          background: !highlight && range.highlight || bg, foreground,
          current: range[role], label: highlight ? '选区高亮' : '选区字色',
          reset: highlight ? '清除高亮' : '跟随正文',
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
    /** @type {HTMLElement | null} */
    let slash;
    /** @type {number} */
    let commandStart;
    let commandIndex = 0;
    /** @type {string[][]} */
    let commands = [];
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
    /** @param {string} action */
    const run = (action) => {
      closeInk();
      const { value, start, end } = markdownEdit(input.value, input.selectionStart, input.selectionEnd, action);
      active.formatted ||= value !== input.value;
      input.value = value;
      input.focus({ preventScroll: true });
      input.setSelectionRange(start, end);
    };
    /** @param {string} action */
    const chooseSlash = (action) => {
      const end = input.selectionEnd;
      input.setRangeText('', commandStart, end, 'end');
      hideSlash();
      run(action);
    };
    /** @param {number} index */
    const selectCommand = (index) => {
      if (!slash) return;
      commandIndex = index;
      Array.from(slash.querySelectorAll('button')).forEach((option, i) => {
        option.classList.toggle('is-active', i === index);
      });
    };
    /** @param {Event & {isComposing?:boolean}} event */
    const updateSlash = (event) => {
      if (event.isComposing) return;
      const end = input.selectionEnd;
      const match = input.selectionStart === end && input.value.slice(0, end).match(/(?:^|\s)([/、])([^\s/、]{0,23})$/);
      if (!match) {
        hideSlash();
        return;
      }
      const query = match[2].toLowerCase();
      commandStart = end - query.length - 1;
      commands = SLASH_COMMANDS.filter(([action, title, , keys]) => `${action} ${title} ${keys}`.includes(query));
      if (!slash) {
        slash = control(element(portal, 'div', 'folio-slash-menu'));
        slash.setAttribute('aria-label', '创建内容');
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
      if (!commands.length) element(slash, 'div', 'folio-slash-empty', '没有匹配的命令');
      selectCommand(0);
      reposition();
    };
    if (toolbar) {
      toolbar.setAttribute('role', 'toolbar');
      toolbar.setAttribute('aria-label', 'Markdown 格式');
      for (const [action, fallback, title, key, icon] of AUTHORING) {
        const command = button(toolbar, '', () => { hideSlash(); run(action); }, null, title);
        ctx.icon?.(command, icon);
        if (!command.querySelector('svg')) command.textContent = fallback;
        command.addEventListener('pointerdown', (event) => event.preventDefault());
        // The board's tooltip shows the name and key (one tooltip, not the host's plus a title).
        command.dataset.fcTip = '';
        command.dataset.key = `⌘ ${key}`;
        command.setAttribute('aria-keyshortcuts', `Control+${key} Meta+${key}`);
      }
      for (const [role, label, icon] of /** @type {const} */ ([['inline', '选区字色', 'fc-style-font'], ['highlight', '选区高亮', 'highlighter']])) {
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
      const apply = button(pane, '应用', () => finishFromInput(true), 'folio-reference-save');
      apply.addEventListener('pointerdown', (event) => event.preventDefault());
      input.addEventListener('input', () => /** @type {HTMLInputElement | HTMLTextAreaElement} */ (input).setCustomValidity(''));
    }

    /** @param {boolean} doSave */
    function finishFromInput(doSave) {
      if (doSave && options.reference && input.value !== source && !referenceFields(options.reference, input.value)) {
        /** @type {HTMLInputElement | HTMLTextAreaElement} */ (input).setCustomValidity(options.reference === 'file' ? '请输入相对于当前库的文件路径。' : '请输入 HTTP 或 HTTPS 地址。');
        /** @type {HTMLInputElement | HTMLTextAreaElement} */ (input).reportValidity();
        input.focus({ preventScroll: true });
        return;
      }
      finish(doSave);
      if (options.topicId) focusTopic(options.topicId);
      else focusBoard();
    }

    editorSubmissions.set(input, () => finishFromInput(true));
    if (live) editorSubmissions.set(live.contentDOM, () => finishFromInput(true));
    input.addEventListener('keydown', (/** @type {KeyboardEvent} */ event) => {
      if (event.isComposing || event.keyCode === 229) return;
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
          changeTopic(options.topicId, topicCommand, '新主题', { editNew: true });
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
        finishFromInput(event.key !== 'Escape');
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
    /** @param {EventTarget | null} target */
    const belongsToEditor = (target) => pane.contains(/** @type {Node | null} */ (target)) || toolbar?.contains(/** @type {Node | null} */ (target)) || inkMenu?.panel.contains(/** @type {Node | null} */ (target)) || slash?.contains(/** @type {Node | null} */ (target))
      || Boolean(live && /** @type {Element | null} */ (target)?.closest?.('.suggestion-container, .menu, .modal-container'));
    /** @param {FocusEvent} options */
    const handleFocusOut = ({ relatedTarget }) => {
      if (editor === active && !belongsToEditor(relatedTarget)) finish();
    };
    input.addEventListener('blur', handleFocusOut);
    host.ownerDocument.addEventListener('pointerdown', (event) => {
      if (editor === active && !belongsToEditor(event.target)) finish();
    }, { capture: true, signal: lifecycle.signal });
    for (const surface of /** @type {HTMLElement[]} */ ([pane, toolbar].filter(Boolean))) {
      surface.addEventListener('focusout', handleFocusOut);
      surface.addEventListener('keydown', (event) => {
        if (event.target !== input && !live?.dom.contains(/** @type {Node | null} */ (event.target)) && event.key === 'Escape') {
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
  /** @param {string} side */
  function fitFields(side) {
    const kind = cardKind(node);
    if (kind === 'mindmap') {
      const mm = readMindmap(node.folio);
      return mm ? mindmapPatch(node, mm, mm) : null;
    }
    if (table) {
      const size = table.measure?.(false);
      return size?.width && size?.height ? { width: size.width, height: size.height } : null;
    }
    const picture = /** @type {(HTMLImageElement | (HTMLMediaElement & {naturalWidth?:never,naturalHeight?:never})) | null | undefined} */ (card?.querySelector('.folio-file-preview'));
    if (kind === 'file' && picture?.naturalWidth && picture.naturalHeight) {
      const shown = cropOf(node);
      const ratio = (picture.naturalHeight * shown.h) / (picture.naturalWidth * shown.w);
      const framed = node.folio?.showName !== false;
      const chromeW = framed ? FILE_CHROME.width : 0;
      const chromeH = (framed ? FILE_CHROME.height : 0) + (Number(node.folio?.descH) || 0);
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
   */
  /** @param {HTMLElement} body */
  function inertUntilSelected(body, when = () => true) {
    body.addEventListener('pointerdown', (event) => {
      if (ctx.selected || event.button !== 0 || event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return;
      if (ctx.boardOwnsPointer?.() || !when()) return;
      event.stopPropagation();
      event.preventDefault();
      // The click that ends this press comes right after its pointerup; no later click is touched.
      /** @param {MouseEvent} click */
      const swallow = (click) => { click.stopPropagation(); click.preventDefault(); };
      body.addEventListener('click', swallow, { capture: true, once: true });
      const win = /** @type {ViewWindow} */ (body.ownerDocument.defaultView);
      win.addEventListener('pointerup', () => win.setTimeout(() => body.removeEventListener('click', swallow, { capture: true }), 0),
        { capture: true, once: true });
      ctx.move?.(event);
    }, { capture: true });
  }

  // ---- Container body: a band under the title as tall as its text ----

  /** The band's height for its content: the editor while editing, else the rendered text. */
  function measureColumnBody() {
    if (!columnBody?.isConnected) return 0;
    if (editor) return Math.ceil(columnBody.offsetHeight);
    const text = /** @type {HTMLElement} */ (columnBody.querySelector('.folio-column-text'));
    if (!text) return 0;
    const style = getComputedStyle(columnBody);
    return Math.ceil(text.offsetHeight + parseFloat(style.paddingTop) + parseFloat(style.paddingBottom));
  }
  /** Record the band's height (no undo step of its own); the container restacks its cards. */
  /** @param {number} height */
  function fitColumnBody(height) {
    if (!height || Math.abs(height - columnBodyHeight(node)) <= 1) return;
    columnBody?.style.setProperty('--folio-column-body', height + 'px');
    patchVC({ descriptionHeight: height }, { history: false, layout: true });
  }
  /** Leave `folio.descriptionHeight` as `value` (absent when undefined), quietly, restacking the cards. */
  /** @param {number | undefined} value */
  function setColumnBodyHeight(value) {
    if (node.folio?.descriptionHeight === value) return;
    const folio = { ...node.folio };
    if (value === undefined) delete folio.descriptionHeight;
    else folio.descriptionHeight = value;
    patch({ folio }, { history: false, layout: true });
  }
  /**
   * The rendered body re-wraps when the container's width changes: fit the band then, and once
   * after the body was saved. Opening a canvas writes nothing (the first report only notes the width).
   */
  function watchColumnBody() {
    if (!columnBody) return;
    const win = /** @type {ViewWindow} */ (columnBody.ownerDocument.defaultView);
    const text = /** @type {HTMLElement} */ (columnBody.querySelector('.folio-column-text'));
    if (!win?.ResizeObserver || !text) return;
    /** @type {number} */
    let width;
    bodyWatch = new win.ResizeObserver(() => {
      if (editor || disposed || !text.isConnected) return;
      const next = Math.round(text.offsetWidth);
      const widened = width !== undefined && next !== width;
      width = next;
      if (!widened && !bodyRefit) return;
      // The rendered markdown can arrive after the first report: wait until the text has height.
      if (text.offsetHeight > 0) bodyRefit = false;
      fitColumnBody(measureColumnBody());
    });
    bodyWatch.observe(text);
  }

  function editColumnBody() {
    if (!ctx.selected) ctx.select?.();
    if (!columnBody) return false;
    // Growing while typing is quiet; saving makes one undo step back to before the edit.
    const mark = ctx.historyMark?.();
    const original = node.folio?.descriptionHeight;
    let measured = 0;
    let saved = false;
    const started = startEditor(columnBody, string(node.folio?.description), '编辑容器正文', (description) => {
      saved = true;
      const text = description.trim() ? description : undefined;
      const folio = { ...node.folio, description: text };
      if (text && measured) folio.descriptionHeight = measured;
      else delete folio.descriptionHeight;
      patch({ folio }, { base: mark?.source });
      bodyRefit = Boolean(text);
    }, {
      toolbar: true,
      onInput: () => {
        measured = measureColumnBody();
        fitColumnBody(measured);
      },
      // Left without a change: the canvas returns to exactly how it was.
      onFinish: () => {
        if (!saved && !ctx.restoreMark?.(mark ?? null)) setColumnBodyHeight(original);
      },
    });
    if (started) {
      measured = measureColumnBody();
      fitColumnBody(measured);
    }
    return started;
  }

  function edit() {
    if (editor) return true;
    const kind = cardKind(node);
    if (table) return table.edit();
    if (kind === 'swatch') {
      const anchor = ctx.toolAnchor?.('编辑色卡') || card;
      return showTools('swatch', '编辑色卡', anchor, swatchSettings);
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
      return startEditor(editTarget, source, kind === 'file' ? '文件路径' : '网址', (value) => {
        const fields = referencePatch(node, kind, value);
        if (fields) patch(fields);
      }, { singleLine: true, reference: kind });
    }
    if (!EDITABLE.has(kind) || !editTarget) return false;
    const field = kind === 'group' || kind === 'column' ? 'label' : 'text';
    return startEditor(editTarget, string(node[field]), `编辑${LABELS[kind]}`,
      (text, formatted) => patch({
        [field]: text,
        ...(kind === 'text' && formatted && !node.folio?.markdown ? { folio: { ...node.folio, markdown: true } } : {}),
      }), { singleLine: field === 'label', toolbar: CONVERTIBLE_TEXT.has(kind) });
  }

  function finish(save = true) {
    if (!editor) return false;
    const active = editor;
    editor = null;
    const value = active.input.value;
    const connected = active.input.isConnected;
    active.target.classList.remove('folio-editing-host');
    host.closest('.fc-frame')?.classList.remove('is-card-editing');
    active.removeUI?.();
    editorSubmissions.delete(active.input);
    if (active.live) editorSubmissions.delete(active.live.contentDOM);
    ctx.onEdit?.(false);
    // Text typed into live preview was seen rendered; keep rendering it after editing.
    const formatted = active.formatted || Boolean(active.live && hasMarkdownSyntax(value));
    if (save && active.source !== value) active.save(value, formatted);
    active.options.onFinish?.();
    if (connected) redraw();
    ctx.onToolsChange?.();
    // A text card left empty is removed; undo brings it back.
    if (!disposed && node.type === 'text' && CONVERTIBLE_TEXT.has(cardKind(node)) && isBlankText(node.text))
      window.setTimeout(() => ctx.removeIfBlank?.(), 0);
    return true;
  }

  /** @param {MouseEvent} event */
  function onClick(event) {
    const box = /** @type {Element} */ (event.target).closest?.('.folio-card-rendered input.task-list-item-checkbox');
    if (box && node.type === 'text' && EDITABLE.has(cardKind(node)) && !editor) {
      // The n-th rendered box is the n-th to-do line of the source.
      const boxes = [...(card?.querySelectorAll('.folio-card-rendered input.task-list-item-checkbox') || [])];
      const line = taskLines(node.text)[boxes.indexOf(box)];
      event.preventDefault();
      event.stopPropagation();
      if (line !== undefined) patch({ text: toggleTaskLine(node.text, line) });
      return;
    }
    const link = /** @type {HTMLAnchorElement} */ (/** @type {Element} */ (event.target).closest('.folio-card-rendered a'));
    if (!link) return;
    if (link.classList.contains('internal-link')) {
      const target = link.dataset.href || link.getAttribute('href') || '';
      event.preventDefault();
      event.stopPropagation();
      const sourcePath = /** @type {HTMLElement} */ (link.closest('[data-source-path]'))?.dataset.sourcePath;
      if (target) navigateFile(ctx, target, '', event.metaKey || event.ctrlKey, sourcePath);
    }
  }

  /** @param {PointerEvent} event */
  function onPointerDown(event) {
    if (/** @type {HTMLElement} */ (event.target).closest('.folio-card-rendered a, .folio-card-rendered button, .folio-card-rendered input')) {
      event.stopPropagation();
    }
  }

  /** @param {string} id */
  function topicInput(id) {
    if (editTopic(id, true) && editor?.options.topicId === id) return editor.input;
    return null;
  }

  /** @param {KeyboardEvent} event */
  function onKeyDown(event) {
    const id = /** @type {HTMLElement} */ (event.target).dataset?.topicId;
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
      const anchor = ctx.toolAnchor?.('主题操作') || topicRects.get(id)?.el;
      if (anchor) openTopicTools(anchor);
    }
    else if (action === 'edit') editTopic(id);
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
    else if (!event.repeat) changeTopic(id, action, '新主题', { editNew: true });
  }

  host.addEventListener('click', onClick);
  host.addEventListener('pointerdown', onPointerDown);
  host.addEventListener('keydown', onKeyDown);
  redraw();
  if (ctx.editing) edit();
  return {
    edit,
    editBody: () => cardKind(node) === 'column' && editColumnBody(),
    fitFields,
    columnGrowth() {
      if (table) return table.measure(true).height;
      const body = card.querySelector('.folio-card-body');
      return body && body.scrollHeight > body.clientHeight ? body.scrollHeight + 2 : undefined;
    },
    /** @param {Element} target */
    editFocusedTopic(target) {
      if (ctx.selected && !editor && selectedTopic && topicRects.get(selectedTopic)?.el === target) return editTopic(selectedTopic);
      return false;
    },
    finish: () => table ? table.finish() : finish(),
    syncSelection: () => table?.syncSelection(),
    /** @type {(e:ClipboardEvent,cut:boolean)=>boolean} */
    handleCopy: (e, cut) => copyTopics(e, cut) || (!cut && Boolean(table?.handleCopy(e))),
    /** @type {(e:ClipboardEvent,bundle:boolean)=>boolean} */
    handlePaste: (e, bundle) => pasteTopics(e, bundle) || (!bundle && Boolean(table?.handlePaste(e))),
    getTools,
    /** @param {string|null} color */
    previewInk(color) {
      previewPaint(color ? { ...node, folio: { ...node.folio, fontColor: color } } : node);
    },
    /** @param {string|null} color */
    previewFill(color) {
      if (color) host.dataset.styling = 'true';
      else delete host.dataset.styling;
      previewPaint(color ? { ...node, ...cardColorPatch(node, color, VERSION) } : node);
    },
    closeTools,
    isEditing: () => Boolean(editor) || table?.isEditing(),
    repositionEditor: () => { editor?.reposition?.(); table?.reposition?.(); },
    /** @param {CanvasNode} next @param {boolean} [selected] */
    update(next, selected = ctx.selected) {
      const changed = ['type', 'text', 'color', 'folio', 'file', 'url', 'label', 'background', 'backgroundStyle', 'subpath']
        .some((key) => node[key] !== next[key]);
      const selectionChanged = ctx.selected !== selected;
      node = next;
      ctx.selected = selected;
      if (!selected && selectionChanged) {
        selectedTopic = null;
        pickedTopics = new Set();
      }
      if (selectionChanged || (changed && !applying)) closeTools();
      if (changed) redraw();
      else if (cardKind(node) === 'calendar' && datedTaskSignature() !== taskSignature) redraw();
      else if (selectionChanged) paintSelection();
    },
    /** @param {string} id */
    topicRect(id) {
      const rect = topicRects.get(id);
      if (!rect) return null;
      const { x, y, width, height } = rect;
      return { x, y, width, height };
    },
    visibleTopics: () => topicRects.keys(),
    /** @param {string|string[]} id */
    focusMarqueeTopic(id) {
      const ids = Array.isArray(id) ? id : [id];
      selectTopic(ids[0]);
      pickedTopics = new Set(ids.slice(1));
      paintTopics();
      focusTopic(ids[0]);
    },
    dispose() {
      disposed = true;
      bodyWatch?.disconnect();
      closeTools();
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
      host.replaceChildren();
    },
  };
}

export {
  isBlankText, cardKind,
  addExtra, extraChange, extraRun, extractTopic, graftTopic, mindmapFromTopic, pruneExtras, locateTopic, topicLines, topicOutline,
  renderCard, submitCardEditor, newMindmapFields, mindmapFromOutline, newSwatchFields, swatchData, swatchPatch, textKindPatch, readMindmap, layoutMindmap, mindmapPatch, topicChange, safeUrl, surfaceColors, cardColors, cardColorPatch,
  referenceFields, referencePatch, markdownEdit, authoringShortcut, mapKeyboardAction, nextVisibleTopic,
};
