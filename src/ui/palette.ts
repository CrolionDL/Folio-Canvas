import type { CanvasNode } from "../types/canvas.ts";

export type PaletteRecipe = { fill: string, accent: string, ink: string, body: string };
type PaletteTone = { label: string, family: string, hex: string, day: PaletteRecipe, night: PaletteRecipe };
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
const GROUPS: Array<[string, Array<[string, string, string?]>]> = [
  ['浅色', [
    ['画布白', 'FFFFFF E4E4E4 222222 222222'],
    ['云灰', 'F1F2F4 CFD3DA 505865', '303339 515760 CBD2DE'],
    ['烟粉', 'F8ECEC E1BFC2 80494F', '402E34 6E484F F3BDC2'],
    ['杏桃', 'FAEFE4 E7C6AB 854E2F', '42332B 705444 F3C5A4'],
    ['暖沙', 'F8F2E3 DFCEA2 705820', '3E3828 6B5F3D EBD495'],
    ['鼠尾草', 'ECF3EE B0C9B8 3F5F4A', '293A32 465F52 B8DDC2'],
    ['水青', 'E6F3F1 A8CFC9 305F5B', '253A3B 426664 ADDCD6'],
    ['雾蓝', 'E9F0F7 AFC4D8 35566F', '293646 455E78 B4D3F1'],
    ['灰紫', 'F1EEF7 C2B7D6 574A78', '353144 5B5270 D3C4EF'],
  ]],
  ['传统', [['墨色','50616D'],['胭脂','9D2933'],['琥珀','CA6924'],['缃色','F0C239'],
    ['松花绿','057748'],['铜绿','549688'],['花青','003472'],['酱紫','815476']]],
  ['大地', [['亚麻','E9DECA'],['陶粉','E0B4A4'],['赤陶','C28164'],['麦穗','E2C17D'],
    ['橄榄','B4B482'],['苔石','95AA96'],['岩蓝','97ACB8'],['栗棕','896351']]],
  ['商务', [['瓷白','F5F7FA'],['银雾','E2E8F0'],['冷灰','C5D1DE'],['钢蓝','99B1C9'],
    ['海港','6383A2'],['靛蓝','405F80'],['藏蓝','263F5E'],['深墨','19283D']]],
  ['明快', [['石板','495267'],['西柚','F76F79'],['橘子','FF994D'],['柠檬','FFDC50'],
    ['青柠','9DDF75'],['薄荷','48D6BA'],['晴空','68B6FF'],['葡萄','B495FA']]],
  ['夜色', [['炭黑','282A30'],['莓酒','512D40'],['焙茶','503427'],['暗金','494126'],
    ['松林','233F35'],['深潭','193F45'],['夜海','223552'],['暮紫','392F53']]],
  ['状态', [['待办','E9EBEF'],['进行中','CDE4FF'],['待审','E3D7FC'],['完成','CCECD8'],
    ['风险','FFE4A6'],['阻塞','F9CDD0'],['暂停','EEDACA'],['归档','D6DCE3']]],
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
  const traditional = family === '传统';
  const ink = heading || (family === '夜色' ? mix(fill, '#FFFFFF', .78) : readable(fill, fill, 6));
  const body = text || (heading ? (dark ? '#E9EBED' : '#333840')
    : traditional ? readable(fill, contrast(fill, '#FFFBF0') >= 4.5 ? '#FFFBF0' : '#101216')
    : readable(fill, light(fill) > .23 ? '#25272B' : '#F4F5F7', 6));
  return { fill, accent: edge || mix(fill, ink, .22), ink, body };
}

const families: PaletteGroup[] = GROUPS.map(([name, entries]) => ({
  name, tones: entries.map(([label, spec, night]) => {
    const day = recipe(spec, name);
    return { label, family: name, hex: day.fill, day, night: night ? recipe(night, name, true) : day };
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
    const tint = tone.family === '浅色' ? mix(seed, tone.day.ink, .23) : seed;
    let mark = mix(background, tint, .77);
    if (contrast(mark, background) < 1.18) mark = mix(mark, light(background) > .23 ? '#101216' : '#FFFFFF', .16);
    return foreground ? readable(foreground, mark) : mark;
  }
  return readable(background, tone.family === '浅色' ? tone.day.ink : seed);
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
