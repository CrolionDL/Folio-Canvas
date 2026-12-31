import { t } from "../i18n/index.ts";
import { Modal, Notice, setIcon } from "obsidian";
import { batchCardColors, cardColorPatch } from "../cards/appearance.ts";
import { mindmapFromOutline, readMindmap } from "../cards/mindmap/model.ts";
import { tableFromGrid } from "../cards/table/model.ts";
import { measureTable } from "../cards/table/surface.ts";
import { columnContents, columnHeader } from "../layout/columns.ts";
import { contains } from "../layout/geometry.ts";
import { isVaultFile } from "../media/attachments.ts";
import type { CanvasEdge, CanvasNode, EdgeRoute, MindmapTopic, Point, Rect } from "../types/canvas.ts";
import type { PointerLike, ToolCommand } from "../types/card.ts";
import { art } from "../ui/art.ts";
import { optionStrip } from "../ui/controls.ts";
import type { Board } from "./board.ts";
import {
  type EditableEdge, type MenuItem, type Origin, TEXT_CREATE_KINDS, allEdges, classic, creationTools,
  inks, isEdgeRoute, PICK_TOOLS, toolIcon, uid,
} from "./common.ts";
import { addLink, loadPreview } from "./links.ts";
import { inColumn, snapSize } from "./grid.ts";
import { formatCombo } from "./shortcuts.ts";
import { mapResizer, minCardSize, ownWidth } from "./sizing.ts";

export function batchColors(board: Board, el: HTMLElement) {
  const ids = new Set(board.selected);
  const nodes = board.nodes.filter(n => ids.has(n.id) && n.folio?.kind !== "mindmap");
  if (!nodes.length) return;
  const sample = nodes[0];
  const same = nodes.every(n => n.color === sample.color && n.folio?.palette === sample.folio?.palette);
  if (!board.popover) return;
  board.popover.restore = batchCardColors(el, same ? sample : { color: "mixed" }, (color, palette) => {
    board.commitNodes(draft => {
      for (const n of draft.nodes)
        if (ids.has(n.id) && n.folio?.kind !== "mindmap") Object.assign(n, cardColorPatch(n, color, palette));
    });
  }, (color, palette) => {
    for (const node of nodes) board.items.get(node.id)?.ctrl?.previewFill(color, palette);
  });
}

/**
 * Right-click menus hold what the toolbars do not: view, clipboard, layers, links between cards,
 * conversions. Grouped, each item with its shortcut; an item with › opens its panel in place.
 */
export function rightMenu(board: Board, origin: PointerLike, { blank = false }: {blank?:boolean}) {
  const at = board.point(origin);
  const edge = !blank && board.edgesPicked()[0];
  const ids = blank ? [] : [...board.selected].filter((id) => board.items.has(id));
  const label = edge ? t("board.connectionMenu") : ids.length > 1 ? t("board.selectionMenu") : ids.length ? t("board.cardMenu") : t("board.canvasMenu");
  const spot = { clientX: origin.clientX, clientY: origin.clientY };
  const groups: MenuItem[][] = edge ? board.edgeMenu(edge, spot)
    : ids.length > 1 ? board.selectionMenu(ids, spot)
      : ids.length ? board.cardMenu(ids[0], at)
        : board.canvasMenu(at, spot);
  board.showPopover(origin, label, (el) => {
    el.classList.add("fc-context-menu");
    groups.filter((group) => group.length).forEach((group, index) => {
      if (index) el.createDiv({ cls: "fc-menu-separator" });
      for (const item of group) {
        if (item.grid) {
          item.grid(el);
          continue;
        }
        if (!item.label || !item.run) continue;
        const button = board.menuChoice(el, item.label, item.run, item.icon || null);
        button.classList.add("fc-context-choice");
        if (!item.icon) button.classList.add("has-icon", "no-icon");
        if (item.danger) button.classList.add("is-danger");
        if (item.checked !== undefined) button.setAttribute("aria-checked", String(item.checked));
        if (item.disabled) button.disabled = true;
        const key = item.key && (item.key.includes("+") || item.key.length > 1 ? formatCombo(item.key) : item.key);
        if (key) button.createSpan({ cls: "fc-menu-key", text: key });
        else if (item.more) button.createSpan({ cls: "fc-menu-more", text: "›" });
      }
    });
  });
}

