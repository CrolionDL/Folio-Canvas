import { t } from "../i18n/index.ts";
import type { CanvasNode } from "../types/canvas.ts";
import type { CardContext } from "../types/card.ts";
import { styleNewCard, type DefaultKind, type CardStyle } from "../cards/defaults.ts";
import { structural, structureFields, defaultLanes, type Attachment } from "../cards/initial.ts";
import { todayISO } from "../cards/calendar/model.ts";
import { newMindmapFields } from "../cards/mindmap/model.ts";
import { gridToMarkdown, readTable } from "../cards/table/model.ts";
import { measureTable } from "../cards/table/surface.ts";
import { renderTable } from "../cards/table/editor.ts";
import { measureNewNote } from "../cards/content.ts";
import { renderCard } from "../cards/render.ts";
import { drawIcon } from "../ui/icons.ts";
import { fitSize } from "../media/attachments.ts";

export const hasInitial = (kind: DefaultKind) => structural.some(item => item === kind) ||
  kind === "image" || kind === "link" || kind === "file" || kind === "attachment";

export type PreviewState = { example: boolean; attachment: Attachment; picker: boolean };
const landscape = "data:image/svg+xml," + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540"><rect fill="#c4dfed" width="960" height="540"/><circle fill="#fff1c7" cx="675" cy="155" r="78"/><path d="M0 345L300 68 530 301 770 169 960 328V540H0Z" fill="#789aaa"/><path d="M0 218Q280 415 510 360T960 266V540H0Z" fill="#427d79"/><path d="M0 420Q250 325 470 435T960 412V540H0Z" fill="#24585e"/></svg>');

// Construct the same fields as creation, then add optional local examples to this private node.
function previewNode(kind: DefaultKind, style: CardStyle, state: PreviewState) {
  const start = style.initial ?? {};
  const node: CanvasNode = { id: "preview", type: "text", x: 0, y: 0, width: 250, height: 140 };
  let sampleFile: CardContext["sampleFile"];
  if (kind === "table" || kind === "mindmap" || kind === "kanban" || kind === "calendar") {
    Object.assign(node, structureFields(kind, start));
    if (state.example && node.folio) {
      if (kind === "mindmap") Object.assign(node, newMindmapFields(start, true));
      if (kind === "table") {
        const { grid, align } = readTable(node);
        grid[1][0] = t("defaults.sampleItem");
        if (grid[1].length > 1) grid[1][1] = t("widget.inProgress");
        node.text = gridToMarkdown(grid, align);
      }
      if (kind === "kanban") {
        const tasks = [t("defaults.sampleItem"), t("defaults.review"), t("settings.sample")];
        node.text = (start.lanes ?? defaultLanes()).map((title,i) =>
          "## " + title + "\n\n- [" + (i === 2 ? "x" : " ") + "] " + tasks[i % tasks.length]).join("\n\n");
      }
      if (kind === "calendar") node.folio.notes = [
        { id: "review", date: todayISO(), text: t("defaults.review"), importance: "high" },
        { id: "finished", date: todayISO(), text: t("defaults.sampleItem"), done: true },
      ];
    }
  } else if (kind === "link") {
    node.type = "link";
    node.url = "https://example.org/project/notes";
    node.title = t("defaults.sampleName");
  } else {
    const ext = kind === "image" ? "png" : kind === "file" ? "md" :
      { pdf: "pdf", base: "base", audio: "mp3", video: "mp4", other: "zip" }[state.attachment];
    node.type = "file";
    node.file = t("defaults.sampleName") + "." + ext;
    sampleFile = { name: node.file, extension: ext, content: kind === "image" ? landscape : t("settings.sample") };
    if (kind === "image") {
      if (!state.picker) node.folio = { showName: false };
      if (!state.picker || start.width || start.height) Object.assign(node, fitSize("image",960,540,start));
    }
  }
  styleNewCard(node, { [kind]: style });
  return { node, sampleFile };
}

export function initialPreview(stage: HTMLElement, kind: DefaultKind, style: CardStyle, state: PreviewState) {
  const { node, sampleFile } = previewNode(kind, style, state);
  if (kind === "table") Object.assign(node, measureTable(stage,node));
  const host = stage.createDiv({ cls: "fc-initial-host" });
  host.inert = true;
  host.style.width = node.width + "px";
  host.style.height = node.height + "px";
  const fit = () => {
    if (!stage.clientWidth) return;
    const scale = Math.min(1, (stage.clientWidth - 32) / node.width, 320 / node.height);
    stage.style.height = Math.max(118, Math.ceil(scale * node.height) + 36) + "px";
    host.style.transform = "scale(" + scale + ")";
  };
  fit();
  const observer = new ResizeObserver(fit);
  observer.observe(stage);
  const ctrl = renderCard(host,node,{
    sampleFile, selected: false, isSelected: () => false, patch: () => false, select: () => {}, move: () => {},
    icon: drawIcon, renderTable, nodes: () => [],
    markdown: (text, parent) => {
      if (sampleFile) {
        parent.createEl("strong", { text: t("defaults.review") });
        parent.createEl("p", { text: sampleFile.content });
      } else parent.setText(text);
      return Promise.resolve();
    },
  });
  if (kind === "file" && style.initial?.autoHeight) measureNewNote(host, height => {
    node.height = height;
    host.style.height = height + "px";
    fit();
  });
  return { node, card: host.querySelector<HTMLElement>(".folio-card") ?? host,
    dispose: () => { observer.disconnect(); ctrl.dispose(); } };
}
