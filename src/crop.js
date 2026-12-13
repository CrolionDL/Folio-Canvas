/*
 * Cropping and flipping pictures. Both only change what the card shows; the file is never touched.
 *
 * `folio.crop` is the part shown, as fractions of the picture's width
 * and height ({x, y, w, h}, 0–1) in the picture's own unflipped coordinates; `folio.flipH` and `folio.flipV`
 * are `true` when the card mirrors the picture.
 *
 * Rectangles here are world units ({x, y, w, h}).
 */

/**
 * @typedef {import("./types").Box} Box
 * @typedef {import("./types").Rect} Rect
 * @typedef {import("./types").Flip} Flip
 * @typedef {import("./types").CanvasNode} CanvasNode
 */

const FULL = Object.freeze({ x: 0, y: 0, w: 1, h: 1 });
const EPSILON = 1e-4;

/** @param {number} value */
const clamp01 = (value) => Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;

/** The smallest part of a picture a crop may keep, as a fraction of its side. */
const MIN_SPAN = 0.001;

/** A crop side's length from `start`: zero or unreadable keeps the rest, and it never passes the edge. */
/** @param {number} start @param {number} raw @returns {number} */
function spanFrom(start, raw) {
  const size = Number(raw);
  const wanted = size ? Math.max(MIN_SPAN, size) : 1;
  return Math.min(1 - start, wanted);
}

/** @param {Pick<CanvasNode, "folio">} node @returns {Box} */
function cropOf(node) {
  const stored = node?.folio?.crop;
  if (stored === null || typeof stored !== "object" || Array.isArray(stored)) return FULL;
  const left = clamp01(Number(stored.x));
  const top = clamp01(Number(stored.y));
  return { x: left, y: top, w: spanFrom(left, stored.w), h: spanFrom(top, stored.h) };
}

/** @param {Pick<CanvasNode, "folio">} node @returns {boolean} */
function isCropped(node) {
  const c = cropOf(node);
  return c.x > EPSILON || c.y > EPSILON || c.w < 1 - EPSILON || c.h < 1 - EPSILON;
}

/** @param {Pick<CanvasNode, "folio">} node @returns {Flip} */
function flipOf(node) {
  return { h: node?.folio?.flipH === true, v: node?.folio?.flipV === true };
}

/** The crop as a CSS `object-view-box` ('' for the whole picture). */
/** @param {Box} crop @returns {string} */
function viewBox(crop) {
  if (!crop || (crop.x <= EPSILON && crop.y <= EPSILON && crop.w >= 1 - EPSILON && crop.h >= 1 - EPSILON)) return "";
  /** @type {(value: number) => string} */
  const percent = (value) => `${+(Math.max(0, value) * 100).toFixed(4)}%`;
  return `inset(${percent(crop.y)} ${percent(1 - crop.x - crop.w)} ${percent(1 - crop.y - crop.h)} ${percent(crop.x)})`;
}

/** A flip as a CSS transform ('' for none). */
/** @param {Flip} flip @returns {string} */
function flipTransform(flip) {
  return flip?.h || flip?.v ? `scale(${flip.h ? -1 : 1}, ${flip.v ? -1 : 1})` : "";
}

/**
 * What a picture element really shows: `box` is the element (world units) and `fit` its object-fit.
 * Contain letterboxes the cropped picture inside the box; cover shows a centred part of the crop,
 * which then is the crop really shown.
 */
/** @param {Box} box @param {Pick<Box, "w" | "h">} natural @param {Box} crop @param {string} [fit]
 * @returns {{ shown: Box, crop: Box }} */
function visiblePart(box, natural, crop, fit = "contain") {
  const content = (natural.w * crop.w) / (natural.h * crop.h);
  const frame = box.w / box.h;
  if (!(content > 0) || !(frame > 0)) return { shown: { ...box }, crop: { ...crop } };
  if (fit === "cover") {
    if (content > frame) {
      const keep = frame / content;
      return { shown: { ...box }, crop: { ...crop, x: crop.x + (crop.w * (1 - keep)) / 2, w: crop.w * keep } };
    }
    const keep = content / frame;
    return { shown: { ...box }, crop: { ...crop, y: crop.y + (crop.h * (1 - keep)) / 2, h: crop.h * keep } };
  }
  if (content > frame) {
    const h = box.w / content;
    return { shown: { x: box.x, y: box.y + (box.h - h) / 2, w: box.w, h }, crop: { ...crop } };
  }
  const w = box.h * content;
  return { shown: { x: box.x + (box.w - w) / 2, y: box.y, w, h: box.h }, crop: { ...crop } };
}