export function canvasMenu(board: Board, at: Point, spot: PointerLike) {
  return [
    [{ label: t("board.pasteHere"), icon: "clipboard-paste", key: "Mod+V", run: () => board.pasteAt(at) }],
    [{ grid: (el: HTMLElement) => {
      el.createDiv({ cls: "fc-popover-caption", text: t("board.create") });
      const grid = el.createDiv({ cls: "fc-menu-create" });
      for (const [kind, label, icon] of creationTools()) {
        const button = grid.createEl("button", { attr: { type: "button" }, cls: "fc-menu-create-tool" });
        button.setAttribute("aria-label", PICK_TOOLS.includes(kind) ? label : t("board.createCard", { label }));
        toolIcon(button, icon);
        button.onclick = () => {
          board.closePopover(true);
          void board.createFromTool(kind, undefined, at);
        };
      }
    } }],
    [
      { label: t("board.selectAll"), icon: "fc-select-all", key: "Mod+A", run: () => board.select(board.nodes.map((n) => n.id)) },
      { label: t("board.fitCanvas"), icon: "fc-fit", key: board.menuKey("fit"), run: () => board.fit() },
      { label: t("board.zoomTo100"), icon: "fc-zoom-reset", key: board.menuKey("zoom-reset"), run: () => board.zoomBy(1 / board.camera.z) },
    ],
    [
      { label: t("board.backgroundAndGrid"), icon: "fc-background", more: true, run: board.menuPanel(spot, t("board.background"), (el) => board.gridMenu(el)) },
      { label: t("board.searchCanvas"), icon: "search", key: board.menuKey("search"), run: () => board.openSearch() },
    ],
  ];
}

export function cardMenu(board: Board, id: string, at: Point) {
  const node = board.nodes.find((n) => n.id === id);
  if (!node) return [];
  const kind = node.type === "text" ? node.folio?.kind || "note" : node.type;
  const column = [...columnContents(board.nodes)].find(([, members]) => members.some((m) => m.id === id))?.[0];
  const file = node.type === "file" && node.file ? board.view.app?.vault?.getAbstractFileByPath?.(node.file) : null;
  const card = node.type !== "group";
  // A card can cover the group without belonging to it. The context click can still reach it.
  const groupUnderCard = card && board.nodes
    .filter(n => n.type === "group" && n.folio?.kind !== "column" && contains(n, at.x, at.y))
    .sort((a, b) => a.width * a.height - b.width * b.height)[0];
  const stroke = board.items.get(id)?.ctrl?.pickedStroke?.() ?? null;
  const enclosingGroup = board.groupChain(id).at(-1) ?? (groupUnderCard ? groupUnderCard.id : undefined);
  return [
    [
      { label: t("board.zoomToCard"), icon: "fc-fit-selection", key: board.menuKey("fit-selection"), run: () => board.fitSelection() },
      { label: t("board.fitToContent"), icon: "fc-fit-content", key: board.menuKey("fit-content"), run: () => board.fitSelectedToContent() },
    ],
    [
      { label: t("board.copy"), icon: "copy", key: "Mod+C", run: () => board.menuCopy(false) },
      { label: t("board.cut"), icon: "scissors", key: "Mod+X", run: () => board.menuCopy(true) },
      { label: t("board.paste"), icon: "clipboard-paste", key: "Mod+V", run: () => board.pasteAt(at) },
      { label: t("board.duplicate"), icon: "fc-duplicate", key: board.menuKey("duplicate"), run: () => board.duplicate() },
      ...(board.plainTextOf([node]) ? [{ label: t("board.copyAsPlainText"), icon: "fc-copy-text", run: () => board.copyPlainText([node]) }] : []),
    ],
    card ? [
      { label: t("board.bringToFront"), icon: "fc-bring-front", run: () => board.reorderCards([id], true) },
      { label: t("board.sendToBack"), icon: "fc-send-back", run: () => board.reorderCards([id], false) },
    ] : [],
    [
      ...(card ? [{ label: t("board.createConnectedCard"), icon: "fc-connect", run: () => board.addConnected(id) }] : []),
      ...(enclosingGroup ? [{ label: t("board.selectEnclosingGroup"), icon: "layers", run: () => board.select([enclosingGroup]) }] : []),
      ...(column ? [{ label: t("board.removeFromContainer"), icon: "fc-column-out", run: () => board.moveOutOfColumn(id, column) }] : []),
    ],
    [
      ...(isVaultFile(file) ? [
        { label: t("board.openInNewTab"), icon: "file-plus", run: () => board.view.app.workspace.getLeaf("tab").openFile(file) },
        { label: t("board.revealInFileExplorer"), icon: "folder-open", run: () => board.revealFile(file) },
      ] : []),
      ...(node.type === "link" && node.url ? [{ label: t("board.openInBrowser"), icon: "external-link", run: () => board.dom.defaultView.open(node.url) },
        { label: node.folio?.preview ? t("board.refreshPreview") : t("board.getPreview"), icon: "refresh-cw", run: () => void loadPreview(board, id, true) }] : []),
    ],
    [
      ...(["note", "text", "sticky", "callout"].includes(kind) && node.type === "text" ? [
        { label: t("board.convertToTable"), icon: "fc-table", run: () => board.convertCard(id, "table") },
        { label: t("board.convertToMindMap"), icon: "fc-mindmap", run: () => board.convertCard(id, "mindmap") },
      ] : []),
      ...(board.canSplitDrawing(id) ? [{
        label: stroke === null ? t("board.splitDrawing") : t("board.splitStroke"), icon: "fc-split-strokes", run: () => board.splitDrawing(id, stroke),
      }] : []),
      ...(kind === "table" ? [{ label: t("board.convertToNote"), icon: "fc-note", run: () => board.convertCard(id, "note") }] : []),
    ],
    [{ label: node.type === "group" ? t("board.deleteGroup") : t("board.deleteCard"), icon: "trash-2", key: "Delete", danger: true, run: () => board.remove() }],
  ];
}

