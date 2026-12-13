/**
 * @typedef {import("./types").CanvasNode} CanvasNode
 * @typedef {{ fill: string, accent: string, ink: string, body: string }} PaletteRecipe
 * @typedef {{ label: string, family: string, hex: string, day: PaletteRecipe, night: PaletteRecipe }} PaletteTone
 * @typedef {{ name: string, tones: PaletteTone[] }} PaletteGroup
 * @typedef {{ from: number, to: number, text: string, inline: string | undefined, highlight: string | undefined }} InlineRange
 */

// The canvas always stores a light-mode hex fallback. Only an explicit Folio
// marker opts into the recipes below. Never infer a recipe from a legacy hex.
const VERSION = 'folio-v1';
/** @type {Array<[string, Array<[string, string, string?]>]>} */
const GROUPS = [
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

/** @param {string} hex @returns {number[]} */
const channels = hex => (hex.slice(1).match(/../g) || []).map(c => parseInt(c, 16));
/** @param {string} hex @returns {number} */
function light(hex) {
  return channels(hex).reduce((sum, byte, i) => {
    const x = byte / 255;
    return sum + [0.2126, 0.7152, 0.0722][i] * (x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4);
  }, .05);
}
/** @param {string} a @param {string} b @returns {number} */
function contrast(a, b) {
  const ratio = light(a) / light(b);
  return Math.max(ratio, 1 / ratio);
}
/** @param {string} a @param {string} b @param {number} amount @returns {string} */
function mix(a, b, amount) {
  const target = channels(b);
  return '#' + channels(a).map((x, i) =>
    Math.round(x + amount * (target[i] - x)).toString(16).padStart(2, '0')).join('').toUpperCase();
}
/** @param {string} bg @param {string} color @param {number} [minimum] @returns {string} */
function readable(bg, color, minimum = 4.6) {
  const end = contrast(bg, '#000000') > contrast(bg, '#FFFFFF') ? '#000000' : '#FFFFFF';
  for (let i = 0; i < 20; i++) {
    const value = mix(color, end, i / 20);
    if (contrast(bg, value) >= minimum) return value;
  }
  return end;
}

/** @param {string} spec @param {string} family @param {boolean} [dark] @returns {PaletteRecipe} */
function recipe(spec, family, dark = false) {
  const [fill, edge, heading, text] = spec.split(' ').map(v => '#' + v);
  const traditional = family === '传统';
  const ink = heading || (family === '夜色' ? mix(fill, '#FFFFFF', .78) : readable(fill, fill, 6));
  const body = text || (heading ? (dark ? '#E9EBED' : '#333840')
    : traditional ? readable(fill, contrast(fill, '#FFFBF0') >= 4.5 ? '#FFFBF0' : '#101216')
    : readable(fill, light(fill) > .23 ? '#25272B' : '#F4F5F7', 6));
  return { fill, accent: edge || mix(fill, ink, .22), ink, body };
}

/** @type {PaletteGroup[]} */
const families = GROUPS.map(([name, entries]) => ({
  name, tones: entries.map(([label, spec, night]) => {
    const day = recipe(spec, name);
    return { label, family: name, hex: day.fill, day, night: night ? recipe(night, name, true) : day };
  }),
}));
/** @type {Map<string, PaletteTone>} */
const tones = new Map(families.flatMap(g => g.tones.map(t => [t.hex, t])));
/** @param {Pick<CanvasNode,"color"|"folio">} node @returns {PaletteTone | undefined} */
function cardTone(node) {
  return node.folio?.palette === VERSION && typeof node.color === 'string' ? tones.get(node.color.toUpperCase()) : undefined;
}

/** @param {PaletteTone} tone @param {string} role @param {string} background @param {string | null | undefined} foreground
 * @returns {string} */
function swatch(tone, role, background, foreground) {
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
/** @param {string} source @param {number} from @param {number} to @returns {InlineRange | null} */
function inlineRange(source, from, to) {
  const text = source.slice(from, to);
  if (!text || /[\r\n<>]/.test(text)) return null;
  const left = source.slice(0, from);
  const right = source.slice(to);
  if (left.lastIndexOf('<') > left.lastIndexOf('>')) return null;
  const match = left.match(/<span style="(?:color:(#[\da-f]{6});)?(?:background-color:(#[\da-f]{6});)?">$/i);
  const wrapped = match && (match[1] || match[2]) && right.startsWith('</span>');
  return {
    from: wrapped ? from - match[0].length : from, to: wrapped ? to + 7 : to, text,
    inline: wrapped ? match[1] : undefined, highlight: wrapped ? match[2] : undefined,
  };
}

/**
 * @param {InlineRange} range @param {"inline" | "highlight"} role @param {string} value
 * @returns {{ from: number, to: number, insert: string, start: number, end: number }}
 */
function inlineEdit(range, role, value) {
  const { text, from, to } = range;
  const inline = role === "inline" ? value : range.inline;
  const highlight = role === "highlight" ? value : range.highlight;
  const style = (inline ? 'color:' + inline + ';' : '') + (highlight ? 'background-color:' + highlight + ';' : '');
  const prefix = style ? '<span style="' + style + '">' : '';
  const start = from + prefix.length;
  return { from, to, insert: prefix + text + (prefix ? '</span>' : ''), start, end: start + text.length };
}

export { VERSION, families, tones, cardTone, contrast, readable, swatch, inlineRange, inlineEdit };
