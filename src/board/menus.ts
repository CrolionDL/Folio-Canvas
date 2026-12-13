import { Modal, Notice, setIcon } from "obsidian";
import { cardColorPatch, cardColors } from "../cards/appearance.ts";
import { mindmapFromOutline, readMindmap } from "../cards/mindmap/model.ts";
import { tableFromGrid } from "../cards/table/model.ts";
import { measureTable } from "../cards/table/surface.ts";
import { columnContents, layoutColumns } from "../layout/columns.ts";
import { fitGroups } from "../layout/groups.ts";
import { isVaultFile } from "../media/attachments.ts";
import type { CanvasEdge, CanvasNode, EdgeRoute, MindmapTopic, Point, Rect } from "../types/canvas.ts";
import type { PointerLike, ToolCommand } from "../types/card.ts";
import { art } from "../ui/art.ts";
import { optionStrip } from "../ui/controls.ts";
import type { Board } from "./board.ts";
import {
  type EditableEdge, type MenuItem, type Origin, TEXT_CREATE_KINDS, allEdges, classic, creationTools,
  inks, isEdgeRoute, toolIcon, uid,
} from "./common.ts";
import { formatCombo } from "./shortcuts.ts";

export function batchColors(board: Board, el: HTMLElement) {
  const ids = new Set(board.selected);
  const nodes = board.nodes.filter(n => ids.has(n.id) && n.folio?.kind !== "mindmap");
  if (!nodes.length) return;
  const sample = nodes[0];
  const same = nodes.every(n => n.color === sample.color && n.folio?.palette === sample.folio?.palette);
  if (!board.popover) return;
  board.popover.restore = cardColors(el, same ? sample : { color: "mixed" }, (color, palette) => {
    board.commitNodes(draft => {
      for (const n of draft.nodes)
        if (ids.has(n.id) && n.folio?.kind !== "mindmap") Object.assign(n, cardColorPatch(n, color, palette));
    });
  }, color => {
    for (const node of nodes) board.items.get(node.id)?.ctrl?.previewFill(color);
  });
}

/**
 * Right-click menus hold what the toolbars do not: view, clipboard, layers, links between cards,
 * conversions. Grouped, each item with its shortcut; an item with › opens its panel in place.
 */