export function selectionMenu(board: Board, ids: string[], spot: PointerLike) {
  const nodes = board.nodes.filter((n) => ids.includes(n.id));
  const count = board.selectionRoots().length;
  return [
    [
      { label: t("board.zoomToSelection"), icon: "fc-fit-selection", key: board.menuKey("fit-selection"), run: () => board.fitSelection() },
      { label: t("board.fitToContent"), icon: "fc-fit-content", key: board.menuKey("fit-content"), run: () => board.fitSelectedToContent() },
    ],
    [
      ...(board.mergeableDrawings().length ? [{ label: t("board.mergeDrawings"), icon: "fc-merge-strokes", run: () => board.mergeDrawings() }] : []),
      { label: t("board.groupSelection"), icon: "fc-group", key: board.menuKey("group"), run: () => board.group() },
      { label: t("board.alignAndArrange"), icon: "layout-grid", more: true, disabled: count < 2, run: board.menuPanel(spot, t("board.arrange"), (el) => board.arrangePanel(el)) },
      { label: t("board.matchDimensions"), icon: "scaling", more: true, run: board.menuPanel(spot, t("board.matchDimensions"), (el) => board.geometryMenu(el, ids)) },
    ],
    [
      { label: t("board.copy"), icon: "copy", key: "Mod+C", run: () => board.menuCopy(false) },
      { label: t("board.cut"), icon: "scissors", key: "Mod+X", run: () => board.menuCopy(true) },
      { label: t("board.duplicate"), icon: "fc-duplicate", key: board.menuKey("duplicate"), run: () => board.duplicate() },
      ...(board.plainTextOf(nodes) ? [{ label: t("board.copyAsPlainText"), icon: "fc-copy-text", run: () => board.copyPlainText(nodes) }] : []),
    ],
    [
      { label: t("board.bringToFront"), icon: "fc-bring-front", run: () => board.reorderCards(ids, true) },
      { label: t("board.sendToBack"), icon: "fc-send-back", run: () => board.reorderCards(ids, false) },
    ],
    [{ label: t("board.deleteSelection"), icon: "trash-2", key: "Delete", danger: true, run: () => board.remove() }],
  ];
}

export function edgeMenu(board: Board, edge: CanvasEdge, spot: PointerLike) {
  const several = board.edgesPicked().length > 1;
  const route = edge.folio?.route || "curve";
  const routes: [EdgeRoute, string, string][] = [["straight", t("board.straightLine"), "fc-route-straight"], ["curve", t("board.curve"), "fc-route-curve"], ["elbow", t("board.elbow"), "fc-route-elbow"]];
  return [
    [{ label: t("board.reverse"), icon: "fc-reverse", run: () => board.reverseEdge() }],
    routes.map(([value, label, icon]) => ({
      label: t("board.changeRoute", { route: label }), icon, checked: route === value,
      run: () => board.applyEdge((item) => {
        item.folio.route = value;
        delete item.folio.manualBend;
        delete item.folio.bend;
      }),
    })),
    several ? [] : [{ label: edge.label ? t("board.editLabel") : t("board.addLabel"), icon: "pencil", more: true, run: board.menuPanel(spot, t("board.editLabel"), (el) => board.edgeLabelMenu(el, edge)) }],
    [{ label: several ? t("board.deleteConnections") : t("board.deleteConnection"), icon: "trash-2", key: "Delete", danger: true, run: () => board.remove() }],
  ];
}

