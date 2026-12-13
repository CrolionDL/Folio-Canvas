import { string } from "../core/values.ts";
import type { CanvasNode, FolioNodeData } from "../types/canvas.ts";
import type { PatchOptions } from "../types/card.ts";
import type { ViewWindow } from "../types/host.ts";
import { art } from "../ui/art.ts";
import { button, control, element } from "../ui/buttons.ts";
import {
  CLASSIC, colorField, GRAPHITE, LIGHT, NEUTRALS, paletteOptions, type SetColor,
} from "../ui/color-controls.ts";
import { nearestColorName, randomNamedColor } from "../ui/colors.ts";
import { optionStrip } from "../ui/controls.ts";
import { cardTone, families, readable, swatch, VERSION } from "../ui/palette.ts";

type BorderChoice = "" | NonNullable<FolioNodeData["border"]>;
type Tone = typeof families[number]["tones"][number];
type PatchFolio = (data: FolioNodeData, options?: PatchOptions) => void;
type RibbonOptions = {
  background?: string;
  current?: string;
  label: string;
  reset: string;
  choose: (value?: string) => boolean | void;
  preview: (value: string | null) => void;
  foreground?: string;
};
type SwatchChanges = {
  name?: string;
  color?: string;
};
type CardMedia = {
  image?: HTMLImageElement;
  video?: HTMLVideoElement;
  desc?: HTMLElement;
  link?: HTMLElement;
  zoom?: HTMLElement;
  gif?: boolean;
  read?: () => Promise<ArrayBuffer>;
};
const SVG = 'http://www.w3.org/2000/svg';
// 文本 is one card with two looks: a card (folio.kind note, the default) or frameless text (folio.kind
// text). The 文本类型 menu lists 文本 once; its look is chosen in the 边框 panel.
const TEXT_KINDS: [import("../types/canvas.ts").CardKind,string][] = [['note', '文本'], ['sticky', '便签'], ['callout', '提示框'], ['checklist', '待办清单']];
const CONVERTIBLE_TEXT = new Set(['text', ...TEXT_KINDS.map(([kind]) => kind)]);
const TEXT_STYLE_KINDS = new Set([...CONVERTIBLE_TEXT, 'group', 'column']);
const TEXT_ALIGNMENT: [""|"left"|"center"|"right",string][] = [['', '跟随主题'], ['left', '左对齐'], ['center', '居中'], ['right', '右对齐']];
const FONTS: Record<string,string> = {
  sans: 'var(--font-interface, sans-serif)',
  serif: 'Georgia, "Times New Roman", serif',
  mono: 'var(--font-monospace, monospace)',
};
const WIDTHS = [1, 2, 3, 4, 6];
const RADII = [0, 7, 14, 24];
const SHADOWS = ['none', 'soft', 'lifted'];
const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'svg', 'bmp'];
const VIDEO_EXTENSIONS = ['mp4', 'webm', 'mov'];
const isImagePath = (path: string|undefined) => typeof path === 'string' && IMAGE_EXTENSIONS.includes((path.split('.').at(-1) as string).toLowerCase());
// What a framed file card adds around its picture: body padding and the file-name line.
const FILE_CHROME = { width: 26, height: 53 };
const EDITABLE = new Set(['note', 'text', 'sticky', 'callout', 'checklist', 'group', 'column']);
const REFERENCE_TYPES = new Set(['file', 'link', 'bookmark']);
const LABELS: Record<string,string> = { note: '文本', text: '文本', sticky: '便签', callout: '标注', checklist: '待办清单', group: '群组', column: '容器' };
const SUPPORTED = new Set([...EDITABLE, 'file', 'link', 'bookmark', 'mindmap', 'swatch', 'table', 'drawing', 'kanban', 'calendar']);
/** True for text with nothing in it but whitespace and empty to-do boxes. */
function isBlankText(text: string|undefined) {
  return /^(?:\s*(?:[-*+]\s+\[[ xX]?\]|[-*+])?\s*)*$/.test(String(text ?? ''));
}

