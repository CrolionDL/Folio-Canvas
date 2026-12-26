import { t } from "../i18n/index.ts";
import { string } from "../core/values.ts";
import type { CanvasNode, FolioNodeData } from "../types/canvas.ts";
import type { PatchOptions } from "../types/card.ts";
import type { ViewWindow } from "../types/host.ts";
import { art } from "../ui/art.ts";
import { button, control, element } from "../ui/buttons.ts";
import {
  CLASSIC, classicColor, GRAPHITE, GRAPHITE_NIGHT, LIGHT, LIGHT_NIGHT, NEUTRALS,
  type SetColor, type Shade,
} from "../ui/color-controls.ts";
import { nearestColorName, randomNamedColor } from "../ui/colors.ts";
import { optionStrip } from "../ui/controls.ts";
import { cardTone, contrast, families, readable, swatch, VERSION } from "../ui/palette.ts";
import { modeOf } from "../board/theme-scope.ts";

type BorderChoice = "" | NonNullable<FolioNodeData["border"]>;
type Tone = typeof families[number]["tones"][number];
type PatchFolio = (data: FolioNodeData, options?: PatchOptions) => void;
type RibbonOptions = {
  background?: string;
  current?: string;
  /** The palette marker stored with a card background. */
  variant?: string;
  label: string;
  reset: string;
  /** Names a second reset that stores `auto`: text takes the hue of its card. */
  match?: string;
  choose: (value?: string, variant?: string) => boolean | void;
  preview: (value: string | null, variant?: string) => void;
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
// Note is one card with two looks: a card (folio.kind note, the default) or frameless text (folio.kind
// text). The Text type menu lists Note once; its look is chosen in the Border panel.
const TEXT_KINDS = (): [import("../types/canvas.ts").CardKind,string][] => [['note', t("card.note")], ['sticky', t("card.stickyNote")], ['callout', t("card.callout")], ['checklist', t("card.checklist")]];
const CONVERTIBLE_TEXT = new Set(['text', ...TEXT_KINDS().map(([kind]) => kind)]);
const TEXT_STYLE_KINDS = new Set([...CONVERTIBLE_TEXT, 'group', 'column']);
const TEXT_ALIGNMENT = (): [""|"left"|"center"|"right",string][] => [['', t("card.followTheme")], ['left', t("card.alignLeft")], ['center', t("card.center")], ['right', t("card.alignRight")]];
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
const LABELS = (): Record<string,string> => ({ note: t("card.note"), text: t("card.note"), sticky: t("card.stickyNote"), callout: t("card.calloutLabel"), checklist: t("card.checklist"), group: t("card.group"), column: t("card.container") });
const SUPPORTED = new Set([...EDITABLE, 'file', 'link', 'bookmark', 'mindmap', 'swatch', 'table', 'drawing', 'kanban', 'calendar']);
/** True for text with nothing in it but whitespace and empty to-do boxes. */
function isBlankText(text: string|undefined) {
  return /^(?:\s*(?:[-*+]\s+\[[ xX]?\]|[-*+])?\s*)*$/.test(String(text ?? ''));
}

/** A preset canvas colour ('1'–'6') as CSS, or a custom colour as given. */
const presetColor = (value: string|undefined) => (/^[1-6]$/.test(String(value)) ? classicColor(Number(value)) : safeColor(value) || '');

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
    const [, fill, accent, ink] = LIGHT()[index];
    return { fill, accent, ink };
  }
  const accent = index !== -1 ? classicColor(index + 1) : safeColor(node.color);
  if (accent.toUpperCase() === GRAPHITE) return { accent, fill: '#EDEDED', ink: GRAPHITE };
  if (NEUTRALS().some(([, value]) => value === accent.toUpperCase())) return { accent, fill: accent };
  if (!accent) return {};
  return {
    accent,
    fill: `color-mix(in srgb, ${accent} 46%, var(--background-primary))`,
    ink: `color-mix(in srgb, ${accent} 71%, var(--text-normal))`,
  };
}