export function plainTextOf(nodes: CanvasNode[]) {
  return nodes.map((node) => {
    if (node.type === "file") return "[[" + node.file + "]]";
    if (node.type === "link") return node.url || "";
    if (node.type !== "text") return node.label || "";
    const mm = node.folio?.kind === "mindmap" && readMindmap(node.folio);
    if (mm) {
      const lines: string[] = [];
      const walk = (topic: MindmapTopic, depth: number) => {
        lines.push("  ".repeat(depth) + (depth ? "- " : "") + topic.text);
        for (const child of topic.children) walk(child, depth + 1);
      };
      walk(mm.root, 0);
      return lines.join("\n");
    }
    return node.text || "";
  }).filter((text) => text.trim()).join("\n\n");
}

/** A new text to the right of a card, joined to it by a line, in one step. */
export function addConnected(board: Board, id: string) {
  const node = board.nodes.find((n) => n.id === id);
  if (!node) return;
  const kind = TEXT_CREATE_KINDS.includes(board.prefs.doubleClick) ? board.prefs.doubleClick : "note";
  const fields = board.cardFields(kind);
  Object.assign(fields, snapSize(board, fields, fields));
  const card = {
    id: uid(), ...fields,
    x: board.snap(Math.round(node.x + node.width + 80)),
    y: board.snap(Math.round(node.y + node.height / 2 - fields.height / 2)),
  };
  const edge = board.connectionEdge(uid(), { id, side: "right", t: 0.5 }, { id: card.id, side: "left", t: 0.5 });
  if (isEdgeRoute(board.prefs.edgeRoute)) edge.folio.route = board.prefs.edgeRoute;
  board.commit((d) => {
    (d.nodes ??= []).push(card);
    (d.edges ??= []).push(edge);
  });
  board.select([card.id]);
  board.dom.defaultView.setTimeout(() => board.items.get(card.id)?.ctrl?.edit?.(), 0);
}