/** Where the whole picture sits, as shown (a flip mirrors where the crop is in it). */
/** @param {Box} shown @param {Box} crop @param {Flip} flip @returns {Box} */
function wholeRect(shown, crop, flip) {
  const w = shown.w / crop.w, h = shown.h / crop.h;
  const cx = flip.h ? 1 - crop.x - crop.w : crop.x;
  const cy = flip.v ? 1 - crop.y - crop.h : crop.y;
  return { x: shown.x - cx * w, y: shown.y - cy * h, w, h };
}

/** The frame (world units) that shows `crop` of the whole picture placed at `whole`. */
/** @param {Box} whole @param {Box} crop @param {Flip} flip @returns {Box} */
function frameOf(whole, crop, flip) {
  const cx = flip.h ? 1 - crop.x - crop.w : crop.x;
  const cy = flip.v ? 1 - crop.y - crop.h : crop.y;
  return { x: whole.x + cx * whole.w, y: whole.y + cy * whole.h, w: crop.w * whole.w, h: crop.h * whole.h };
}

/** The crop (unflipped fractions) a frame chooses on the whole picture placed at `whole`. */
/** @param {Box} whole @param {Box} frame @param {Flip} flip @returns {Box} */
function cropFromFrame(whole, frame, flip) {
  const fx = (frame.x - whole.x) / whole.w, fy = (frame.y - whole.y) / whole.h;
  const w = Math.min(1, frame.w / whole.w), h = Math.min(1, frame.h / whole.h);
  const x = clamp01(flip.h ? 1 - fx - w : fx), y = clamp01(flip.v ? 1 - fy - h : fy);
  return { x, y, w: Math.min(w, 1 - x), h: Math.min(h, 1 - y) };
}

/**
 * Drag a frame handle ('n', 'se', … or 'move') by (dx, dy), keeping the frame inside the whole
 * picture and at least `min` units across. `ratio` (width / height) keeps proportions from corners
 * and edges alike.
 */
/** @param {Box} start @param {string} handle @param {number} dx @param {number} dy @param {Box} whole
 * @param {{ ratio?: number, min?: number }} [options] @returns {Box} */
function dragFrame(start, handle, dx, dy, whole, { ratio = 0, min = 8 } = {}) {
  const right = whole.x + whole.w, bottom = whole.y + whole.h;
  if (handle === "move") {
    const x = Math.max(whole.x, Math.min(right - start.w, start.x + dx));
    const y = Math.max(whole.y, Math.min(bottom - start.h, start.y + dy));
    return { ...start, x, y };
  }
  let left = start.x, top = start.y, r = start.x + start.w, b = start.y + start.h;
  if (handle.includes("w")) left = Math.max(whole.x, Math.min(r - min, left + dx));
  if (handle.includes("e")) r = Math.min(right, Math.max(left + min, r + dx));
  if (handle.includes("n")) top = Math.max(whole.y, Math.min(b - min, top + dy));
  if (handle.includes("s")) b = Math.min(bottom, Math.max(top + min, b + dy));
  if (ratio > 0) {
    const horizontal = handle.includes("w") || handle.includes("e");
    const vertical = handle.includes("n") || handle.includes("s");
    let w = r - left, h = b - top;
    // Corners follow the larger change; edges grow the other side around the centre.
    if (horizontal && (!vertical || w / ratio >= h)) h = w / ratio;
    else w = h * ratio;
    // Keep within the picture: shrink until both sides fit.
    const anchorX = handle.includes("w") ? r : handle.includes("e") ? left : (left + r) / 2;
    const anchorY = handle.includes("n") ? b : handle.includes("s") ? top : (top + b) / 2;
    const roomX = handle.includes("w") ? anchorX - whole.x : handle.includes("e") ? right - anchorX : 2 * Math.min(anchorX - whole.x, right - anchorX);
    const roomY = handle.includes("n") ? anchorY - whole.y : handle.includes("s") ? bottom - anchorY : 2 * Math.min(anchorY - whole.y, bottom - anchorY);
    const scale = Math.min(1, roomX / w, roomY / h);
    w *= scale; h *= scale;
    left = handle.includes("w") ? anchorX - w : handle.includes("e") ? anchorX : anchorX - w / 2;
    top = handle.includes("n") ? anchorY - h : handle.includes("s") ? anchorY : anchorY - h / 2;
    return { x: left, y: top, w, h };
  }
  return { x: left, y: top, w: r - left, h: b - top };
}

