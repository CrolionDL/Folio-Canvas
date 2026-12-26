import { requestUrl } from "obsidian";
import { MIME_EXTENSIONS } from "./attachments.ts";
import type { CanvasNode, LinkPreview } from "../types/canvas.ts";

// What a web page says about itself for link previews: its title, summary and cover picture.
// Pages are read only when a link is added, its address changes or the user asks again.

const TIMEOUT = 15000;
const MAX_COVER = 10 * 1024 * 1024;
/** Addresses that are plainly downloads: reading one would fetch the whole file. */
const DOWNLOAD = /\.(zip|rar|7z|gz|tgz|dmg|pkg|exe|msi|iso|apk|pdf|docx?|xlsx?|pptx?|mp[34]|m4[av]|mov|webm|wav|flac)$/i;

type PageInfo = { title: string, description: string, image: string };

/** The stored preview of a link card, as long as it belongs to the card's present address. */
export function previewOf(node: CanvasNode): LinkPreview | null {
  const preview = node.folio?.preview;
  return preview && typeof preview === "object" && preview.url === node.url ? preview : null;
}

function clean(text: string | null | undefined, limit: number) {
  const value = (text || "").replace(/\s+/g, " ").trim();
  return value.length > limit ? value.slice(0, limit).trimEnd() + "…" : value;
}

function webAddress(value: string | undefined, base: string) {
  if (!value) return "";
  try {
    const url = new URL(value, base);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : "";
  } catch {
    return "";
  }
}

/** Reads the page's Open Graph, Twitter and plain HTML descriptions. The parsed page never runs or loads anything. */
export function pageInfo(html: string, address: string): PageInfo {
  const page = new DOMParser().parseFromString(html, "text/html");
  const meta = new Map<string, string>();
  for (const tag of Array.from(page.querySelectorAll("meta"))) {
    const name = (tag.getAttribute("property") || tag.getAttribute("name") || "").toLowerCase();
    const content = tag.getAttribute("content")?.trim();
    if (name && content && !meta.has(name)) meta.set(name, content);
  }
  const first = (...names: string[]) => names.map(name => meta.get(name)).find(Boolean);
  return {
    title: clean(first("og:title", "twitter:title") || page.querySelector("title")?.textContent, 300),
    description: clean(first("og:description", "twitter:description", "description"), 500),
    image: webAddress(first("og:image:secure_url", "og:image", "og:image:url", "twitter:image", "twitter:image:src"), address),
  };
}

function header(headers: Record<string, string>, name: string) {
  return Object.entries(headers || {}).find(([key]) => key.toLowerCase() === name)?.[1] || "";
}

function decode(data: ArrayBuffer, type: string) {
  const start = new TextDecoder("latin1").decode(data.slice(0, 4096));
  const charset = /charset=["']?([\w-]+)/i.exec(type)?.[1] || /<meta[^>]*charset=["']?([\w-]+)/i.exec(start)?.[1] || "utf-8";
  try {
    return new TextDecoder(charset).decode(data);
  } catch {
    return new TextDecoder().decode(data);
  }
}

async function get(url: string) {
  let timer = 0;
  const late = new Promise<never>((_, reject) => { timer = window.setTimeout(() => reject(Error("Timed out")), TIMEOUT); });
  try {
    const response = await Promise.race([requestUrl({ url, throw: false }), late]);
    if (response.status < 200 || response.status >= 300) throw Error("HTTP " + response.status);
    return { data: response.arrayBuffer, type: header(response.headers, "content-type").toLowerCase() };
  } finally {
    window.clearTimeout(timer);
  }
}

function picture({ data, type }: { data: ArrayBuffer, type: string }, host: string) {
  const mime = type.split(";")[0].trim().replace("image/jpg", "image/jpeg");
  const extension = mime.startsWith("image/") && MIME_EXTENSIONS[mime];
  if (!extension || !data.byteLength || data.byteLength > MAX_COVER) return null;
  return new File([data], `${host.replace(/^www\./, "")} preview.${extension}`, { type: mime });
}

/** The page's title and summary with its cover as a file, or null when it offers none of them. */
export async function readLink(address: string): Promise<{ title: string, description: string, cover: File | null } | null> {
  const url = new URL(address);
  if (DOWNLOAD.test(url.pathname)) return null;
  const page = await get(url.href);
  if (page.type.startsWith("image/")) {
    const cover = picture(page, url.hostname);
    return cover && { title: "", description: "", cover };
  }
  if (page.type && !/html|xml/.test(page.type)) return null;
  const { title, description, image } = pageInfo(decode(page.data, page.type), url.href);
  // A cover that cannot be read leaves a preview of words.
  const cover = image ? await get(image).then(found => picture(found, url.hostname), () => null) : null;
  return title || description || cover ? { title, description, cover } : null;
}