/** A text card as a table or a mind map, or a table back to text: the same place, one step. */
export function convertCard(board: Board, id: string, to: string) {
  const node = board.nodes.find((n) => n.id === id);
  if (!node || node.type !== "text") return;
  const text = node.text || "";
  let fields: Partial<CanvasNode>;
  if (to === "table") {
    const lines = text.split(/\r?\n/).filter((line) => line.trim());
    const pipe = lines.length >= 2 && /^\s*\|?\s*:?-{3,}/.test(lines[1]);
    fields = pipe ? { text, folio: { kind: "table" } } : tableFromGrid(lines.map((line) => line.includes("\t")
      ? line.split("\t") : [line.replace(/^\s*(?:[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)/, "")]));
  } else if (to === "mindmap") fields = mindmapFromOutline(text);
  else fields = { text, folio: { kind: "note" } };
  if (to === "table") {
    Object.assign(fields, measureTable(board.world, { ...node, ...fields, width: node.width }));
  }
  if (to === "mindmap" && !inColumn(board, id)) Object.assign(fields, snapSize(board, fields as CanvasNode, fields as CanvasNode, node));
  board.commitNodes((d) => {
    const target = d.nodes.find((n) => n.id === id);
    if (!target) return;
    const { folio: _vc, ...rest } = fields;
    Object.assign(target, rest);
    const folio = { ...(target.folio || {}) };
    if (to !== "table") delete folio.cellBg;
    if (to !== "mindmap") for (const key of ["mm", "ox", "oy", "mapFrame"]) delete folio[key];
    target.folio = { ...folio, ...fields.folio };
  });
  board.select([id]);
}

export function reverseEdge(board: Board) {
  const swap = <T>(object: Record<string,T>, a: string, b: string) => {
    if (!object) return;
    const hasA = a in object, hasB = b in object;
    const va = object[a], vb = object[b];
    delete object[a];
    delete object[b];
    if (hasB) object[a] = vb;
    if (hasA) object[b] = va;
  };
  board.applyEdge((edge) => {
    swap(edge, "fromNode", "toNode");
    swap(edge, "fromSide", "toSide");
    for (const [a, b] of [["from", "to"], ["fromT", "toT"], ["fromTopic", "toTopic"], ["fromFloat", "toFloat"]])
      swap(edge.folio, a, b);
    if (typeof edge.folio.labelT === "number") edge.folio.labelT = Math.round((1 - edge.folio.labelT) * 1000) / 1000;
  });
}

export async function pasteAt(board: Board, at: Point) {
  const win = board.dom.defaultView;
  const clipboard = win.navigator.clipboard;
  try {
    const data = new win.DataTransfer();
    try {
      for (const entry of await clipboard.read()) {
        for (const type of ["text/plain", "text/html"]) {
          if (entry.types.includes(type) && !data.types.includes(type))
            data.setData(type, await (await entry.getType(type)).text());
        }
        const image = entry.types.find((type) => type.startsWith("image/"));
        if (image) {
          const blob = await entry.getType(image);
          data.items.add(new win.File([blob], "image." + (image.split("/")[1] || "png"), { type: image }));
        }
      }
    } catch {
      data.setData("text/plain", await clipboard.readText());
    }
    if (!board.life.signal.aborted)
      board.clip("paste", new win.ClipboardEvent("paste", { clipboardData: data, cancelable: true }), at);
  } catch {
    if (!board.life.signal.aborted) new Notice(t("board.pasteFailed"));
  }
}

export function menu(board: Board, origin: Origin) {
  const context = !origin.getBoundingClientRect;
  const commands = board.contextCommands();
  board.showPopover(origin, context ? t("board.selectionTools") : t("board.moreCanvasTools"), (el) => {
    const act = (label: string, run: (event: MouseEvent)=>boolean|void|Promise<void>, icon?: string|null) => board.menuChoice(el, label, run, icon);
    if (context && commands.sections.length) {
      for (const [group, section] of commands.sections.entries()) for (const [index, command] of section.entries()) {
        if (command.disabled) continue;
        const choice = act(command.label, () => {
          const anchor = board.toolAnchor(command.action ?? group + "-" + index);
          if (!anchor && command.openAt) return command.openAt(origin);
          return command.run(anchor || choice);
        });
      }
      return;
    }
    // The creation tools kept off the rail, in the order set in the settings.
    for (const [kind, label, icon] of board.orderedTools().filter(([kind]) => board.toolHidden(kind)))
      act(label, (event) => {
        void board.createFromTool(kind, event.detail && origin.getBoundingClientRect ? { label, anchor: origin } : undefined);
      }, icon);
  });
}

/** Asks for a web address and adds it as a link card. */
export function askLink(board: Board, at?: Point) {
  new (class extends Modal {
    onOpen() {
      this.modalEl.addClass("fc-link-modal");
      this.titleEl.setText(t("board.webLink"));
      const form = this.contentEl.createEl("form", { cls: "fc-link-form" });
      const field = form.createDiv({ cls: "fc-link-field" });
      setIcon(field.createSpan({ cls: "fc-link-field-icon" }), "globe");
      const input = field.createEl("input", { type: "text", cls: "fc-link-input", placeholder: "https://example.com" });
      input.setAttribute("aria-label", t("board.url"));
      input.spellcheck = false;
      const hint = form.createDiv({ cls: "fc-link-hint", text: t("board.urlHint") });
      const actions = form.createDiv({ cls: "fc-link-actions" });
      actions.createEl("button", { text: t("board.cancel"), attr: { type: "button" } }).onclick = () => this.close();
      actions.createEl("button", { text: t("board.add"), attr: { type: "submit" }, cls: "mod-cta" });
      input.oninput = () => {
        input.removeAttribute("aria-invalid");
        field.removeClass("is-invalid");
        hint.removeClass("is-error");
        hint.setText(t("board.urlHint"));
      };
      form.onsubmit = (event) => {
        event.preventDefault();
        const text = input.value.trim();
        try {
          const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : "https://" + text);
          if (!["https:", "http:"].includes(url.protocol) || !url.hostname.includes(".")) throw Error();
          addLink(board, url.href, at);
          this.close();
        } catch {
          input.setAttribute("aria-invalid", "true");
          field.addClass("is-invalid");
          hint.addClass("is-error");
          hint.setText(t("board.urlError"));
          input.focus();
        }
      };
      input.focus();
    }
  })(board.view.app).open();
  }

