import { t, type MessageKey } from "../i18n/index.ts";
import type { CanvasNode } from "../types/canvas.ts";

export type PaletteRecipe = { fill: string, accent: string, ink: string, body: string };
type PaletteTone = { label: string, family: string, familyId: string, hex: string, day: PaletteRecipe, night: PaletteRecipe };
type PaletteGroup = { name: string, tones: PaletteTone[] };
type InlineRange = {
  from: number, to: number, text: string, inline: string | undefined, highlight: string | undefined,
  /** Emphasis markers (outermost first) the range takes in, kept outside the wrapper. */
  marks?: string[],
};

/** A line's block markers: indent, quotes, a heading, or a list item with its task box. */
const BLOCK_PREFIX = /^[ \t]*(?:>[ \t]?)*[ \t]*(?:#{1,6}[ \t]+|(?:[-+*]|\d+[.)])[ \t]+(?:\[[ xX]\][ \t]+)?)?/;

/**
 * A selection narrowed to the text it means: not the block markers at the start of its first line
 * (`2. `, `> `, `## `, `- [ ] `), not a line break picked up at its end, not spaces at either end.
 * Emphasis or colour wrapped around those would break the list or the line.
 */
function contentRange(source: string, from: number, to: number): { from: number, to: number } {
  if (to <= from) return { from, to };
  while (to > from && (source[to - 1] === '\n' || source[to - 1] === '\r')) to--;
  const lineStart = from === 0 ? 0 : source.lastIndexOf('\n', from - 1) + 1;
  const prefix = source.slice(lineStart, source.indexOf('\n', lineStart) < 0 ? undefined : source.indexOf('\n', lineStart))
    .match(BLOCK_PREFIX)?.[0].length ?? 0;
  if (from < lineStart + prefix) from = Math.min(lineStart + prefix, to);
  while (from < to && (source[from] === ' ' || source[from] === '\t')) from++;
  while (to > from && (source[to - 1] === ' ' || source[to - 1] === '\t')) to--;
  return { from, to };
}

const EMPHASIS = ['**', '__', '*', '_'];
const OWN_SPAN = '<span style="(?:color:(#[\\da-f]{6});)?(?:background-color:(#[\\da-f]{6});)?">';

/** The emphasis marker wrapping all of `text`, if it wraps it alone. */
function emphasisAround(text: string): string | undefined {
  return EMPHASIS.find(mark => text.length > 2 * mark.length && text.startsWith(mark) && text.endsWith(mark)
    && !text.slice(mark.length, -mark.length).includes(mark));
}

// The canvas always stores a light-mode hex fallback. Only an explicit Folio
// marker opts into the recipes below. Never infer a recipe from a legacy hex.
const VERSION = 'folio-v1';
const GROUPS: Array<[string, MessageKey, Array<[MessageKey, string, string?]>]> = [
  ['light', "color.lightColors", [
    ["color.canvasWhite", 'FFFFFF E4E4E4 222222 222222'],
    ["color.cloudGray", 'F1F2F4 CFD3DA 505865', '303339 515760 CBD2DE'],
    ["color.dustyRose", 'F8ECEC E1BFC2 80494F', '402E34 6E484F F3BDC2'],
    ["color.apricot", 'FAEFE4 E7C6AB 854E2F', '42332B 705444 F3C5A4'],
    ["color.warmSand", 'F8F2E3 DFCEA2 705820', '3E3828 6B5F3D EBD495'],
    ["color.sage", 'ECF3EE B0C9B8 3F5F4A', '293A32 465F52 B8DDC2'],
    ["color.seafoam", 'E6F3F1 A8CFC9 305F5B', '253A3B 426664 ADDCD6'],
    ["color.mistBlue", 'E9F0F7 AFC4D8 35566F', '293646 455E78 B4D3F1'],
    ["color.grayViolet", 'F1EEF7 C2B7D6 574A78', '353144 5B5270 D3C4EF'],
  ]],
  ['traditional', "color.traditional", [["color.ink",'50616D'],["color.rouge",'9D2933'],["color.amber",'CA6924'],["color.silkYellow",'F0C239'],
    ["color.pinePollenGreen",'057748'],["color.verdigris",'549688'],["color.indigoInk",'003472'],["color.plum",'815476']]],
  ['earth', "color.earthTones", [["color.linen",'E9DECA'],["color.clayPink",'E0B4A4'],["color.terracotta",'C28164'],["color.wheat",'E2C17D'],
    ["color.olive",'B4B482'],["color.mossStone",'95AA96'],["color.rockBlue",'97ACB8'],["color.chestnut",'896351']]],
  ['business', "color.business", [["color.porcelain",'F5F7FA'],["color.silverMist",'E2E8F0'],["color.coolGray",'C5D1DE'],["color.steelBlue",'99B1C9'],
    ["color.harbor",'6383A2'],["color.indigo",'405F80'],["color.navy",'263F5E'],["color.deepInk",'19283D']]],
  ['bright', "color.brightColors", [["color.slate",'495267'],["color.grapefruit",'F76F79'],["color.tangerine",'FF994D'],["color.lemon",'FFDC50'],
    ["color.lime",'9DDF75'],["color.mint",'48D6BA'],["color.clearSky",'68B6FF'],["color.grape",'B495FA']]],
  ['night', "color.night", [["color.charcoal",'282A30'],["color.berryWine",'512D40'],["color.roastedTea",'503427'],["color.darkGold",'494126'],
    ["color.pineForest",'233F35'],["color.deepPool",'193F45'],["color.nightSea",'223552'],["color.twilightPurple",'392F53']]],
  // Status colours mean something, so the dark mode has its own shades: a dark fill under the day colour as ink.
  ['status', "color.status", [["color.toDo",'E9EBEF','2F3238 5E6066 E9EBEF'],["color.inProgress",'CDE4FF','1F3550 4A617C CDE4FF'],
    ["color.inReview",'E3D7FC','33294D 5F5479 E3D7FC'],["color.done",'CCECD8','1E3B2A 4A6756 CCECD8'],
    ["color.atRisk",'FFE4A6','45391A 74643D FFE4A6'],["color.blocked",'F9CDD0','4A2328 764E52 F9CDD0'],
    ["color.paused",'EEDACA','3F3127 6B5B50 EEDACA'],["color.archived",'D6DCE3','2E333A 585D64 D6DCE3']]],
];

const channels = (hex: string): number[] => (hex.slice(1).match(/../g) || []).map(c => parseInt(c, 16));
function light(hex: string): number {
  return channels(hex).reduce((sum, byte, i) => {
    const x = byte / 255;
    return sum + [0.2126, 0.7152, 0.0722][i] * (x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4);
  }, .05);
}
function contrast(a: string, b: string): number {
  const ratio = light(a) / light(b);
  return Math.max(ratio, 1 / ratio);
}
function mix(a: string, b: string, amount: number): string {
  const target = channels(b);
  return '#' + channels(a).map((x, i) =>
    Math.round(x + amount * (target[i] - x)).toString(16).padStart(2, '0')).join('').toUpperCase();
}
function readable(bg: string, color: string, minimum: number = 4.6): string {
  const end = contrast(bg, '#000000') > contrast(bg, '#FFFFFF') ? '#000000' : '#FFFFFF';
  for (let i = 0; i < 20; i++) {
    const value = mix(color, end, i / 20);
    if (contrast(bg, value) >= minimum) return value;
  }
  return end;
}

function recipe(spec: string, family: string, dark: boolean = false): PaletteRecipe {
  const [fill, edge, heading, text] = spec.split(' ').map(v => '#' + v);
  const traditional = family === 'traditional';
  const ink = heading || (family === 'night' ? mix(fill, '#FFFFFF', .78) : readable(fill, fill, 6));
  const body = text || (heading ? (dark ? '#E9EBED' : '#333840')
    : traditional ? readable(fill, contrast(fill, '#FFFBF0') >= 4.5 ? '#FFFBF0' : '#101216')
    : readable(fill, light(fill) > .23 ? '#25272B' : '#F4F5F7', 6));
  return { fill, accent: edge || mix(fill, ink, .22), ink, body };
}

const families: PaletteGroup[] = GROUPS.map(([id, name, entries]) => ({
  get name() { return t(name); }, tones: entries.map(([label, spec, night]) => {
    const day = recipe(spec, id);
    return { get label() { return t(label); }, get family() { return t(name); }, familyId: id, hex: day.fill, day, night: night ? recipe(night, id, true) : day };
  }),
}));
const tones: Map<string, PaletteTone> = new Map(families.flatMap(g => g.tones.map(t => [t.hex, t])));
function cardTone(node: Pick<CanvasNode,"color"|"folio">): PaletteTone | undefined {
  return node.folio?.palette === VERSION && typeof node.color === 'string' ? tones.get(node.color.toUpperCase()) : undefined;
}

function swatch(tone: PaletteTone, role: string, background: string, foreground: string | null | undefined): string {
  const seed = tone.day.fill;
  if (role === 'color') return seed;
  if (role === 'border') return readable(background, tone.day.accent, 2.2);
  if (role === 'highlight') {
    const tint = tone.familyId === 'light' ? mix(seed, tone.day.ink, .23) : seed;
    let mark = mix(background, tint, .77);
    if (contrast(mark, background) < 1.18) mark = mix(mark, light(background) > .23 ? '#101216' : '#FFFFFF', .16);
    return foreground ? readable(foreground, mark) : mark;
  }
  return readable(background, tone.familyId === 'light' ? tone.day.ink : seed);
}

// Only own the exact wrapper we emit. Existing Markdown, links and arbitrary
// third-party HTML are never parsed and reserialized as an HTML document.
function inlineRange(source: string, from: number, to: number): InlineRange | null {
  ({ from, to } = contentRange(source, from, to));
  let text = source.slice(from, to);
  let inline: string | undefined;
  let highlight: string | undefined;
  let own = false;
  const marks: string[] = [];
  // Peel what the selection itself takes in, in either order: emphasis markers and our wrapper.
  for (;;) {
    const mark = emphasisAround(text);
    if (mark) {
      marks.push(mark);
      text = text.slice(mark.length, -mark.length);
      continue;
    }
    const open = own ? null : text.match(new RegExp('^' + OWN_SPAN, 'i'));
    if (open && (open[1] || open[2]) && text.endsWith('</span>') && !text.slice(open[0].length).includes('<span')) {
      own = true;
      inline = open[1];
      highlight = open[2];
      text = text.slice(open[0].length, -7);
      continue;
    }
    break;
  }
  if (!text || /[\r\n<>]/.test(text)) return null;
  const left = source.slice(0, from);
  if (left.lastIndexOf('<') > left.lastIndexOf('>')) return null;
  if (!own) {
    // Text inside our wrapper (with emphasis inside it, as older edits left it) takes the wrapper in.
    const match = left.match(new RegExp(OWN_SPAN + '(\\*\\*|__|\\*|_)?$', 'i'));
    const inner = match?.[3] ?? '';
    if (match && (match[1] || match[2]) && source.startsWith(inner + '</span>', to)) {
      from -= match[0].length;
      to += inner.length + 7;
      inline = match[1];
      highlight = match[2];
      if (inner) marks.push(inner);
    }
  }
  return { from, to, text, inline, highlight, ...(marks.length ? { marks } : {}) };
}

/** Colour goes inside emphasis: Obsidian leaves Markdown inside HTML unrendered. */
function inlineEdit(range: InlineRange, role: "inline" | "highlight", value: string): { from: number, to: number, insert: string, start: number, end: number } {
  const { text, from, to } = range;
  const inline = role === "inline" ? value : range.inline;
  const highlight = role === "highlight" ? value : range.highlight;
  const style = (inline ? 'color:' + inline + ';' : '') + (highlight ? 'background-color:' + highlight + ';' : '');
  const open = (range.marks || []).join('');
  const close = [...(range.marks || [])].reverse().join('');
  const prefix = open + (style ? '<span style="' + style + '">' : '');
  const suffix = (style ? '</span>' : '') + close;
  const start = from + prefix.length;
  return { from, to, insert: prefix + text + suffix, start, end: start + text.length };
}

export { VERSION, families, tones, cardTone, contrast, readable, swatch, contentRange, emphasisAround, inlineRange, inlineEdit };
