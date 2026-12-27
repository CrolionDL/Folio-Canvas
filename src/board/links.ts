import { Notice } from "obsidian";
import { t } from "../i18n/index.ts";
import { attachmentName, measureMedia } from "../media/attachments.ts";
import { readLink } from "../media/link-preview.ts";
import type { HistoryUpdate } from "../core/document.ts";
import { layoutColumns } from "../layout/columns.ts";
import { fitGroups } from "../layout/groups.ts";
import type { BoardItem } from "../types/card.ts";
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

export function cancelPreview(item: BoardItem) {
  item.previewRequest?.resume?.();
  delete item.previewRequest;
  item.el.classList.remove("is-link-loading");
}

type Size = { width: number, height: number };

/** Apply the preview to each step's own position, size and neighbours, never a saved copy of the card. */
function previewUpdate(id: string, preview: LinkPreview, since: number, initial: Size, size?: Size): HistoryUpdate {
  return {
    key: "preview:" + id,
    since,
    apply(draft, before) {
      if (!draft.nodes || !before.nodes) return;
      const node = draft.nodes.find(n => n.id === id);
      if (node?.type !== "link" || node.url !== preview.url) return;
      const grow = size && !node.folio?.preview && node.width === initial.width && node.height === initial.height;
      node.folio = { ...node.folio, preview };
      if (!grow) return;
      node.x = Math.round(node.x + (node.width - size.width) / 2);
      node.y = Math.round(node.y + (node.height - size.height) / 2);
      Object.assign(node, size);
      fitGroups(before.nodes, draft.nodes, layoutColumns(before.nodes, draft.nodes, new Set([id])));
    },
  };
}

/**
 * Reads the card's page and stores its title, summary and cover (as an attachment) on the card.
 * `asked`: the user chose to, so it is an undo step of its own; else it joins the step that set the address.
 */
export async function loadPreview(board: Board, id: string, asked = false) {
  const item = board.items.get(id);
  if (!item || item.node.type !== "link" || !item.node.url || board.life.signal.aborted) return;
  const { url, width, height } = item.node;
  const { doc } = board.session;
  const since = doc.position;
  if (item.previewRequest) cancelPreview(item);
  const request: NonNullable<BoardItem["previewRequest"]> = {};
  item.previewRequest = request;
  item.el.classList.add("is-link-loading");
  const current = () => !board.life.signal.aborted && board.session.doc === doc && item.previewRequest === request
    && item.node.url === url && (asked || doc.position >= since);
  // Resolving on editor close resumes after the synchronous URL commit or cancellation.
  const waitForEditor = async () => {
    while (current() && item.ctrl?.isEditing()) await new Promise<void>(resolve => { request.resume = resolve; });
  };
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
        await waitForEditor();
        if (!current()) return;
        preview.cover = (await vault.createBinary(path, data))?.path || path;
        ratio = Math.min(.75, Math.max(.4, size.height / size.width));
      }
    }
    await waitForEditor();
    if (!current()) return;
    if (!preview.title && !preview.description && !preview.cover) throw Error("No preview");
    const start = board.prefs.cardDefaults?.link?.initial;
    const targetWidth = Math.max(width, WIDTH);
    const size = start?.width || start?.height ? undefined : snapSize(board, item.node, {
      width: targetWidth, height: Math.max(height, Math.round(targetWidth * ratio) + WORDS),
    });
    const update = previewUpdate(id, preview, since, { width, height }, size);
    board.commit(draft => update.apply(draft, board.data), asked ? {} : { amend: update });
  } catch (error) {
    console.warn("Folio Canvas link preview", error);
    if (current()) new Notice(t("board.previewFailed"));
  } finally {
    if (item.previewRequest === request) cancelPreview(item);
  }
}

