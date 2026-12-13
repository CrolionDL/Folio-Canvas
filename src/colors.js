/**
 * Named colours for swatch cards. A card stores only its hex value; when it has no name of its
 * own, it shows the nearest traditional Chinese colour name from this list.
 */
const TRADITIONAL = [
  // 红
  ["胭脂", "#9D2933"], ["朱砂", "#FF461F"], ["朱红", "#FF4C00"], ["绯红", "#C83C23"], ["酡红", "#DC3023"],
  ["石榴红", "#F20C00"], ["海棠红", "#DB5A6B"], ["桃红", "#F47983"], ["嫣红", "#EF7A82"], ["粉红", "#FFB3A7"],
  ["妃色", "#ED5736"], ["品红", "#F00056"], ["银红", "#F05654"], ["茜色", "#CB3A56"], ["殷红", "#BE002F"],
  ["枣红", "#C32136"], ["绛紫", "#8C4356"], ["檀色", "#B36D61"], ["藕荷", "#E4C6D0"], ["水红", "#F3D3E7"],
  // 橙、黄、褐
  ["橙黄", "#FFA400"], ["橘黄", "#FF8936"], ["杏黄", "#FFA631"], ["杏红", "#FF8C31"], ["雌黄", "#FFC64B"],
  ["藤黄", "#FFB61E"], ["鹅黄", "#FFF143"], ["姜黄", "#FFC773"], ["缃色", "#F0C239"], ["秋香", "#D9B611"],
  ["柘黄", "#C89B40"], ["黄栌", "#E29C45"], ["琥珀", "#CA6924"], ["赤金", "#F2BE45"], ["牙色", "#EEDEB0"],
  ["驼色", "#A88462"], ["秋色", "#896C39"], ["赭石", "#845A33"], ["褐色", "#6E511E"], ["咖啡", "#6F4E37"],
  // 绿
  ["松花绿", "#057748"], ["松柏绿", "#21A675"], ["竹青", "#789262"], ["嫩绿", "#BDDD22"], ["柳绿", "#AFDD22"],
  ["葱绿", "#0EB83A"], ["碧色", "#1BD1A5"], ["青碧", "#48C0A3"], ["翡翠", "#3DE1AD"], ["石绿", "#16A951"],
  ["铜绿", "#549688"], ["豆绿", "#9ED048"], ["艾绿", "#A4E2C6"], ["苍绿", "#519A73"], ["黛绿", "#426666"],
  ["松花", "#BCE672"], ["墨绿", "#2E4B3C"], ["水绿", "#D4F2E7"],
  // 蓝、青
  ["靛青", "#177CB0"], ["靛蓝", "#065279"], ["碧蓝", "#3EEDE7"], ["蔚蓝", "#70F3FF"], ["宝蓝", "#4B5CC4"],
  ["藏蓝", "#3B2E7E"], ["藏青", "#2E4E7E"], ["群青", "#4C8DAE"], ["湖蓝", "#30DFF3"], ["花青", "#003472"],
  ["黛蓝", "#425066"], ["石青", "#1685A9"], ["天青", "#8CB5D2"], ["月白", "#D6ECF0"], ["苍色", "#75878A"],
  ["鸭卵青", "#E0EEE8"],
  // 紫
  ["紫色", "#8D4BBB"], ["丁香", "#CCA4E3"], ["雪青", "#B0A4E3"], ["青莲", "#801DAE"], ["黛紫", "#574266"],
  ["酱紫", "#815476"], ["紫棠", "#56004F"], ["藕紫", "#A88BA8"],
  // 黑、白、灰
  ["玄色", "#622A1D"], ["漆黑", "#161823"], ["乌黑", "#392F41"], ["墨色", "#50616D"], ["鸦青", "#424C50"],
  ["玄青", "#3D3B4F"], ["铅灰", "#6B6B6B"], ["苍白", "#D1D9E0"], ["银灰", "#B9B9B9"], ["银白", "#E9E7EF"],
  ["精白", "#FFFFFF"], ["象牙白", "#FFFBF0"], ["缟色", "#F2ECDE"], ["素色", "#E0F0E9"], ["鱼肚白", "#FCEFE8"],
].map(([name, hex]) => ({ name, hex }));

/** A small set shown as quick picks in the swatch panel: one row per hue family. */
const PICKS = [
  ["胭脂", "朱砂", "海棠红", "桃红", "藕荷", "水红"],
  ["琥珀", "黄栌", "藤黄", "缃色", "牙色", "驼色"],
  ["墨绿", "松花绿", "铜绿", "竹青", "豆绿", "艾绿"],
  ["花青", "靛青", "群青", "石青", "天青", "月白"],
  ["紫棠", "青莲", "酱紫", "藕紫", "丁香", "雪青"],
  ["漆黑", "鸦青", "墨色", "苍色", "银灰", "缟色"],
].map(row => row.map(name => /** @type {typeof TRADITIONAL[number]} */ (TRADITIONAL.find(color => color.name === name))));

/** @param {string} hex */
function rgb(hex) {
  let value = String(hex).replace("#", "");
  if (value.length === 3) value = [...value].map(part => part + part).join("");
  const number = parseInt(value.slice(0, 6).padEnd(6, "0"), 16);
  return [(number >> 16) & 255, (number >> 8) & 255, number & 255];
}

/**
 * The "redmean" approximation of perceived colour difference (weights shift with how red the pair
 * is): cheap, and close enough to human judgement to pick a name.
 */
/** @param {string} a @param {string} b */
function colorDistance(a, b) {
  const first = rgb(a);
  const second = rgb(b);
  const redLevel = (first[0] + second[0]) / 2;
  const weights = [2 + redLevel / 256, 4, 2 + (255 - redLevel) / 256];
  let sum = 0;
  for (let channel = 0; channel < 3; channel++) {
    const delta = first[channel] - second[channel];
    sum += weights[channel] * delta * delta;
  }
  return Math.sqrt(sum);
}

/** @param {string} hex */
function nearestColorName(hex) {
  let best = "";
  let distance = Infinity;
  for (const color of TRADITIONAL) {
    const next = colorDistance(hex, color.hex);
    if (next < distance) {
      distance = next;
      best = color.name;
    }
  }
  return best;
}

/** A random named colour, never the one passed in. */
function randomNamedColor(except = "", random = Math.random) {
  const choices = TRADITIONAL.filter(color => color.hex !== String(except).toUpperCase());
  return choices[Math.floor(random() * choices.length) % choices.length];
}

/** Perceived brightness, 0–255, from the ITU-R BT.601 luma weights. */
/** @param {string} hex */
function brightness(hex) {
  const [red, green, blue] = rgb(hex);
  return 0.299 * red + 0.587 * green + 0.114 * blue;
}

/** Readable ink over a colour: dark on light fills, light on dark ones. */
/** @param {string} hex */
function inkOn(hex) {
  return brightness(hex) > 150 ? "rgba(0, 0, 0, .78)" : "rgba(255, 255, 255, .94)";
}

/** @param {string} hex */
function fullHex(hex) {
  const [r, g, b] = rgb(hex);
  return "#" + [r, g, b].map(part => part.toString(16).padStart(2, "0")).join("").toUpperCase();
}

export { TRADITIONAL, PICKS, colorDistance, fullHex, inkOn, nearestColorName, randomNamedColor };
