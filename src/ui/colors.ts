import { t } from "../i18n/index.ts";
/**
 * Named colours for swatch cards. A card stores only its hex value; when it has no name of its
 * own, it shows the nearest traditional Chinese colour name from this list.
 */
const TRADITIONAL = ([
  // Red
  ["color.rouge", "#9D2933"], ["color.cinnabar", "#FF461F"], ["color.vermilion", "#FF4C00"], ["color.scarlet", "#C83C23"], ["color.flushedRed", "#DC3023"],
  ["color.pomegranateRed", "#F20C00"], ["color.begoniaRed", "#DB5A6B"], ["color.peachBlossom", "#F47983"], ["color.rosyRed", "#EF7A82"], ["color.pink", "#FFB3A7"],
  ["color.coralRed", "#ED5736"], ["color.magenta", "#F00056"], ["color.silverRed", "#F05654"], ["color.madderRed", "#CB3A56"], ["color.deepCrimson", "#BE002F"],
  ["color.jujubeRed", "#C32136"], ["color.crimsonPurple", "#8C4356"], ["color.sandalwood", "#B36D61"], ["color.lotusPink", "#E4C6D0"], ["color.waterPink", "#F3D3E7"],
  // Orange, yellow, brown
  ["color.goldenOrange", "#FFA400"], ["color.mandarinYellow", "#FF8936"], ["color.apricotYellow", "#FFA631"], ["color.apricotRed", "#FF8C31"], ["color.orpiment", "#FFC64B"],
  ["color.gamboge", "#FFB61E"], ["color.goslingYellow", "#FFF143"], ["color.gingerYellow", "#FFC773"], ["color.silkYellow", "#F0C239"], ["color.autumnGold", "#D9B611"],
  ["color.mulberryYellow", "#C89B40"], ["color.smokeTreeYellow", "#E29C45"], ["color.amber", "#CA6924"], ["color.redGold", "#F2BE45"], ["color.ivory", "#EEDEB0"],
  ["color.camel", "#A88462"], ["color.autumnBrown", "#896C39"], ["color.ochre", "#845A33"], ["color.brown", "#6E511E"], ["color.coffee", "#6F4E37"],
  // Green
  ["color.pinePollenGreen", "#057748"], ["color.evergreen", "#21A675"], ["color.bambooGreen", "#789262"], ["color.springGreen", "#BDDD22"], ["color.willowGreen", "#AFDD22"],
  ["color.scallionGreen", "#0EB83A"], ["color.jadeGreen", "#1BD1A5"], ["color.turquoise", "#48C0A3"], ["color.emerald", "#3DE1AD"], ["color.malachite", "#16A951"],
  ["color.verdigris", "#549688"], ["color.beanGreen", "#9ED048"], ["color.mugwortGreen", "#A4E2C6"], ["color.duskyGreen", "#519A73"], ["color.darkJade", "#426666"],
  ["color.pinePollen", "#BCE672"], ["color.inkGreen", "#2E4B3C"], ["color.waterGreen", "#D4F2E7"],
  // Blue, cyan
  ["color.indigoDye", "#177CB0"], ["color.indigo", "#065279"], ["color.aqua", "#3EEDE7"], ["color.azure", "#70F3FF"], ["color.sapphire", "#4B5CC4"],
  ["color.navy", "#3B2E7E"], ["color.deepNavy", "#2E4E7E"], ["color.ultramarine", "#4C8DAE"], ["color.lakeBlue", "#30DFF3"], ["color.indigoInk", "#003472"],
  ["color.slateIndigo", "#425066"], ["color.azurite", "#1685A9"], ["color.skyBlue", "#8CB5D2"], ["color.moonWhite", "#D6ECF0"], ["color.blueGray", "#75878A"],
  ["color.duckEggBlue", "#E0EEE8"],
  // Purple
  ["color.purple", "#8D4BBB"], ["color.lilac", "#CCA4E3"], ["color.snowViolet", "#B0A4E3"], ["color.lotusViolet", "#801DAE"], ["color.darkViolet", "#574266"],
  ["color.plum", "#815476"], ["color.mulberryPurple", "#56004F"], ["color.lotusMauve", "#A88BA8"],
  // Black, white, gray
  ["color.reddishBlack", "#622A1D"], ["color.lacquerBlack", "#161823"], ["color.ravenBlack", "#392F41"], ["color.ink", "#50616D"], ["color.ravenBlue", "#424C50"],
  ["color.midnightBlue", "#3D3B4F"], ["color.leadGray", "#6B6B6B"], ["color.paleGray", "#D1D9E0"], ["color.silverGray", "#B9B9B9"], ["color.silverWhite", "#E9E7EF"],
  ["color.pureWhite", "#FFFFFF"], ["color.ivoryWhite", "#FFFBF0"], ["color.rawSilk", "#F2ECDE"], ["color.undyedSilk", "#E0F0E9"], ["color.fishBellyWhite", "#FCEFE8"],
] as const).map(([key, hex]) => ({ get name() { return t(key); }, hex: String(hex) }));

/** A small set shown as quick picks in the swatch panel: one row per hue family. */
const PICKS = [
  ["#9D2933", "#FF461F", "#DB5A6B", "#F47983", "#E4C6D0", "#F3D3E7"],
  ["#CA6924", "#E29C45", "#FFB61E", "#F0C239", "#EEDEB0", "#A88462"],
  ["#2E4B3C", "#057748", "#549688", "#789262", "#9ED048", "#A4E2C6"],
  ["#003472", "#177CB0", "#4C8DAE", "#1685A9", "#8CB5D2", "#D6ECF0"],
  ["#56004F", "#801DAE", "#815476", "#A88BA8", "#CCA4E3", "#B0A4E3"],
  ["#161823", "#424C50", "#50616D", "#75878A", "#B9B9B9", "#F2ECDE"],
].map(row => row.map(hex => (TRADITIONAL.find(color => color.hex === hex) as typeof TRADITIONAL[number])));

function rgb(hex: string) {
  let value = String(hex).replace("#", "");
  if (value.length === 3) value = [...value].map(part => part + part).join("");
  const number = parseInt(value.slice(0, 6).padEnd(6, "0"), 16);
  return [(number >> 16) & 255, (number >> 8) & 255, number & 255];
}

/**
 * The "redmean" approximation of perceived colour difference (weights shift with how red the pair
 * is): cheap, and close enough to human judgement to pick a name.
 */
function colorDistance(a: string, b: string) {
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

function nearestColorName(hex: string) {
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
function brightness(hex: string) {
  const [red, green, blue] = rgb(hex);
  return 0.299 * red + 0.587 * green + 0.114 * blue;
}

/** Readable ink over a colour: dark on light fills, light on dark ones. */
function inkOn(hex: string) {
  return brightness(hex) > 150 ? "rgba(0, 0, 0, .78)" : "rgba(255, 255, 255, .94)";
}

function fullHex(hex: string) {
  const [r, g, b] = rgb(hex);
  return "#" + [r, g, b].map(part => part.toString(16).padStart(2, "0")).join("").toUpperCase();
}

export { TRADITIONAL, PICKS, colorDistance, fullHex, inkOn, nearestColorName, randomNamedColor };