/** A preset canvas colour ('1'–'6') as CSS, or a custom colour as given. */
const presetColor = (value: string|undefined) => (/^[1-6]$/.test(String(value)) ? CLASSIC[Number(value) - 1][1] : safeColor(value) || '');

function svg<K extends keyof SVGElementTagNameMap>(parent: Element, tag: K, attributes: Record<string,string|number> = {}) {
  const el = parent.ownerDocument.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) el.setAttribute(name, String(value));
  parent.append(el);
  return el;
}

function cardKind(node: CanvasNode) {
  const kind = string(node.folio?.kind);
  if (!kind && node.type === 'text') return 'note';
  return kind || node.type;
}

function safeColor(value: unknown) {
  const color = string(value).trim();
  const variable = /^var\(\s*--(?:[a-z0-9_-]+)\s*\)$/i;
  const literal = /^(?:#[\da-f]{3,8}|[a-z]{3,25}|(?:rgba?|hsla?|oklch|lab|lch)\([\d.,/%\s+\-a-z]+\))$/i;
  return variable.test(color) || literal.test(color) ? color : '';
}

function palette(node: CanvasNode) {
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

function defaultBorder(kind: string, node: CanvasNode | null = null) {
  // A bare picture is a picture, not a card: it has no frame until one is chosen.
  if (kind === 'file' && node && isBarePicture(node)) return 'none';
  return ['text', 'sticky', 'callout', 'mindmap', 'swatch', 'table', 'drawing'].includes(kind) ? 'none' : 'solid';
}

function isBarePicture(node: CanvasNode) {
  return node.folio?.showName === false && isImagePath(string(node.file));
}

function borderPaint(node: CanvasNode) {
  return safeColor(node.folio?.borderColor) || (cardTone(node) ? 'var(--folio-card-accent)' : GRAPHITE);
}

function cardBorder(host: HTMLElement, node: CanvasNode, kind: string) {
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
  const attrs: Record<string, string | number> = {
    x: '0.5%', y: '0.5%', width: '99%', height: '99%', rx: typeof radius === 'number' && RADII.includes(radius) ? radius : 7, fill: 'none',
    stroke: style === 'none' ? 'var(--background-modifier-border-hover, #9CA3AF)'
      : borderPaint(node),
    'stroke-width': style === 'none' ? 1 : width,
  };
  if (style !== 'solid') attrs['stroke-dasharray'] = style === 'none' ? '4 4' : '6 4';
  const outline = svg(frame, 'rect', attrs);
  outline.style.setProperty('--folio-card-stroke-width', `${attrs['stroke-width']}px`);
}

function fontColorValue(node: CanvasNode, kind: string, colors = palette(node)) {
  return safeColor(node.folio?.fontColor) || (kind === 'text' && colors.accent ? 'auto' : 'var(--text-normal)');
}

// Preview only paints the existing surface. No redraw, editor teardown or document mutation.
function paintColors(card: HTMLElement, node: CanvasNode, kind: string) {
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

function applyAppearance(card: HTMLElement, node: CanvasNode, kind: string) {
  const folio = node.folio || {};
  paintColors(card, node, kind);
  if (typeof folio.fontFamily === 'string' && Object.hasOwn(FONTS, folio.fontFamily)) card.style.fontFamily = FONTS[folio.fontFamily];
  if (typeof folio.fontSize === 'number' && folio.fontSize >= 8 && folio.fontSize <= 144) {
    card.style.setProperty('--folio-card-font-size', `${folio.fontSize}px`);
  }
  if (typeof folio.radius === 'number' && RADII.includes(folio.radius)) card.style.borderRadius = `${folio.radius}px`;
  if (folio.shadow && SHADOWS.includes(folio.shadow) && folio.shadow !== 'none') card.dataset.shadow = folio.shadow;
}

function selectField(parent: HTMLElement, label: string, values: string[][], current: string, change: SetColor) {
  const field = element(parent, 'label', 'folio-card-field');
  element(field, 'span', null, label);
  const select = control(element(field, 'select'));
  for (const [key, name] of values) element(select, 'option', null, name).value = key;
  select.value = String(current ?? '');
  if (select.selectedIndex < 0 && select.options.length) select.selectedIndex = 0;
  select.addEventListener('change', () => change(select.value));
  return select;
}

function borderStyleStrip(parent: HTMLElement, title: string, field: string, value: BorderChoice, change: (style:BorderChoice)=>void, { withDefault = false } = {}) {
  const styles: ["solid"|"dashed"|"none",string][] = [['solid', '实线'], ['dashed', '虚线'], ['none', '无边框']];
  const options: import("../ui/controls.ts").StripOption<BorderChoice>[] = styles.map(([style, label]) => ({ value: style, label, art: art.border(style), text: label }));
  if (withDefault) options.unshift({ value: '', label: '主题默认', art: art.themeDefault(), text: '默认' });
  return optionStrip(parent, { title, field, value, options, onChange: change, tiles: true });
}

function borderWidthStrip(parent: HTMLElement, title: string, field: string, value: number|undefined, change: (width:number|"")=>void, { withDefault = false } = {}) {
  const options: import("../ui/controls.ts").StripOption<number|"">[] = WIDTHS.map((width) => ({ value: width, label: `${width} px`, art: art.weight(width) }));
  if (withDefault) options.unshift({ value: '', label: '主题默认', art: art.themeDefault() });
  return optionStrip(parent, { title, field, value: value ?? '', options, onChange: change });
}

function fontSizeStrip(parent: HTMLElement, title: string, field: string, value: number|undefined, sizes: number[], emptyLabel: string, change: (size:number|"")=>void) {
  const values = [...new Set([...sizes, value].filter((size): size is number => typeof size === 'number' && Number.isFinite(size)))].sort((a, b) => a - b);
  return optionStrip(parent, {
    title, field, value: value ?? '', wrap: true, compact: true,
    options: [{ value: '', label: emptyLabel === '默认' ? '主题字号' : emptyLabel, text: emptyLabel },
      ...values.map((size) => ({ value: size, label: `${size} px`, text: String(size) }))],
    onChange: change,
  });
}

// Shared across popovers in this window, separate for each colour role. Browsing
// colours must never touch the canvas, history, or the vault's settings file.
const colorHistory: Map<string,{recent:Tone[],group:typeof families[number]}> = new Map();

function colorRibbon(parent: HTMLElement, role: string, { background, current, label, reset, choose, preview, foreground }: RibbonOptions) {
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
  const shade: (tone:Tone)=>string = tone => swatch(tone, role, bg, foreground);
  const initial = current && /^#[\da-f]{6}$/i.test(current) && families.flatMap(g => g.tones).find(t => shade(t) === current.toUpperCase());
  let selected: Tone | null = initial || null;
  let group = (initial && families.find(g => g.tones.includes(initial))) || history.group;
  let fallback = current === 'var(--text-normal)' ? '默认文字' : current === 'auto' ? '随卡片' : current || reset;
  let hovering: HTMLElement | null;

  function restore() {
    if (hovering) preview(null);
    hovering = null;
    status.textContent = selected?.label || fallback;
  }
  function apply(tone: Tone|null) {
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
        (field.closest('[role="dialog"]') as HTMLElement)?.focus({ preventScroll: true });
      }
      paint();
    }
  }
  function pick(container: HTMLElement, tone: Tone, compact: boolean) {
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
    const items: HTMLElement[] = ([...strip.children] as HTMLElement[]);
    const delta = event.key === 'ArrowLeft' ? -1 : 1;
    items[(items.indexOf((event.target as HTMLElement)) + delta + items.length) % items.length].focus();
  });
  field.dataset.role = role;
  paint();
  return { restore, legacy(value: string) {
    selected = null;
    fallback = value ? '原有配色' : reset;
    paint();
  } };
}