/**
 * The dark-mode shade of a soft numbered colour or of graphite: these are plugin colours, so the dark
 * mode gets values of its own rather than a mix with the background.
 */
function softNight(node: CanvasNode): Shade | undefined {
  if (cardTone(node)) return undefined;
  if (/^[1-6]$/.test(node.color ?? '')) return node.folio?.palette === 'classic' ? undefined : LIGHT_NIGHT[Number(node.color) - 1];
  return safeColor(node.color).toUpperCase() === GRAPHITE ? GRAPHITE_NIGHT : undefined;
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
  return safeColor(node.folio?.borderColor) || (cardTone(node) ? 'var(--folio-card-accent)' : 'var(--folio-frame-line)');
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
    x: 0, y: 0, width: '100%', height: '100%', rx: typeof radius === 'number' && RADII.includes(radius) ? radius : 7, fill: 'none',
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
  const night = kind !== 'mindmap' ? softNight(node) : undefined;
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
  } else if (night) {
    for (const [key, value] of Object.entries(night)) card.style.setProperty('--folio-night-' + key, value);
  }
  const colors = kind === 'mindmap' ? {} : palette(node);
  // A recipe or a soft colour keeps both its day and night colours; the stylesheet picks one for the mode.
  const prefix = tone || night ? '--folio-day-' : '--folio-card-';
  for (const [token, value] of Object.entries(colors)) if (typeof value === 'string') card.style.setProperty(prefix + token, value);
  // A soft colour's accent is too pale to mark anything inside the card: mixed with its ink it is the same hue, deeper.
  card.toggleAttribute('data-soft-accent', Boolean(night || (tone && tone.familyId === 'light')));
  if (colors.fill) card.dataset.fill = night ? 'soft' : 'defined';
  const textColor = fontColorValue(node, kind, colors);
  card.toggleAttribute('data-explicit-ink', Boolean(folio.fontColor && textColor !== 'auto'));
  if (tone && (!folio.fontColor || textColor === 'auto')) {
    card.style.color = kind === 'text' || textColor === 'auto' ? 'var(--folio-card-ink)' : 'var(--folio-card-body)';
  } else if (textColor === 'auto' && colors.ink) card.dataset.automaticInk = 'true';
  else if (folio.fontColor && textColor !== 'auto') card.style.color = textColor;
  const neutralFill = colors.fill?.toUpperCase();
  if (!tone && !night && NEUTRALS().some(([, fill]) => fill === neutralFill)) card.dataset.neutralFill = neutralFill;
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
  if (kind === 'sticky' && folio.shadow === 'none') card.classList.add('folio-no-shadow');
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
  const styles: ["solid"|"dashed"|"none",string][] = [['solid', t("card.solid")], ['dashed', t("card.dashed")], ['none', t("card.noBorder")]];
  const options: import("../ui/controls.ts").StripOption<BorderChoice>[] = styles.map(([style, label]) => ({ value: style, label, art: art.border(style), text: label }));
  if (withDefault) options.unshift({ value: '', label: t("card.themeDefault"), art: art.themeDefault(), text: t("card.default") });
  return optionStrip(parent, { title, field, value, options, onChange: change, tiles: true });
}

function borderWidthStrip(parent: HTMLElement, title: string, field: string, value: number|undefined, change: (width:number|"")=>void, { withDefault = false } = {}) {
  const options: import("../ui/controls.ts").StripOption<number|"">[] = WIDTHS.map((width) => ({ value: width, label: `${width} px`, art: art.weight(width) }));
  if (withDefault) options.unshift({ value: '', label: t("card.themeDefault"), art: art.themeDefault() });
  return optionStrip(parent, { title, field, value: value ?? '', options, onChange: change });
}