export function contextCommands(board: Board): { mode: string, sections: (ToolCommand & {openAt?:(anchor:Origin)=>void})[][] } {
  const createCopy = { label: t("board.duplicate"), icon: "copy", run: () => board.duplicate() };
  const erase = (label: string) => ({
    label, icon: "trash-2", run: () => board.remove(), compact: true, danger: true,
  });
  const connect = { label: t("board.connection"), icon: "fc-connect", run: () => board.connectSelection() };
  const [edge, ...more] = board.edgesPicked();
  if (edge) {
    return {
      mode: "edge",
      sections: [[
        board.popupTool(t("board.connectionPath"), "spline", (el) => board.routeMenu(el)),
        board.popupTool(t("board.lineStyle"), "sliders-horizontal", (el) => board.styleMenu(el, edge)),
        ...(more.length ? [] : [board.popupTool(t("board.editLabel"), "pencil", (el) => board.edgeLabelMenu(el, edge))]),
      ], [erase(more.length ? t("board.deleteConnections") : t("board.deleteConnection"))]],
    };
  }
  if (board.selected.size > 1) {
    const count = board.selectionRoots().length;
    const merge = board.mergeableDrawings().length ? [{ label: t("board.mergeDrawings"), icon: "fc-merge-strokes", run: () => board.mergeDrawings() }] : [];
    return {
      mode: "multiple",
      sections: [[
        ...merge,
        board.popupTool(t("board.align"), "align-horizontal-justify-start", (el) => board.arrangeMenu(el, false), count < 2),
        board.popupTool(t("board.distribute"), "align-horizontal-distribute-center", (el) => board.arrangeMenu(el, true), count < 3),
        board.popupTool(t("board.arrange"), "layout-grid", el => board.arrangePanel(el), count < 2),
        { label: t("board.group"), icon: "fc-group", run: () => board.group() },
      ], [
        board.popupTool(t("board.changeColors"), "palette", el => board.batchColors(el)),
        ...(board.selected.size === 2 ? [connect] : []),
      ], [
        board.popupTool(t("board.matchDimensions"), "scaling", (el) => board.geometryMenu(el, [...board.selected])),
        createCopy,
        erase(t("board.deleteSelection")),
      ]],
    };
  }
  const item = board.items.get([...board.selected][0]);
  if (!item) return { mode: "", sections: [] };
  const tools: ToolCommand[] = (item.ctrl?.getTools?.() ?? []).map((command) => ({
    ...command,
    run: (anchor) => {
      board.closePopover();
      void command.run(anchor);
    },
  }));
  // Every card's toolbar has the same three parts: its own tools; the shared look (text, colour,
  // border) and connecting; then layers and size, a copy and delete.
  return {
    mode: "single",
    sections: [
      tools.filter((command) => command.part !== "style"),
      [...tools.filter((command) => command.part === "style"), connect],
      [
        board.popupTool(t("board.layersAndDimensions"), "layers", (el) => board.geometryMenu(el, [item.node.id])),
        createCopy,
        erase(t("board.deleteCard")),
      ],
    ].filter((section) => section.length),
  };
}

export function arrangeMenu(board: Board, el: HTMLElement, distribute: boolean) {
  const choices: [string,"x"|"y",number?][] = distribute ? [
    [t("board.distributeHorizontally"), "x"], [t("board.distributeVertically"), "y"],
  ] : [
    [t("board.alignLeft"), "x", 0], [t("board.centerHorizontally"), "x", 0.5], [t("board.alignRight"), "x", 1],
    [t("board.alignTop"), "y", 0], [t("board.centerVertically"), "y", 0.5], [t("board.alignBottom"), "y", 1],
  ];
  const rows = distribute ? [choices] : [choices.slice(0, 3), choices.slice(3)];
  rows.forEach((row, index) => optionStrip(el, {
    title: distribute ? t("board.distribute") : index ? t("board.vertical") : t("board.horizontal"),
    options: row.map(([label, axis, fraction]) => ({
      value: label, label, art: distribute ? art.distribute(axis) : art.align(axis, fraction ?? 0),
    })),
    onChange: (label) => {
      const [, axis, fraction] = (row.find(([name]) => name === label) as [string,"x"|"y",number?]);
      board.closePopover(true);
      board.arrange(distribute, axis, fraction);
      return false;
    },
  }));
}