// Resolve theme variables and color-mix on the actual surface before deriving
// ink. Transparent text uses the first opaque parent (usually the stage).
function surfaceHex(card: HTMLElement, prop: "backgroundColor"|"color" = 'backgroundColor') {
  const win = (card.ownerDocument.defaultView as ViewWindow);
  for (let el = (card as HTMLElement | null); el; el = el.parentElement) {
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

function originalColors(drawer: HTMLElement) {
  const group = element(drawer, 'details', 'folio-original-colors');
  element(group, 'summary', null, '原有配色与自定义');
  return group;
}

function appearanceSettings(drawer: HTMLElement, node: CanvasNode, kind: string, type: string, patchColor: SetColor, patchFolio: PatchFolio, changeLook: (look:"note"|"text")=>void, paint: ()=>ReturnType<typeof colorRibbon>) {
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
    borderStyleStrip(drawer, '边框样式', 'border', folio.border || defaultBorder(kind, node), (border) => patchFolio({ border: border || undefined }));
    borderWidthStrip(drawer, '边框粗细', 'borderWidth', folio.borderWidth ?? (kind === 'group' ? 2 : 1),
      (width) => patchFolio({ borderWidth: Number(width) }));
  } else if (type === 'font') {
    optionStrip(drawer, {
      title: '字体', field: 'fontFamily', value: folio.fontFamily || '',
      options: [['', '主题字体', 'inherit'], ['sans', '无衬线', FONTS.sans], ['serif', '衬线', FONTS.serif], ['mono', '等宽', FONTS.mono]]
        .map(([value, label, family]) => ({ value, label, art: art.glyph('Aa', { fontFamily: family }), text: label })),
      tiles: true,
      onChange: (fontFamily) => patchFolio({ fontFamily: fontFamily || undefined }),
    });
    fontSizeStrip(drawer, '字号', 'fontSize', folio.fontSize, [12, 14, 16, 18, 20, 24, 28, 32, 48, 64], '默认',
      (value) => patchFolio({ fontSize: value ? Number(value) : undefined }));
    if (CONVERTIBLE_TEXT.has(kind)) {
      optionStrip(drawer, {
        title: '正文对齐', field: 'textAlign', value: folio.textAlign || '',
        options: TEXT_ALIGNMENT.map(([value, label]) => ({ value, label, art: value ? art.textAlign(value) : art.themeDefault() })),
        onChange: (textAlign) => patchFolio({ textAlign: textAlign || undefined }),
      });
    }
  }

  const ribbon = paint();
  const group = originalColors(drawer);
  const sync: (apply:(value:string,variant?:string)=>boolean|void)=>SetColor = apply => (value, variant) => {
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
    ], sync(color => patchFolio({ borderColor: color === GRAPHITE ? undefined : color })));
  } else {
    colorField(group, '文字颜色', { value: fontColorValue(node, kind) }, [
      ['', [['var(--text-normal)', '默认文字'], ['auto', '自动（随卡片）']]],
      ['', [graphite, ...neutrals]],
      ['浅色', paletteOptions(LIGHT.map(([name, , , ink]) => [name, ink]), '浅色')],
      ['经典', paletteOptions(CLASSIC, '经典')],
    ], sync(fontColor => patchFolio({ fontColor })));
  }
}