function fontSizeStrip(parent: HTMLElement, title: string, field: string, value: number|undefined, sizes: number[], emptyLabel: string, change: (size:number|"")=>void) {
  const values = [...new Set([...sizes, value].filter((size): size is number => typeof size === 'number' && Number.isFinite(size)))].sort((a, b) => a - b);
  return optionStrip(parent, {
    title, field, value: value ?? '', wrap: true, compact: true,
    options: [{ value: '', label: t("card.themeFontSize"), text: emptyLabel },
      ...values.map((size) => ({ value: size, label: `${size} px`, text: String(size) }))],
    onChange: change,
  });
}

// A colour outside the recipes: the classic hues, graphite, white and black. A card background stores
// the hues by number, so they follow the colour scheme; text and borders store the hex.
type Plain = { label: string, family: string, value: string, variant?: string };
type Choice = Tone | Plain;
type ColorGroup = { name: string, tones: Choice[] };
const isPlain = (choice: Choice): choice is Plain => 'value' in choice;

function classicGroup(role: string): ColorGroup {
  const background = role === 'color';
  const plain = (label: () => string, value: string, variant?: string): Plain =>
    ({ get label() { return label(); }, get family() { return t("card.classic"); }, value, variant });
  return {
    get name() { return t("card.classic"); },
    tones: [
      ...CLASSIC().map(([, hex], i) => plain(() => CLASSIC()[i][0], background ? String(i + 1) : hex, background ? 'classic' : undefined)),
      ...(role === 'border' ? [] : [plain(() => t("card.graphiteGray"), GRAPHITE)]),
      // White as a background is already the first light colour.
      ...NEUTRALS().flatMap(([, hex], i) => background && i === 0 ? [] : [plain(() => NEUTRALS()[i][0], hex)]),
    ],
  };
}

// Shared across popovers in this window, separate for each colour role. Browsing
// colours must never touch the canvas, history, or the vault's settings file.
const colorHistory: Map<string,{recent:Choice[],group:ColorGroup,groups:ColorGroup[]}> = new Map();