export function routeMenu(board: Board, el: HTMLElement) {
  const reset = (edge: EditableEdge) => {
    delete edge.folio.manualBend;
    delete edge.folio.bend;
  };
  const [edge] = board.edgesPicked();
  optionStrip(el, {
    title: t("board.path"), field: "route", value: edge?.folio?.route || "", tiles: true,
    options: [["straight", t("board.straightLine")], ["curve", t("board.curve")], ["elbow", t("board.elbow")]]
      .map(([value, label]) => ({ value, label, art: art.route(value), text: label })),
    onChange: (route) => board.applyEdge((item) => {
      if (!isEdgeRoute(route)) return;
      item.folio.route = route;
      reset(item);
    }),
  });
  optionStrip(el, {
    options: [{ value: "reset", label: t("board.resetBends"), art: art.resetBend(), text: t("board.resetBends") }],
    onChange: () => { board.applyEdge(reset); return false; },
  });
}

export function styleMenu(board: Board, el: HTMLElement, edge: CanvasEdge) {
  const part = (label: string) => {
    const section = el.createDiv({ cls: "fc-popover-part" });
    section.createDiv({ cls: "fc-popover-caption", text: label });
    return section;
  };
  const colors = part(t("board.color")).createDiv({ cls: "fc-edge-swatches" });
  const swatches: [HTMLButtonElement,string][] = [];
  const colorKey = (color: string, palette?: string) => (color || "") + "|" + (palette === "light" && /^[1-6]$/.test(color) ? "light" : "");
  const markColor = (key: string) => {
    for (const [button, value] of swatches) button.setAttribute("aria-pressed", String(value === key));
  };
  const addColors = (palette: string, names: string[], values: string[]) => {
    for (const [i, name] of names.entries()) {
      const color = i === 6 ? "#595959" : String(i + 1);
      const key = colorKey(color, palette);
      const button = colors.createEl("button", { cls: "fc-menu-choice", attr: { type: "button" } });
      button.setAttribute("aria-label", name);
      button.style.setProperty("--fc-line-swatch", values[i]);
      button.onclick = () => {
        board.applyEdge((item) => {
          item.color = color;
          if (palette === "light") item.folio.palette = "light";
          else delete item.folio.palette;
        });
        markColor(key);
      };
      swatches.push([button, key]);
    }
  };
  addColors("light", [t("board.white"), t("board.gray"), t("board.mistBlue"), t("board.sageGreen"), t("board.grayViolet"), t("board.warmSand"), t("board.graphiteGray")], inks);
  addColors("classic", [t("board.red"), t("board.orange"), t("board.yellow"), t("board.green"), t("board.teal"), t("board.purple")], classic);
  markColor(colorKey(edge.color ?? "", edge.folio?.palette));
  const line = part(t("board.line"));
  optionStrip(line, {
    title: t("board.weight"), field: "edgeWidth", value: edge.folio?.width ?? 2,
    options: [1, 2, 3, 4, 6].map((width) => ({ value: width, label: width + " px", art: art.weight(width) })),
    onChange: (width) => board.applyEdge((item) => { item.folio.width = width; }),
  });
  optionStrip(line, {
    title: t("board.pattern"), field: "edgeDash", value: edge.folio?.dash ? "dashed" : "solid",
    options: [["solid", t("board.solid")], ["dashed", t("board.dashed")]].map(([value, label]) => ({ value, label, art: art.dash(value === "dashed") })),
    onChange: (value) => board.applyEdge((item) => {
      if (value === "dashed") item.folio.dash = true;
      else delete item.folio.dash;
    }),
  });
  const arrows = `${(edge.fromEnd ?? "none") === "arrow" ? 1 : 0}${(edge.toEnd ?? "arrow") === "arrow" ? 1 : 0}`;
  optionStrip(line, {
    title: t("board.arrows"), field: "edgeArrows", value: arrows,
    options: [["00", t("board.noArrows")], ["01", t("board.arrowAtEnd")], ["10", t("board.arrowAtStart")], ["11", t("board.arrowsAtBothEnds")]]
      .map(([value, label]) => ({ value, label, art: art.arrows(value[0] === "1", value[1] === "1") })),
    onChange: (value) => board.applyEdge((item) => {
      item.fromEnd = value[0] === "1" ? "arrow" : "none";
      item.toEnd = value[1] === "1" ? "arrow" : "none";
    }),
  });
}

export function edgeLabelMenu(board: Board, el: HTMLElement, selected: CanvasEdge) {
  const form = el.createEl("form", { cls: "fc-tool-form" });
  const label = form.createEl("label", { text: t("board.connectionLabel") });
  const input = label.createEl("input", { type: "text" });
  input.value = selected.label || "";
  form.createEl("button", { attr: { type: "submit" }, text: t("board.apply") });
  form.onsubmit = (e) => {
    e.preventDefault();
    board.closePopover(true);
    if (input.value === (selected.label || "")) return;
    board.commit((d) => {
      const edge = allEdges(d).find((item) => item.id === selected.id);
      if (edge && input.value) edge.label = input.value;
      else if (edge) delete edge.label;
    });
  };
}