export function rightMenu(board: Board, origin: MouseEvent, { blank = false }: {blank?:boolean}) {
  const at = board.point(origin);
  const edge = !blank && board.activeEdge && allEdges(board.data).find((item) => item.id === board.activeEdge);
  const ids = blank ? [] : [...board.selected].filter((id) => board.items.has(id));
  const label = edge ? "连线菜单" : ids.length > 1 ? "多选菜单" : ids.length ? "卡片菜单" : "画布菜单";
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
    [{ label: "粘贴到此处", icon: "clipboard-paste", key: "Mod+V", run: () => board.pasteAt(at) }],
    [{ grid: (el: HTMLElement) => {
      el.createDiv({ cls: "fc-popover-caption", text: "新建" });
      const grid = el.createDiv({ cls: "fc-menu-create" });
      for (const [kind, label, icon] of creationTools) {
        const button = grid.createEl("button", { type: "button", cls: "fc-menu-create-tool" });
        button.setAttribute("aria-label", "新建" + label);
        toolIcon(button, icon);
        button.onclick = () => {
          board.closePopover(true);
          board.add(kind, at);
        };
      }
    } }],
    [
      { label: "全选", icon: "fc-select-all", key: "Mod+A", run: () => board.select(board.nodes.map((n) => n.id)) },
      { label: "适应画布", icon: "fc-fit", key: board.menuKey("fit"), run: () => board.fit() },
      { label: "缩放至 100%", icon: "fc-zoom-reset", key: board.menuKey("zoom-reset"), run: () => board.zoomBy(1 / board.camera.z) },
    ],
    [
      { label: "背景与网格", icon: "fc-background", more: true, run: board.menuPanel(spot, "背景", (el) => board.gridMenu(el)) },
      { label: "搜索画布", icon: "search", key: board.menuKey("search"), run: () => board.openSearch() },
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
  return [
    [
      { label: "缩放至此卡片", icon: "fc-fit-selection", key: board.menuKey("fit-selection"), run: () => board.fitSelection() },
      ...(card ? [{ label: "适应内容大小", icon: "fc-fit-content", key: board.menuKey("fit-content"), run: () => board.fitSelectedToContent() }] : []),
    ],
    [
      { label: "复制", icon: "copy", key: "Mod+C", run: () => board.menuCopy(false) },
      { label: "剪切", icon: "scissors", key: "Mod+X", run: () => board.menuCopy(true) },
      { label: "粘贴", icon: "clipboard-paste", key: "Mod+V", run: () => board.pasteAt(at) },
      { label: "建副本", icon: "fc-duplicate", key: board.menuKey("duplicate"), run: () => board.duplicate() },
      ...(board.plainTextOf([node]) ? [{ label: "复制为纯文本", icon: "fc-copy-text", run: () => board.copyPlainText([node]) }] : []),
    ],
    card ? [
      { label: "置于顶层", icon: "fc-bring-front", run: () => board.reorderCards([id], true) },
      { label: "置于底层", icon: "fc-send-back", run: () => board.reorderCards([id], false) },
    ] : [],
    [
      ...(card ? [{ label: "新建相连卡片", icon: "fc-connect", run: () => board.addConnected(id) }] : []),
      ...(column ? [{ label: "移出容器", icon: "fc-column-out", run: () => board.moveOutOfColumn(id, column) }] : []),
    ],
    [
      ...(isVaultFile(file) ? [
        { label: "在新标签页打开", icon: "file-plus", run: () => board.view.app.workspace.getLeaf("tab").openFile(file) },
        { label: "在文件列表中显示", icon: "folder-open", run: () => board.revealFile(file) },
      ] : []),
      ...(node.type === "link" && node.url ? [{ label: "在浏览器中打开", icon: "external-link", run: () => board.dom.defaultView.open(node.url) }] : []),
    ],
    [
      ...(["note", "text", "sticky", "callout"].includes(kind) && node.type === "text" ? [
        { label: "转换为表格", icon: "fc-table", run: () => board.convertCard(id, "table") },
        { label: "转换为脑图", icon: "fc-mindmap", run: () => board.convertCard(id, "mindmap") },
      ] : []),
      ...(kind === "table" ? [{ label: "转换为文本", icon: "fc-note", run: () => board.convertCard(id, "note") }] : []),
    ],
    [{ label: node.type === "group" ? "删除群组" : "删除卡片", icon: "trash-2", key: "Delete", danger: true, run: () => board.remove() }],
  ];
}

export function selectionMenu(board: Board, ids: string[], spot: PointerLike) {
  const nodes = board.nodes.filter((n) => ids.includes(n.id));
  const count = board.selectionRoots().length;
  return [
    [
      { label: "缩放至选区", icon: "fc-fit-selection", key: board.menuKey("fit-selection"), run: () => board.fitSelection() },
      { label: "适应内容大小", icon: "fc-fit-content", key: board.menuKey("fit-content"), run: () => board.fitSelectedToContent() },
    ],
    [
      { label: "成组", icon: "fc-group", key: board.menuKey("group"), run: () => board.group() },
      { label: "对齐与排列", icon: "layout-grid", more: true, disabled: count < 2, run: board.menuPanel(spot, "排列", (el) => board.arrangePanel(el)) },
      { label: "统一尺寸", icon: "scaling", more: true, run: board.menuPanel(spot, "统一尺寸", (el) => board.geometryMenu(el, ids)) },
    ],
    [
      { label: "复制", icon: "copy", key: "Mod+C", run: () => board.menuCopy(false) },
      { label: "剪切", icon: "scissors", key: "Mod+X", run: () => board.menuCopy(true) },
      { label: "建副本", icon: "fc-duplicate", key: board.menuKey("duplicate"), run: () => board.duplicate() },
      ...(board.plainTextOf(nodes) ? [{ label: "复制为纯文本", icon: "fc-copy-text", run: () => board.copyPlainText(nodes) }] : []),
    ],
    [
      { label: "置于顶层", icon: "fc-bring-front", run: () => board.reorderCards(ids, true) },
      { label: "置于底层", icon: "fc-send-back", run: () => board.reorderCards(ids, false) },
    ],
    [{ label: "删除选中对象", icon: "trash-2", key: "Delete", danger: true, run: () => board.remove() }],
  ];
}

export function edgeMenu(board: Board, edge: CanvasEdge, spot: PointerLike) {
  const route = edge.folio?.route || "curve";
  const routes: [EdgeRoute, string, string][] = [["straight", "直线", "fc-route-straight"], ["curve", "曲线", "fc-route-curve"], ["elbow", "折线", "fc-route-elbow"]];
  return [
    [{ label: "反向", icon: "fc-reverse", run: () => board.reverseEdge() }],
    routes.map(([value, label, icon]) => ({
      label: "改为" + label, icon, checked: route === value,
      run: () => board.applyEdge((item) => {
        item.folio.route = value;
        delete item.folio.manualBend;
        delete item.folio.bend;
      }),
    })),
    [{ label: edge.label ? "编辑标签" : "添加标签", icon: "pencil", more: true, run: board.menuPanel(spot, "编辑标签", (el) => board.edgeLabelMenu(el, edge)) }],
    [{ label: "删除连线", icon: "trash-2", key: "Delete", danger: true, run: () => board.remove() }],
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
  board.commitNodes((d) => {
    const target = d.nodes.find((n) => n.id === id);
    if (!target) return;
    const { folio: _vc, ...rest } = fields;
    Object.assign(target, rest);
    const folio = { ...(target.folio || {}) };
    if (to !== "table") delete folio.cellBg;
    if (to !== "mindmap") for (const key of ["mm", "ox", "oy"]) delete folio[key];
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
    if (!board.life.signal.aborted) new Notice("无法读取剪贴板，请使用系统粘贴快捷键。");
  }
}

export function menu(board: Board, origin: Origin) {
  const context = !origin.getBoundingClientRect;
  const commands = board.contextCommands();
  board.showPopover(origin, context ? "选区工具" : "更多画布工具", (el) => {
    const act = (label: string, run: ()=>boolean|void|Promise<void>, icon?: string|null) => board.menuChoice(el, label, run, icon);
    if (context && commands.sections.length) {
      for (const command of commands.sections.flat()) {
        if (command.disabled) continue;
        const choice = act(command.label, () => {
          const anchor = board.toolAnchor(command.label);
          if (!anchor && command.openAt) return command.openAt(origin);
          return command.run(anchor || choice);
        });
      }
      return;
    }
    // The creation tools kept off the rail, in the order set in the settings.
    for (const [kind, label, icon] of board.orderedTools().filter(([kind]) => board.toolHidden(kind)))
      act(label, () => { void board.createFromTool(kind); }, icon);
  });
}

/** Asks for a web address and adds it as a link card. */
export function askLink(board: Board) {
  const addLink = (url: string) => board.add({ type: "link", url });
  new (class extends Modal {
    onOpen() {
      this.modalEl.addClass("fc-link-modal");
      this.titleEl.setText("网页链接");
      const form = this.contentEl.createEl("form", { cls: "fc-link-form" });
      const field = form.createDiv({ cls: "fc-link-field" });
      setIcon(field.createSpan({ cls: "fc-link-field-icon" }), "globe");
      const input = field.createEl("input", { type: "text", cls: "fc-link-input", placeholder: "https://example.com" });
      input.setAttribute("aria-label", "网址");
      input.spellcheck = false;
      const hint = form.createDiv({ cls: "fc-link-hint", text: "粘贴或输入网址，省略 https:// 时会自动补上。" });
      const actions = form.createDiv({ cls: "fc-link-actions" });
      actions.createEl("button", { text: "取消", type: "button" }).onclick = () => this.close();
      actions.createEl("button", { text: "添加", type: "submit", cls: "mod-cta" });
      input.oninput = () => {
        input.removeAttribute("aria-invalid");
        field.removeClass("is-invalid");
        hint.removeClass("is-error");
        hint.setText("粘贴或输入网址，省略 https:// 时会自动补上。");
      };
      form.onsubmit = (event) => {
        event.preventDefault();
        const text = input.value.trim();
        try {
          const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : "https://" + text);
          if (!["https:", "http:"].includes(url.protocol) || !url.hostname.includes(".")) throw Error();
          addLink(url.href);
          this.close();
        } catch {
          input.setAttribute("aria-invalid", "true");
          field.addClass("is-invalid");
          hint.addClass("is-error");
          hint.setText("请输入完整的网址，例如 example.com 或 https://example.com");
          input.focus();
        }
      };
      input.focus();
    }
  })(board.view.app).open();
  }

export function contextCommands(board: Board): { mode: string, sections: (ToolCommand & {openAt?:(anchor:Origin)=>void})[][] } {
  const createCopy = { label: "建副本", icon: "copy", run: () => board.duplicate() };
  const erase = (label: string) => ({
    label, icon: "trash-2", run: () => board.remove(), compact: true, danger: true,
  });
  const connect = { label: "连线", icon: "fc-connect", run: () => board.connectSelection() };
  const edge = board.activeEdge && allEdges(board.data).find((item) => item.id === board.activeEdge);
  if (edge) {
    return {
      mode: "edge",
      sections: [[
        board.popupTool("连线路径", "spline", (el) => board.routeMenu(el)),
        board.popupTool("线条样式", "sliders-horizontal", (el) => board.styleMenu(el, edge)),
        board.popupTool("编辑标签", "pencil", (el) => board.edgeLabelMenu(el, edge)),
      ], [erase("删除连线")]],
    };
  }
  if (board.selected.size > 1) {
    const count = board.selectionRoots().length;
    return {
      mode: "multiple",
      sections: [[
        board.popupTool("对齐", "align-horizontal-justify-start", (el) => board.arrangeMenu(el, false), count < 2),
        board.popupTool("分布", "align-horizontal-distribute-center", (el) => board.arrangeMenu(el, true), count < 3),
        board.popupTool("排列", "layout-grid", el => board.arrangePanel(el), count < 2),
        { label: "群组", icon: "fc-group", run: () => board.group() },
      ], [
        board.popupTool("批量改色", "palette", el => board.batchColors(el)),
        ...(board.selected.size === 2 ? [connect] : []),
      ], [
        board.popupTool("统一尺寸", "scaling", (el) => board.geometryMenu(el, [...board.selected])),
        createCopy,
        erase("删除选中对象"),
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
        board.popupTool("图层与尺寸", "layers", (el) => board.geometryMenu(el, [item.node.id])),
        createCopy,
        erase("删除卡片"),
      ],
    ].filter((section) => section.length),
  };
}

export function arrangeMenu(board: Board, el: HTMLElement, distribute: boolean) {
  const choices: [string,"x"|"y",number?][] = distribute ? [
    ["水平分布", "x"], ["垂直分布", "y"],
  ] : [
    ["左对齐", "x", 0], ["水平居中", "x", 0.5], ["右对齐", "x", 1],
    ["顶端对齐", "y", 0], ["垂直居中", "y", 0.5], ["底端对齐", "y", 1],
  ];
  const rows = distribute ? [choices] : [choices.slice(0, 3), choices.slice(3)];
  rows.forEach((row, index) => optionStrip(el, {
    title: distribute ? "分布" : index ? "纵向" : "横向",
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
  const edge = allEdges(board.data).find((item) => item.id === board.activeEdge);
  optionStrip(el, {
    title: "路径", field: "route", value: edge?.folio?.route || "", tiles: true,
    options: [["straight", "直线"], ["curve", "曲线"], ["elbow", "折线"]]
      .map(([value, label]) => ({ value, label, art: art.route(value), text: label })),
    onChange: (route) => board.applyEdge((item) => {
      if (!isEdgeRoute(route)) return;
      item.folio.route = route;
      reset(item);
    }),
  });
  optionStrip(el, {
    options: [{ value: "reset", label: "复位弯折", art: art.resetBend(), text: "复位弯折" }],
    onChange: () => { board.applyEdge(reset); return false; },
  });
}

export function styleMenu(board: Board, el: HTMLElement, edge: CanvasEdge) {
  const part = (label: string) => {
    const section = el.createDiv({ cls: "fc-popover-part" });
    section.createDiv({ cls: "fc-popover-caption", text: label });
    return section;
  };
  const colors = part("颜色").createDiv({ cls: "fc-edge-swatches" });
  const swatches: [HTMLButtonElement,string][] = [];
  const colorKey = (color: string, palette?: string) => (color || "") + "|" + (palette === "light" && /^[1-6]$/.test(color) ? "light" : "");
  const markColor = (key: string) => {
    for (const [button, value] of swatches) button.setAttribute("aria-pressed", String(value === key));
  };
  const addColors = (palette: string, names: string[], values: string[]) => {
    for (const [i, name] of names.entries()) {
      const color = i === 6 ? "#595959" : String(i + 1);
      const key = colorKey(color, palette);
      const button = colors.createEl("button", { cls: "fc-menu-choice", type: "button" });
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
  addColors("light", ["白", "灰", "雾蓝", "鼠尾草绿", "灰紫", "暖沙", "石墨灰"], inks);
  addColors("classic", ["红", "橙", "黄", "绿", "青", "紫"], classic);
  markColor(colorKey(edge.color ?? "", edge.folio?.palette));
  const line = part("线条");
  optionStrip(line, {
    title: "粗细", field: "edgeWidth", value: edge.folio?.width ?? 2,
    options: [1, 2, 3, 4, 6].map((width) => ({ value: width, label: width + " px", art: art.weight(width) })),
    onChange: (width) => board.applyEdge((item) => { item.folio.width = width; }),
  });
  optionStrip(line, {
    title: "线型", field: "edgeDash", value: edge.folio?.dash ? "dashed" : "solid",
    options: [["solid", "实线"], ["dashed", "虚线"]].map(([value, label]) => ({ value, label, art: art.dash(value === "dashed") })),
    onChange: (value) => board.applyEdge((item) => {
      if (value === "dashed") item.folio.dash = true;
      else delete item.folio.dash;
    }),
  });
  const arrows = `${(edge.fromEnd ?? "none") === "arrow" ? 1 : 0}${(edge.toEnd ?? "arrow") === "arrow" ? 1 : 0}`;
  optionStrip(line, {
    title: "箭头", field: "edgeArrows", value: arrows,
    options: [["00", "无箭头"], ["01", "终点箭头"], ["10", "起点箭头"], ["11", "双向箭头"]]
      .map(([value, label]) => ({ value, label, art: art.arrows(value[0] === "1", value[1] === "1") })),
    onChange: (value) => board.applyEdge((item) => {
      item.fromEnd = value[0] === "1" ? "arrow" : "none";
      item.toEnd = value[1] === "1" ? "arrow" : "none";
    }),
  });
}

export function edgeLabelMenu(board: Board, el: HTMLElement, selected: CanvasEdge) {
  const form = el.createEl("form", { cls: "fc-tool-form" });
  const label = form.createEl("label", { text: "连线标签" });
  const input = label.createEl("input", { type: "text" });
  input.value = selected.label || "";
  form.createEl("button", { type: "submit", text: "应用" });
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
  const inputFor = (caption: string, key: keyof Rect, min: number) => {
    const label = form.createEl("label", { text: caption });
    const field = label.createEl("input", { type: "number" });
    if (nodes.every((item) => item[key] === node[key])) field.value = String(node[key]);
    else field.placeholder = "保持各自尺寸";
    field.min = String(min);
    field.step = "any";
    field.required = single;
    return field;
  };
  const width = inputFor("宽度", "width", 45);
  const height = inputFor("高度", "height", 30);
  form.createEl("button", { type: "submit", text: "应用" });
  const fit = board.menuChoice(el, "适应内容大小", () => board.fitSelectedToContent(ids), "fc-fit-content");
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
    if (single) board.patch(node.id, fields);
    else board.commitNodes((d) => {
      const resized = new Set<string>();
      for (const item of d.nodes) {
        if (!selected.has(item.id) || Object.entries(fields).every(([k, value]) => item[k] === value)) continue;
        Object.assign(item, fields);
        resized.add(item.id);
      }
      fitGroups(board.nodes, d.nodes, layoutColumns(board.nodes, d.nodes, resized));
    });
  };
  // Top-level node order controls stacking for cards. Columns use order for ownership.
  if (single && node.type !== "group") {
    optionStrip(el, {
      title: "图层", tiles: true,
      options: [["front", "置顶"], ["back", "置底"]].map(([value, label]) => ({ value, label, art: art.layer(value === "front"), text: label })),
      onChange: (value) => {
        board.closePopover(true);
        board.reorderCard(node.id, value === "front");
        return false;
      },
    });
  }
}