/** Every colour a panel offers: the groups, the last three picks, and any other colour through the picker. */
function colorRibbon(parent: HTMLElement, role: string, { background, current, variant: currentVariant, label, reset, match, choose, preview, foreground }: RibbonOptions) {
  const field = element(parent, 'div', 'folio-ribbon');
  // Text inside a line keeps to the recipes: the system picker would take the editor's selection away.
  const inline = role === 'inline' || role === 'highlight';
  let history = colorHistory.get(role);
  if (!history) {
    const groups: ColorGroup[] = inline ? families : [...families, classicGroup(role)];
    colorHistory.set(role, history = { recent: [], group: groups[0], groups });
  }
  const { groups } = history;
  const memory = history;
  const row = element(field, 'div', 'folio-ribbon-row');
  element(row, 'span', 'folio-popover-label', label);
  const resets = element(row, 'div', 'folio-ribbon-resets');
  const clear = button(resets, reset, () => apply(null), 'folio-ribbon-reset');
  const matching = match ? button(resets, match, () => apply('auto'), 'folio-ribbon-match') : null;
  const tabs = element(field, 'div', 'folio-ribbon-tabs');
  const strip = element(field, 'div', 'folio-ribbon-strip');
  strip.setAttribute('role', 'group');
  strip.setAttribute('aria-label', label);
  const footer = element(field, 'div', 'folio-ribbon-row');
  const recent = element(footer, 'div', 'folio-ribbon-recent');
  const status = element(footer, 'span', 'folio-ribbon-status');
  const dark = modeOf(parent) === 'dark';
  const bg = background || (dark ? '#1C1C1C' : '#FFFFFF');
  const valueOf = (choice: Choice): string => isPlain(choice) ? choice.value : swatch(choice, role, bg, foreground);
  const variantOf = (choice: Choice) => isPlain(choice) ? choice.variant : role === 'color' ? VERSION : undefined;
  // Only an explicit marker makes a stored background a recipe or a classic colour, never its value.
  const marker = role === 'color' && currentVariant !== 'light' ? currentVariant : undefined;
  let selected: Choice | null = (current && groups.flatMap(g => g.tones)
    .find(choice => valueOf(choice).toUpperCase() === current.toUpperCase() && variantOf(choice) === marker)) || null;
  let group = (selected && groups.find(g => g.tones.includes(selected as Choice))) || memory.group;
  /** The stored value when it is none of the choices: a picked colour, an older number, or a keyword. */
  let other = selected ? '' : current || '';
  let hovering: HTMLElement | null;
  let custom: HTMLInputElement | undefined;

  function name() {
    if (selected) return selected.label;
    if (other === 'mixed') return t("card.multipleColors");
    if (other === 'var(--text-normal)') return t("card.defaultText");
    if (role === 'color' && /^[1-6]$/.test(other)) return LIGHT()[Number(other) - 1][0];
    return /^#/.test(other) ? other.toUpperCase() : '';
  }
  function restore() {
    if (hovering) preview(null);
    hovering = null;
    status.textContent = name();
  }
  function apply(choice: Choice|string|null) {
    restore();
    const picked = typeof choice === 'string' ? null : choice;
    if (choose(picked ? valueOf(picked) : (choice as string|null) ?? undefined, picked ? variantOf(picked) : undefined) === false) return;
    selected = picked;
    other = typeof choice === 'string' ? choice : '';
    if (picked) {
      memory.recent = [picked, ...memory.recent.filter(t => t !== picked)].slice(0, 3);
      memory.group = group = groups.find(g => g.tones.includes(picked)) || group;
    }
    if (field.isConnected) {
      // Replacing the focused chip would otherwise route Escape to the canvas.
      if (field.contains(field.ownerDocument.activeElement)) {
        (field.closest('[role="dialog"]') as HTMLElement)?.focus({ preventScroll: true });
      }
      paint();
    }
  }
  function look(choice: Choice): { fill: string, ink: string, edge: string } {
    const value = valueOf(choice);
    if (role !== 'color') {
      // White on a white card (or black on a dark one) shows on the opposite ground.
      const hidden = isPlain(choice) && contrast(value, bg) < 1.3;
      const fill = role === 'highlight' ? value : hidden ? readable(value, value) : bg;
      return { fill, ink: role === 'border' || role === 'highlight' ? readable(fill, '#222222') : value,
        edge: role === 'border' ? value : 'var(--background-modifier-border)' };
    }
    if (!isPlain(choice)) {
      const sample = dark ? choice.night : choice.day;
      return { fill: sample.fill, ink: sample.ink, edge: sample.accent };
    }
    const sample = { color: value, folio: { palette: choice.variant } } as CanvasNode;
    const shades = (dark && softNight(sample)) || palette(sample);
    return { fill: shades.fill || value, ink: shades.ink || readable(value, '#222222'), edge: shades.accent || value };
  }
  function pick(container: HTMLElement, choice: Choice, compact: boolean) {
    const chip = button(container, '', () => apply(choice), 'folio-bookmark',
      (compact ? t("card.recentPrefix") : '') + choice.family + ' ' + choice.label);
    const value = valueOf(choice);
    const { fill, ink, edge } = look(choice);
    chip.style.setProperty('--bookmark-bg', compact && role !== 'color' ? value : fill);
    chip.style.setProperty('--bookmark-ink', ink);
    chip.style.setProperty('--bookmark-edge', edge);
    if (!compact) {
      element(chip, 'span', '', choice.label);
      chip.dataset.fcTip = 'off'; // Its name is on it, its family on the tab above.
      chip.setAttribute('aria-pressed', String(selected === choice));
    }
    const enter = () => {
      hovering = chip;
      status.textContent = t("card.preview") + choice.label;
      preview(value, variantOf(choice));
    };
    const leave = () => { if (hovering === chip) restore(); };
    chip.addEventListener('pointerenter', enter);
    chip.addEventListener('pointerleave', leave);
    chip.addEventListener('focus', enter);
    chip.addEventListener('blur', leave);
  }
  function paint() {
    restore();
    clear.setAttribute('aria-pressed', String(!selected && !other));
    matching?.setAttribute('aria-pressed', String(other === 'auto'));
    for (const [i, tab] of Array.from(tabs.children).entries()) tab.setAttribute('aria-pressed', String(group === groups[i]));
    strip.replaceChildren();
    for (const choice of group.tones) pick(strip, choice, false);
    recent.replaceChildren();
    if (memory.recent.length) element(recent, 'span', '', t("card.recent"));
    for (const choice of memory.recent) pick(recent, choice, true);
    if (custom) {
      const picked = /^#[\da-f]{6}$/i.test(other);
      if (picked) custom.value = other;
      (custom.parentElement as HTMLElement).toggleAttribute('data-picked', picked);
      custom.style.setProperty('--bookmark-bg', picked ? other : '');
    }
  }
  for (const entry of groups) button(tabs, entry.name, () => {
    memory.group = group = entry;
    paint();
  });
  if (!inline) {
    const well = element(footer, 'label', 'folio-ribbon-custom');
    element(well, 'span', null, t("board.custom"));
    const input = custom = control(element(well, 'input'));
    input.type = 'color';
    input.setAttribute('aria-label', t("color.customFor", { title: label }));
    input.addEventListener('input', () => {
      hovering = input;
      status.textContent = input.value.toUpperCase();
      input.style.setProperty('--bookmark-bg', input.value);
      preview(input.value);
    });
    input.addEventListener('change', () => apply(input.value));
    input.addEventListener('blur', () => { if (hovering === input) paint(); });
  }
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
  return { restore };
}