function cardColors(drawer: HTMLElement, node: Pick<CanvasNode,"color"|"folio">, change: SetColor, batchPreview?: (sample:string|null)=>void) {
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
  const numbered = (colors: string[][], variant: string, label: string) => colors.map(([name, shade], index) =>
    [String(index + 1), `${label} ${name}`, shade, variant]);
  colorField(drawer, '卡片颜色', { value: string(node.color), variant: node.folio?.palette || 'light' }, [
    ['', [['', '默认颜色']]],
    ['浅色', [...numbered(LIGHT, 'light', '浅色'), [GRAPHITE, '石墨灰', '#EDEDED']]],
    ['经典', [...numbered(CLASSIC, 'classic', '经典'), ...paletteOptions(NEUTRALS, '经典')]],
  ], change);
}

function cardColorPatch(node: CanvasNode, color: string|undefined, variant?: string) {
  const value = color || undefined;
  const palette = variant === VERSION ? VERSION : variant === 'classic' ? 'classic' :
    variant === 'light' && node.folio?.palette === 'light' ? 'light' : undefined;
  return {
    color: value,
    ...(node.folio?.palette !== palette ? { folio: { ...node.folio, palette } } : {}),
  };
}

function swatchColor(value: string|undefined) {
  const color = string(value).trim();
  return /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(color) ? color.toUpperCase() : '';
}