export function geometryMenu(board: Board, el: HTMLElement, ids: string[]) {
  const selected = new Set(ids);
  const nodes = board.nodes.filter((node) => selected.has(node.id));
  if (!nodes.length) return;
  const [node] = nodes;
  const single = nodes.length === 1;
  const form = el.createEl("form", { cls: "fc-tool-form fc-dimension-form" });
  const inputFor = (caption: string, name: string, key: keyof Rect, min: number) => {
    const label = form.createEl("label", { text: caption });
    const field = label.createEl("input", { type: "number", attr: { "aria-label": name } });
    if (nodes.every((item) => item[key] === node[key])) field.value = String(node[key]);
    else {
      field.placeholder = "—";
      field.setAttribute("aria-description", t("board.keepIndividualSizes"));
    }
    field.min = String(min);
    field.step = "any";
    field.required = single;
    return field;
  };
  const colContents = nodes.some((item) => item.type === "group" && item.folio?.kind === "column") ? columnContents(board.nodes) : null;
  const minFor = (item: CanvasNode) => {
    const own = minCardSize(item);
    const members = colContents?.get(item.id);
    if (!members?.length) return own;
    const memberW = members.reduce((max, m) => Math.max(max, minCardSize(m).width + 24), 0);
    const memberH = columnHeader(item) + 12 + members.reduce((sum, m) => sum + Math.max(m.height, minCardSize(m).height) + 12, 0);
    return { width: Math.max(own.width, memberW), height: Math.max(own.height, memberH) };
  };
  const minWidth = Math.max(...nodes.map((item) => Math.min(minFor(item).width, item.width)));
  const minHeight = Math.max(...nodes.map((item) => Math.min(minFor(item).height, item.height)));
  const width = inputFor(t("board.widthShort"), t("board.width"), "width", minWidth);
  const height = inputFor(t("board.heightShort"), t("board.height"), "height", minHeight);
  toolIcon(form.createEl("button", { attr: { type: "submit", "aria-label": t("board.apply") } }), "check");
  const fit = board.menuChoice(el, t("board.fitToContent"), () => board.fitSelectedToContent(ids), "fc-fit-content");
  fit.classList.add("fc-fit-content-choice");
  const combo = board.shortcuts.get("fit-content");
  if (combo) fit.createSpan({ cls: "fc-menu-key", text: formatCombo(combo) });
  form.onsubmit = (e) => {
    e.preventDefault();
    if (!form.reportValidity()) return;
    const fields: Partial<CanvasNode> = {};
    if (width.value !== "") fields.width = width.valueAsNumber;
    if (height.value !== "") fields.height = height.valueAsNumber;
    board.closePopover(true);
    if (!Object.keys(fields).length) return;
    // A mind map is never smaller than its topics.
    const mapSize = (map: CanvasNode) => map.folio?.kind === "mindmap" ? mapResizer(board, map)?.({
      ...(fields.width !== undefined && { right: map.x + fields.width }),
      ...(fields.height !== undefined && { bottom: map.y + fields.height }),
    }) : null;
    const sized = single && mapSize(node);
    if (sized) board.patch(node.id, sized, { redraw: true });
    else if (single) board.patch(node.id, node.folio?.autoWidth ? { ...fields, folio: ownWidth(node, fields.width) } : fields);
    else board.commitNodes((d) => {
      const resized = new Set<string>();
      for (const item of d.nodes) {
        if (!selected.has(item.id) || Object.entries(fields).every(([k, value]) => item[k] === value)) continue;
        if (item.folio?.autoWidth) item.folio = ownWidth(item, fields.width);
        Object.assign(item, mapSize(item) ?? fields);
        resized.add(item.id);
      }
      board.fitGroups(board.nodes, d.nodes, board.layoutColumns(board.nodes, d.nodes, resized));
    });
  };
  // Top-level node order controls stacking for cards. Columns use order for ownership.
  if (single && node.type !== "group") {
    board.menuChoice(el, t("board.bringToFront"), () => board.reorderCard(node.id, true), "fc-bring-front");
    board.menuChoice(el, t("board.sendToBack"), () => board.reorderCard(node.id, false), "fc-send-back");
  }
}