// Resolve theme variables and color-mix on the actual surface before deriving
// ink. Transparent text uses the first opaque parent (usually the stage).
function surfaceHex(card: HTMLElement, prop: "backgroundColor"|"color" = 'backgroundColor') {
  const win = (card.ownerDocument.defaultView as ViewWindow);
  for (let el = (card as HTMLElement | null); el; el = el.parentElement) {
    const color = win.getComputedStyle(el)[prop];
    if (color === 'rgba(0, 0, 0, 0)' || color === 'transparent') continue;
    const canvas = createEl('canvas');
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 1, 1);
    const rgb = ctx.getImageData(0, 0, 1, 1).data;
    if (rgb[3]) return '#' + [...rgb.slice(0, 3)].map(x => x.toString(16).padStart(2, '0')).join('').toUpperCase();
  }
}

function shapeSettings(drawer: HTMLElement, node: CanvasNode, patch: PatchFolio) {
  const { radius, shadow } = node.folio || {};
  optionStrip(drawer, {
    title: t("card.corners"), field: 'radius', value: typeof radius === 'number' && RADII.includes(radius) ? radius : 7, tiles: true,
    options: ([[0, t("card.square")], [7, t("card.standard")], [14, t("card.rounded")], [24, t("card.extraRounded")]] as [number, string][])
      .map(([value, label]) => ({ value, label, art: art.radius(Math.min(value, 12)), text: label })),
    onChange: (value) => patch({ radius: value }),
  });
  optionStrip(drawer, {
    title: t("card.shadow"), field: 'shadow', value: shadow && SHADOWS.includes(shadow) ? shadow : node.folio?.kind === 'sticky' ? 'soft' : 'none', tiles: true,
    options: [['none', t("card.none")], ['soft', t("card.soft")], ['lifted', t("card.raised")]]
      .map(([value, label], level) => ({ value, label, art: art.shadow(level), text: label })),
    onChange: (value) => patch({ shadow: value as FolioNodeData['shadow'] }),
  });
}

