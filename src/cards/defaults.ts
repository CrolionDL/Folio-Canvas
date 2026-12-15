import type { CanvasNode, FolioNodeData } from "../types/canvas.ts";
import { initializeReference, readInitial, type Initial } from "./initial.ts";
import { VERSION } from "../ui/palette.ts";
import { isImagePath, swatchPatch } from "./appearance.ts";

export const defaultGroups = [
  ["note", "text", "sticky", "callout", "checklist"],
  ["table", "mindmap", "kanban", "calendar"],
  ["file", "attachment", "image", "link"],
  ["column", "group", "swatch", "drawing"],
] as const;
export type DefaultKind = typeof defaultGroups[number][number];
export type CardStyle = Pick<FolioNodeData, "palette"|"border"|"borderColor"|"borderWidth"|"radius"|"shadow"|"fontFamily"|"fontSize"|"fontColor"|"textAlign"> & {
  color?: string;
  initial?: Initial;
  ink?: string;
  swatch?: string;
};
export type CardDefaults = Partial<Record<DefaultKind, CardStyle>>;
const hex = (v: unknown): v is string => typeof v === "string" && /^#[a-f0-9]{6}$/i.test(v);
const object = (v: unknown): v is Record<string,unknown> => !!v && typeof v === "object" && !Array.isArray(v);

// Never spread arbitrary settings into a node. A corrupt entry must not change its kind or content.
export function readCardDefaults(input: unknown): CardDefaults {
  const result: CardDefaults = {};
  if (!object(input)) return result;
  for (const kind of defaultGroups.flat()) {
    const raw = input[kind];
    if (!object(raw)) continue;
    const style: CardStyle = {};
    const initial = readInitial(kind, raw.initial);
    if (initial) style.initial = initial;
    if (hex(raw.color) || (typeof raw.color === "string" && /^[1-6]$/.test(raw.color))) {
      style.color = raw.color;
      if (raw.palette === VERSION || raw.palette === "classic") style.palette = raw.palette;
    }
    if (kind === "swatch" && hex(raw.swatch)) style.swatch = raw.swatch;
    if (kind === "drawing" && hex(raw.ink)) style.ink = raw.ink;
    if (raw.border === "solid" || raw.border === "dashed" || raw.border === "none") style.border = raw.border;
    if (hex(raw.borderColor)) style.borderColor = raw.borderColor;
    if (typeof raw.borderWidth === "number" && [1,2,3,4,6].includes(raw.borderWidth)) style.borderWidth = raw.borderWidth;
    if (typeof raw.radius === "number" && [0,7,14,24].includes(raw.radius)) style.radius = raw.radius;
    if (raw.shadow === "none" || raw.shadow === "soft" || raw.shadow === "lifted") style.shadow = raw.shadow;
    if (raw.fontFamily === "mono" || raw.fontFamily === "sans" || raw.fontFamily === "serif") style.fontFamily = raw.fontFamily;
    if (typeof raw.fontSize === "number" && raw.fontSize >= 8 && raw.fontSize <= 144) style.fontSize = raw.fontSize;
    if (hex(raw.fontColor) || raw.fontColor === "auto" || raw.fontColor === "var(--text-normal)") style.fontColor = raw.fontColor;
    if (raw.textAlign === "left" || raw.textAlign === "center" || raw.textAlign === "right") style.textAlign = raw.textAlign;
    if (Object.keys(style).length) result[kind] = style;
  }
  return result;
}

export function defaultKind(node: Partial<CanvasNode>): DefaultKind {
  if (node.type === "file") return isImagePath(node.file) ? "image" : /\.md$/i.test(node.file ?? "") ? "file" : "attachment";
  return node.folio?.kind ?? (node.type === "group" || node.type === "link" ? node.type : "note");
}

/** For freshly generated fields only. Clipboard clones, conversions and loaded nodes bypass this. */
export function styleNewCard<T extends Partial<CanvasNode>>(node: T, defaults?: CardDefaults): T {
  const style = defaults?.[defaultKind(node)];
  if (!style) return node;
  const { color, swatch, ink: _ink, initial, ...appearance } = style;
  if (initial) initializeReference(node, defaultKind(node), initial);
  if (color) node.color = color;
  if (Object.keys(appearance).length) node.folio = { ...node.folio, ...appearance };
  if (swatch && node.folio?.kind === "swatch") Object.assign(node, swatchPatch(node as CanvasNode, { color: swatch }));
  return node;
}