/** A new swatch starts on a random traditional colour; its name line follows the colour until renamed. */
function newSwatchFields(random = Math.random): import("../types/canvas.ts").TextCardFields<"swatch"> & { width: number; height: number } {
  const { hex, name } = randomNamedColor('', random);
  return { type: 'text', text: `### 🎨 ${hex}\n${name}`, width: 168, height: 168, folio: { kind: 'swatch', color: hex } };
}

function swatchSource(node: CanvasNode) {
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

function swatchData(node: CanvasNode) {
  const source = swatchSource(node);
  return {
    color: safeColor(node.folio?.color) || safeColor(node.color),
    name: typeof node.folio?.name === 'string' ? node.folio.name : source?.name?.[2] || '',
    description: source ? source.rest.slice(source.name?.[0].length || 0) : string(node.text),
  };
}

function swatchPatch(node: CanvasNode, changes: SwatchChanges) {
  const current = swatchData(node);
  const color = swatchColor(changes.color);
  const name = typeof changes.name === 'string' ? changes.name.trim() : undefined;
  const fields: SwatchChanges = {};
  if (color && color !== swatchColor(current.color)) fields.color = color;
  if (name !== undefined && name !== current.name && !/[\r\n]/.test(name)) fields.name = name;
  if (!Object.keys(fields).length) return null;
  // A name the user never set (no `folio.name`: new swatches, and swatches whose name line was
  // generated) follows the colour in the text line without becoming a stored name. A name chosen
  // in Folio stays.
  let lineName = fields.name;
  if (fields.color && name === undefined && typeof node.folio?.name !== 'string' && current.name)
    lineName = nearestColorName(fields.color);
  const patch: Partial<CanvasNode> = { folio: { ...node.folio, ...fields } };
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

function textKindPatch(node: CanvasNode, kind: import("../types/canvas.ts").CardKind) {
  const current = cardKind(node);
  if (node.type !== 'text' || kind === current || !CONVERTIBLE_TEXT.has(kind) ||
    !CONVERTIBLE_TEXT.has(current)) return null;
  return { folio: { ...node.folio, kind } };
}

function safeUrl(value: string) {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) ? url : null;
  } catch {
    return null;
  }
}

function referenceFields(kind: string, raw: string) {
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

function referencePatch(_node: CanvasNode, kind: string, value: string) {
  return referenceFields(kind, value);
}

export {
  appearanceSettings, applyAppearance, borderPaint, borderStyleStrip, borderWidthStrip, cardBorder,
  cardColorPatch, cardColors, cardKind, colorRibbon, CONVERTIBLE_TEXT, defaultBorder, EDITABLE,
  FILE_CHROME, fontSizeStrip, IMAGE_EXTENSIONS, isBarePicture, isBlankText, isImagePath, LABELS,
  newSwatchFields, paintColors, palette, presetColor, RADII, REFERENCE_TYPES, referenceFields,
  referencePatch, safeColor, safeUrl, selectField, SHADOWS, SUPPORTED, surfaceHex, svg, swatchColor,
  swatchData, swatchPatch, TEXT_ALIGNMENT, TEXT_KINDS, TEXT_STYLE_KINDS, textKindPatch,
  VIDEO_EXTENSIONS, type CardMedia, type SwatchChanges,
};