function appearanceSettings(drawer: HTMLElement, node: CanvasNode, kind: string, type: string, patchFolio: PatchFolio, changeLook: ((look:"note"|"text")=>void) | null, paint: ()=>ReturnType<typeof colorRibbon>) {
  const folio = node.folio || {};
  if (type === 'border') {
    if (changeLook && (kind === 'text' || kind === 'note')) {
      // The look of a Note card: a card, or frameless text (always Markdown). The text stays in its
      // place, and a border chosen by hand stays on a card.
      optionStrip(drawer, {
        title: t("card.appearance"), field: 'textLook', value: kind, tiles: true,
        options: [['note', t("card.card")], ['text', t("card.text")]].map(([value, label]) => ({ value, label, text: label, art: art.card(value) })),
        onChange: value => { if (value === 'note' || value === 'text') changeLook(value); },
      });
    }
    borderStyleStrip(drawer, t("card.borderStyle"), 'border', folio.border || defaultBorder(kind, node), (border) => patchFolio({ border: border || undefined }));
    if (!changeLook && (folio.border || defaultBorder(kind, node)) === 'none') return;
    borderWidthStrip(drawer, t("card.borderWidth"), 'borderWidth', folio.borderWidth ?? (kind === 'group' ? 2 : 1),
      (width) => patchFolio({ borderWidth: Number(width) }));
  } else if (type === 'font') {
    optionStrip(drawer, {
      title: t("card.font"), field: 'fontFamily', value: folio.fontFamily || '',
      options: [['', t("card.themeFont"), 'inherit'], ['sans', t("card.sansSerif"), FONTS.sans], ['serif', t("card.serif"), FONTS.serif], ['mono', t("card.monospace"), FONTS.mono]]
        .map(([value, label, family]) => ({ value, label, art: art.glyph('Aa', { fontFamily: family }), text: label })),
      tiles: true,
      onChange: (fontFamily) => patchFolio({ fontFamily: fontFamily || undefined }),
    });
    fontSizeStrip(drawer, t("card.fontSize"), 'fontSize', folio.fontSize, [12, 14, 16, 18, 20, 24, 28, 32, 48, 64], t("card.default"),
      (value) => patchFolio({ fontSize: value ? Number(value) : undefined }));
    if (CONVERTIBLE_TEXT.has(kind)) {
      optionStrip(drawer, {
        title: t("card.bodyAlignment"), field: 'textAlign', value: folio.textAlign || '',
        options: TEXT_ALIGNMENT().map(([value, label]) => ({ value, label, art: value ? art.textAlign(value) : art.themeDefault() })),
        onChange: (textAlign) => patchFolio({ textAlign: textAlign || undefined }),
      });
    }
  }

  paint();
}

/** The background of several cards at once. */
function batchCardColors(drawer: HTMLElement, node: Pick<CanvasNode,"color"|"folio">, change: SetColor, preview: (sample:string|null, variant?:string)=>void) {
  drawer.classList.add('folio-batch-palette');
  drawer.tabIndex = -1;
  return colorRibbon(drawer, 'color', {
    label: t("card.cardBackground"), reset: t("card.followTheme"),
    current: string(node.color), variant: node.folio?.palette,
    preview, choose: (value, variant) => change(value ?? "", variant),
  }).restore;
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
  const folio = { ...node.folio, kind };
  delete folio.inset;
  return { folio };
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
  FONTS, shapeSettings, appearanceSettings, applyAppearance, borderPaint, borderStyleStrip, borderWidthStrip, cardBorder,
  batchCardColors, cardColorPatch, cardKind, colorRibbon, CONVERTIBLE_TEXT, defaultBorder, EDITABLE,
  FILE_CHROME, fontSizeStrip, IMAGE_EXTENSIONS, isBarePicture, isBlankText, isImagePath, LABELS,
  newSwatchFields, paintColors, palette, presetColor, RADII, REFERENCE_TYPES, referenceFields,
  referencePatch, safeColor, safeUrl, selectField, SHADOWS, SUPPORTED, surfaceHex, svg, swatchColor,
  swatchData, swatchPatch, TEXT_ALIGNMENT, TEXT_KINDS, TEXT_STYLE_KINDS, textKindPatch,
  VIDEO_EXTENSIONS, type CardMedia, type SwatchChanges,
};
