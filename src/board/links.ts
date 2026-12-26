import { Notice } from "obsidian";
import { t } from "../i18n/index.ts";
import { attachmentName, measureMedia } from "../media/attachments.ts";
import { readLink } from "../media/link-preview.ts";
import type { LinkPreview, Point } from "../types/canvas.ts";
import type { Board } from "./board.ts";
import { snapSize } from "./grid.ts";

const WIDTH = 320, WORDS = 112;

/** Adds a link card at `at`, or in the middle of the view, and fills in its preview when it arrives. */
export function addLink(board: Board, url: string, at?: Point) {
  const id = board.add({ type: "link", url }, at);
  if (board.prefs.linkPreview) void loadPreview(board, id);
  return id;
}

/**
 * Reads the card's page and stores its title, summary and cover (as an attachment) on the card.
 * `asked`: the user chose to, so it is an undo step of its own; else it joins the step that set the address.
 */
export async function loadPreview(board: Board, id: string, asked = false) {
  const url = board.nodes.find(n => n.id === id)?.url;
  if (!url) return;
  // The card may be gone, or point elsewhere, by the time the page answers.
  const current = () => board.life.signal.aborted ? undefined : board.nodes.find(n => n.id === id && n.url === url);
  const loading = (on: boolean) => board.items.get(id)?.el.classList.toggle("is-link-loading", on);
  loading(true);
  try {
    const found = await readLink(url);
    if (!current()) return;
    if (!found) throw Error("No preview");
    const preview: LinkPreview = { url };
    if (found.title) preview.title = found.title;
    if (found.description) preview.description = found.description;
    let ratio = 0;
    const { vault, fileManager } = board.view.app;
    if (found.cover) {
      const size = await measureMedia(board.dom.defaultView, "image", found.cover);
      const data = await found.cover.arrayBuffer();
      if (!current()) return;
      if (size?.width && size.height) {
        const path = await fileManager.getAvailablePathForAttachment(attachmentName(found.cover), board.session.file.path);
        preview.cover = (await vault.createBinary(path, data))?.path || path;
        ratio = Math.min(.75, Math.max(.4, size.height / size.width));
      }
    }
    const node = current();
    if (!node) return;
    if (!preview.title && !preview.description && !preview.cover) throw Error("No preview");
    // A first preview makes room for itself, about the card's middle; later the size is the user's.
    const start = board.prefs.cardDefaults?.link?.initial;
    const box = { x: node.x, y: node.y, width: node.width, height: node.height };
    if (!node.folio?.preview && !start?.width && !start?.height) {
      const width = Math.max(node.width, WIDTH);
      Object.assign(box, snapSize(board, node, { width, height: Math.max(node.height, Math.round(width * ratio) + WORDS) }));
      box.x = Math.round(node.x + (node.width - box.width) / 2);
      box.y = Math.round(node.y + (node.height - box.height) / 2);
    }
    board.patch(id, { ...box, folio: { ...node.folio, preview } }, { history: asked, layout: true, groups: true, redraw: true });
  } catch (error) {
    console.warn("Folio Canvas link preview", error);
    if (current()) new Notice(t("board.previewFailed"));
  } finally {
    loading(false);
  }
}

