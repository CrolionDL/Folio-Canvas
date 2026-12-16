import type { ViewWindow } from "../types/host.ts";
import type { TAbstractFile, TFile } from "obsidian";
import type { Point, Rect, CanvasNode } from "../types/canvas.ts";

// Files that arrive from outside the vault (Finder drops, pasted screenshots)
// are stored as attachments and placed on the board as file cards.

type DroppedFile = { name: string, type: string };
type MediaSize = { width: number, height: number };

export function isVaultFile(file: TAbstractFile | null | undefined): file is TFile {
  return !!file && "extension" in file;
}

const IMAGE = /\.(png|jpe?g|gif|webp|avif|bmp|svg)$/i;
const VIDEO = /\.(mp4|webm|mov|m4v|ogv)$/i;
const AUDIO = /\.(mp3|wav|m4a|flac|ogg|oga|opus|aac)$/i;
const MIME_EXTENSIONS: Record<string, string> = {
  "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp", "image/avif": "avif",
  "image/svg+xml": "svg", "image/bmp": "bmp", "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov",
  "audio/mpeg": "mp3", "audio/wav": "wav", "audio/x-wav": "wav", "audio/mp4": "m4a", "audio/ogg": "ogg",
  "application/pdf": "pdf",
};
/** Card sizes for media whose dimensions are not known yet: 4:3 pictures, 16:9 video, a strip for audio. */
const DEFAULT_SIZE: Record<string, MediaSize> = {
  image: { width: 360, height: 270 },
  video: { width: 512, height: 288 },
  audio: { width: 320, height: 80 },
  other: { width: 320, height: 200 },
};
const GAP = 24;

function mediaKind(name: string): "image" | "video" | "audio" | "other" {
  if (IMAGE.test(name)) return "image";
  if (VIDEO.test(name)) return "video";
  if (AUDIO.test(name)) return "audio";
  return "other";
}

/** A vault-safe file name: NFC, without characters Obsidian rejects, within 200 bytes. */
function safeFileName(name: string): string {
  let value = String(name || "").normalize("NFC").replace(/[\\/:*?"<>|#^[\]]/g, " ").replace(/\s+/g, " ").trim();
  if (!value || value === "." || value === "..") value = "file";
  const dot = value.lastIndexOf(".");
  const ext = dot > 0 ? value.slice(dot) : "";
  const base = dot > 0 ? value.slice(0, dot) : value;
  return fitBytes(base, 200 - utf8Length(ext)).trim() + ext;
}

function utf8Length(text: string): number {
  return new TextEncoder().encode(text).length;
}

/** The longest start of `text`, whole characters only, within `budget` UTF-8 bytes; at least one character. */
function fitBytes(text: string, budget: number): string {
  const characters = [...text];
  let used = 0;
  let count = 0;
  while (count < characters.length) {
    const size = utf8Length(characters[count]);
    if (used + size > budget && count > 0) break;
    used += size;
    count++;
  }
  return characters.slice(0, count).join("");
}

function stamp(date: Date): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return date.getFullYear() + two(date.getMonth() + 1) + two(date.getDate()) +
    two(date.getHours()) + two(date.getMinutes()) + two(date.getSeconds());
}

/**
 * The name to store a pasted or dropped file under. Clipboard images carry a
 * generic name ("image.png") or none: they get Obsidian's "Pasted image" form.
 */
function attachmentName(file: DroppedFile, date: Date = new Date()): string {
  const name = String(file?.name || "");
  const generic = !name || /^image\.(png|jpe?g|gif|webp)$/i.test(name);
  if (!generic) return safeFileName(name);
  const ext = MIME_EXTENSIONS[file?.type] || name.split(".").pop() || "png";
  return "Pasted image " + stamp(date) + "." + ext;
}

/** Fit natural media dimensions into a sensible card. */
function fitSize(kind: string, width: number | undefined, height: number | undefined, bounds?: { width?: number; height?: number }): MediaSize {
  if (width === undefined || height === undefined || !(width > 0 && height > 0)) return { ...(DEFAULT_SIZE[kind] || DEFAULT_SIZE.other) };
  const max = kind === "image" ? 480 : 560;
  const scale = kind === "image" && (bounds?.width || bounds?.height)
    ? Math.min(1, (bounds.width ?? Infinity) / width, (bounds.height ?? Infinity) / height)
    : Math.min(1, max / Math.max(width, height));
  return {
    width: Math.max(40, Math.round(width * scale)),
    height: Math.max(30, Math.round(height * scale)),
  };
}

/** Cards in a row centred on `at`, in the given order. */
function layoutRow(sizes: MediaSize[], at: Point): Rect[] {
  const total = sizes.reduce((sum, size) => sum + size.width, 0) + GAP * Math.max(0, sizes.length - 1);
  let x = at.x - total / 2;
  return sizes.map((size) => {
    const rect = { x: Math.round(x), y: Math.round(at.y - size.height / 2), width: size.width, height: size.height };
    x += size.width + GAP;
    return rect;
  });
}

/** Natural size of an image or video, from a Blob or a URL. Resolves null when unknown. */
function measureMedia(win: ViewWindow, kind: string, source: string | Blob, timeout: number = 2500): Promise<MediaSize | null> {
  if (kind !== "image" && kind !== "video") return Promise.resolve(null);
  return new Promise((resolve) => {
    const url = typeof source === "string" ? source : win.URL.createObjectURL(source);
    const done = (size: MediaSize | null) => {
      window.clearTimeout(timer);
      if (typeof source !== "string") win.URL.revokeObjectURL(url);
      resolve(size);
    };
    const timer = window.setTimeout(() => done(null), timeout);
    if (kind === "image") {
      const img = new win.Image();
      img.onload = () => done({ width: img.naturalWidth, height: img.naturalHeight });
      img.onerror = () => done(null);
      img.src = url;
    } else {
      const video = win.document.createDocumentFragment().createEl("video");
      video.preload = "metadata";
      video.muted = true;
      video.onloadedmetadata = () => done({ width: video.videoWidth, height: video.videoHeight });
      video.onerror = () => done(null);
      video.src = url;
    }
  });
}

/** Whether resizing this card keeps its proportions: images do unless unlocked, other cards only when locked. */
function locksRatio(node: CanvasNode): boolean {
  const locked = node?.folio?.lockRatio;
  if (typeof locked === "boolean") return locked;
  return node?.type === "file" && typeof node.file === "string" && mediaKind(node.file) === "image";
}

export {
  locksRatio, attachmentName, fitSize, layoutRow, measureMedia, mediaKind, safeFileName, DEFAULT_SIZE };
