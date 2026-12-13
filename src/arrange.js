// Arranging cards in the manner of PureRef: sorted packs, a random pack, a stacked pile and
// pushing cards together towards one side. Pure functions over boxes { id, x, y, w, h }; the
// board turns the result into one undoable change.

/**
 * @typedef {import("./types").Point} Point
 * @typedef {{ id: string, x: number, y: number, w: number, h: number }} ArrangeBox
 * @typedef {{ file?: string, text?: string, label?: string, url?: string }} ArrangeCard
 */

const collator = new Intl.Collator("zh", { numeric: true, sensitivity: "base" });

/** The name a card sorts by: a file's name, else the first line of its text, label or link. */
/** @param {ArrangeCard} node */
function nameOf(node) {
  if (typeof node.file === "string" && node.file) return /** @type {string} */ (node.file.split("/").pop()).toLowerCase();
  const raw = String(node.text ?? node.label ?? node.url ?? "");
  const line = raw.split("\n").map(s => s.trim()).find(Boolean) || "";
  return line.replace(/^#{1,6}\s+/, "").replace(/^[-*+]\s+(\[[ xX]\]\s+)?/, "").toLowerCase();
}

/** The folder of a file card; cards without a file sort after every folder. */
/** @param {ArrangeCard} node */
function folderOf(node) {
  if (typeof node.file !== "string" || !node.file) return "￿";
  const cut = node.file.lastIndexOf("/");
  return cut < 0 ? "" : node.file.slice(0, cut);
}

/** @param {ArrangeCard} a @param {ArrangeCard} b */
const compareNames = (a, b) => collator.compare(nameOf(a), nameOf(b));
/** @param {ArrangeCard} a @param {ArrangeCard} b */
const comparePaths = (a, b) => collator.compare(folderOf(a), folderOf(b)) || compareNames(a, b);

/** Rows left to right, wrapping past `limit`; boxes keep their order. Rows are top-aligned. */
/** @param {ArrangeBox[]} boxes @param {number} limit @param {number} gap @param {Point} origin
 * @returns {{ placement: Map<string, Point>, width: number, height: number }} */
function shelf(boxes, limit, gap, origin) {
  /** @type {Map<string, Point>} */
  const placement = new Map();
  let x = 0, y = 0, rowHeight = 0, width = 0;
  for (const box of boxes) {
    if (x > 0 && x + box.w > limit) {
      y += rowHeight + gap;
      x = 0;
      rowHeight = 0;
    }
    placement.set(box.id, { x: origin.x + x, y: origin.y + y });
    width = Math.max(width, x + box.w);
    x += box.w + gap;
    rowHeight = Math.max(rowHeight, box.h);
  }
  return { placement, width, height: y + rowHeight };
}

/**
 * Packs the boxes in order into rows whose overall shape comes closest to `aspect`
 * (width / height), such as the shape of the view.
 */
/** @param {ArrangeBox[]} boxes @param {number} aspect @param {number} gap @param {Point} origin
 * @returns {Map<string, Point>} */
function packToAspect(boxes, aspect, gap, origin) {
  if (!boxes.length) return new Map();
  const target = Math.log(Math.max(0.05, aspect));
  const widest = Math.max(...boxes.map(b => b.w));
  // Every row limit worth trying: each prefix of the boxes as the first row.
  const limits = new Set([widest]);
  let run = 0;
  for (const box of boxes) {
    run += box.w + (run ? gap : 0);
    if (run >= widest) limits.add(run);
  }
  let best = null;
  for (const limit of limits) {
    const packed = shelf(boxes, limit, gap, origin);
    const score = Math.abs(Math.log(Math.max(1, packed.width) / Math.max(1, packed.height)) - target);
    if (!best || score < best.score - 1e-9) best = { score, placement: packed.placement };
  }
  return /** @type {{ score:number, placement:Map<string, Point> }} */ (best).placement;
}

/** A seeded shuffle (mulberry32), so a test can repeat it. */
/** @template T @param {T[]} items @param {number} [seed] @returns {T[]} */
function shuffle(items, seed = Date.now()) {
  let state = seed >>> 0;
  const random = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const list = [...items];
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

/**
 * A pile like a fanned hand of cards: the first box stays at the top left of the selection and
 * each next one sits a step further right and down, so every card keeps an edge in view.
 */
/** @param {ArrangeBox[]} boxes @param {number} [step] @returns {Map<string, Point>} */
function stack(boxes, step = 24) {
  let left = Infinity;
  let top = Infinity;
  for (const box of boxes) {
    left = Math.min(left, box.x);
    top = Math.min(top, box.y);
  }
  /** @type {Map<string, Point>} */
  const placement = new Map();
  boxes.forEach((box, index) => placement.set(box.id, { x: left + index * step, y: top + index * step }));
  return placement;
}

/**
 * Moves every box towards `direction` (left, right, up, down) until it meets a box already moved
 * that overlaps it across the push, or the selection's own edge, leaving `gap` between them.
 */
/** @param {ArrangeBox[]} boxes @param {string} direction @param {number} gap
 * @returns {Map<string, Point>} */
function pushTogether(boxes, direction, gap) {
  const horizontal = direction === "left" || direction === "right";
  const forward = direction === "right" || direction === "down";
  const at = horizontal ? "x" : "y", size = horizontal ? "w" : "h";
  const across = horizontal ? "y" : "x", span = horizontal ? "h" : "w";
  const edge = forward ? Math.max(...boxes.map(b => b[at] + b[size])) : Math.min(...boxes.map(b => b[at]));
  // Nearest to the edge first, so each box lands against the ones already settled.
  const order = [...boxes].sort((a, b) => forward ? (b[at] + b[size]) - (a[at] + a[size]) : a[at] - b[at]);
  const settled = [];
  /** @type {Map<string, Point>} */
  const placement = new Map();
  for (const box of order) {
    const blockers = settled.filter(o => o[across] < box[across] + box[span] && box[across] < o[across] + o[span]);
    let position;
    if (forward) {
      const limit = Math.min(edge, ...blockers.map(o => o[at] - gap));
      position = limit - box[size];
    } else {
      position = Math.max(edge, ...blockers.map(o => o[at] + o[size] + gap));
    }
    const moved = { ...box, [at]: position };
    settled.push(moved);
    placement.set(box.id, { x: moved.x, y: moved.y });
  }
  return placement;
}

export { comparePaths, compareNames, folderOf, nameOf, packToAspect, pushTogether, shuffle, stack };