/** The largest frame with `ratio` (width / height) inside the whole picture, centred on `around`. */
/** @param {Box} whole @param {number} ratio @param {Box} [around] @returns {Box} */
function ratioFrame(whole, ratio, around) {
  let w = whole.w, h = w / ratio;
  if (h > whole.h) { h = whole.h; w = h * ratio; }
  const cx = around ? around.x + around.w / 2 : whole.x + whole.w / 2;
  const cy = around ? around.y + around.h / 2 : whole.y + whole.h / 2;
  const x = Math.max(whole.x, Math.min(whole.x + whole.w - w, cx - w / 2));
  const y = Math.max(whole.y, Math.min(whole.y + whole.h - h, cy - h / 2));
  return { x, y, w, h };
}

/**
 * The card box that shows `frame` in place of `box` (the picture element), keeping the card's
 * chrome (name bar, padding, caption) around the picture as it was.
 */
/** @param {CanvasNode} node @param {Box} box @param {Box} frame @returns {Rect} */
function cardFor(node, box, frame) {
  /** @type {(value: number) => number} */
  const round = (value) => Math.round(value * 100) / 100;
  return {
    x: round(node.x + (frame.x - box.x)),
    y: round(node.y + (frame.y - box.y)),
    width: round(Math.max(24, node.width + (frame.w - box.w))),
    height: round(Math.max(24, node.height + (frame.h - box.h))),
  };
}

/** A tidy label for a width / height ratio ("16:9", "4:3", "1.85:1"). */
/** @param {number} width @param {number} height @returns {string} */
function aspectLabel(width, height) {
  if (!(width > 0) || !(height > 0)) return "";
  /** @type {(a: number, b: number) => number} */
  const gcd = (a, b) => (b ? gcd(b, a % b) : a);
  const g = gcd(Math.round(width), Math.round(height));
  const a = Math.round(width) / g, b = Math.round(height) / g;
  if (a <= 32 && b <= 32) return `${a}:${b}`;
  const known = [[1, 1], [4, 3], [3, 4], [3, 2], [2, 3], [16, 9], [9, 16], [16, 10], [10, 16], [21, 9], [5, 4], [4, 5]];
  const value = width / height;
  const near = known.find(([p, q]) => Math.abs(value - p / q) / (p / q) < 0.01);
  if (near) return `${near[0]}:${near[1]}`;
  return value >= 1 ? `${value.toFixed(2)}:1` : `1:${(1 / value).toFixed(2)}`;
}

/** "2.4 MB" (binary units, like Finder's decimal ones closely enough for a glance). */
/** @param {number | undefined} bytes @returns {string} */
function formatBytes(bytes) {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value < 0) return "";
  if (value < 1024) return `${value} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let size = value / 1024, unit = 0;
  while (size >= 1024 && unit < units.length - 1) { size /= 1024; unit += 1; }
  return `${size >= 100 ? Math.round(size) : size.toFixed(1)} ${units[unit]}`;
}

/** "1:05", "1:02:03" for seconds. */
/** @param {number} seconds @returns {string} */
function formatDuration(seconds) {
  const value = Number(seconds);
  if (!Number.isFinite(value) || value < 0) return "";
  const total = Math.round(value);
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), sec = total % 60;
  const two = (/** @type {number} */ n) => String(n).padStart(2, "0");
  return h ? `${h}:${two(m)}:${two(sec)}` : `${m}:${two(sec)}`;
}

export {
  formatBytes, formatDuration,
  FULL, cropOf, isCropped, flipOf, viewBox, flipTransform, visiblePart, wholeRect, frameOf, cropFromFrame,
  dragFrame, ratioFrame, cardFor, aspectLabel,
};
