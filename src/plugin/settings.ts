import { PluginSettingTab } from "obsidian";
import { backgroundStrip, creationTools, MORE_TOOLS, toolIcon } from "../board/common.ts";
import { comboOf, formatCombo, resolveShortcuts, shortcutCommands } from "../board/shortcuts.ts";
import type FolioCanvas from "../main.ts";
import type { Preferences } from "../types/preferences.ts";
import { art } from "../ui/art.ts";
import { optionStrip } from "../ui/controls.ts";
import { FolderPicker } from "./folder-picker.ts";

type Shortcut = typeof shortcutCommands[number];
type LeadRow = {
  name: string;
  searchable: boolean;
  render: (setting: import("obsidian").Setting) => void;
};

class FolioSettingTab extends PluginSettingTab {
  declare plugin: FolioCanvas;
  constructor(app: import("obsidian").App, plugin: FolioCanvas) {
    super(app, plugin);
    this.plugin = plugin;
    this.containerEl.addClass("fc-settings");
  }
  /**
   * Obsidian 1.13+ draws the tab from these definitions and indexes every row for the settings search.
   * Each row still draws its own tiles, chips or key recorders, reading the preferences when it is drawn.
   */
  getSettingDefinitions(): import("obsidian").SettingDefinitionItem[] {
    const prefs = () => this.plugin.settings;
    const set = <K extends keyof Preferences>(key: K) => (value: Preferences[K]) => this.plugin.setPreference(key, value);
    const lead = (text: string) => ({
      name: "",
      searchable: false,
      render: (setting: import("obsidian").Setting) => {
        setting.settingEl.empty();
        setting.settingEl.addClass("fc-settings-lead-row");
        setting.settingEl.createEl("p", { cls: "fc-settings-lead", text });
      },
    });
    /** A row of picture tiles; `options()` runs when the row is drawn so it shows the current choice. */
    const tiles = <V extends string|number|boolean>(name: string, desc: string, options: (prefs:Preferences)=>import("../ui/controls.ts").StripConfig<V>) => ({
      name,
      ...(desc ? { desc } : {}),
      render: (setting: import("obsidian").Setting) => {
        optionStrip(setting.controlEl, { tiles: true, ...options(prefs()) });
      },
    });
    const cardKinds = [["note", "文本"], ["text", "无框文字"], ["sticky", "便签"], ["callout", "提示框"], ["checklist", "待办"]];

    return [
      lead("这些设置对所有用 Folio Canvas 打开的画布生效，改动会立即应用到已打开的画布。"),
      {
        type: "group",
        heading: "新建",
        items: [
          tiles("双击空白处", "在画布空白处双击时新建的卡片。", (p) => ({
            field: "doubleClick", value: p.doubleClick,
            options: [...cardKinds, ["none", "不新建"]].map(([value, label]) => ({ value, label, text: label, art: art.card(value) })),
            onChange: set("doubleClick"),
          })),
          tiles("粘贴文字", "把纯文字粘贴到画布上时生成的卡片。", (p) => ({
            field: "pasteText", value: p.pasteText,
            options: cardKinds.map(([value, label]) => ({ value, label, text: label, art: art.card(value) })),
            onChange: set("pasteText"),
          })),
          tiles("清空的文本卡", "编辑时删光文字并退出后，保留这张空卡片还是自动删除（删除后可撤销）。", (p) => ({
            field: "dropEmptyText", value: !!p.dropEmptyText,
            options: ([[false, "保留"], [true, "自动删除"]] as [boolean, string][]).map(([value, label]) => ({ value, label, text: label, art: art.emptyText(value) })),
            onChange: set("dropEmptyText"),
          })),
          tiles("默认字号", "新建文字类卡片的字号，之后仍可逐张修改。", (p) => ({
            field: "fontSize", value: p.fontSize ?? 16,
            options: [14, 16, 18, 20, 24].map((value) => ({
              value, label: value + " 像素", text: String(value), art: art.glyph("Aa", { fontSize: Math.round(value * 0.8) + "px" }),
            })),
            onChange: set("fontSize"),
          })),
        ],
      },
      {
        type: "group",
        heading: "连线与排列",
        items: [
          tiles("新连线路径", "新建连线默认使用的路径，可在连线工具栏逐条修改。", (p) => ({
            field: "edgeRoute", value: p.edgeRoute ?? "",
            options: [["", "曲线"], ["straight", "直线"], ["elbow", "折线"]]
              .map(([value, label]) => ({ value, label, text: label, art: art.route(value || "curve") })),
            onChange: set("edgeRoute"),
          })),
          tiles("边框连线点",
            "开启后，选中卡片再把指针移到它的边框外侧，会出现连线点，按住拖到另一张卡片即可连线；贴着边框拖动仍是调整大小。关闭时用右侧的连线工具或 L 键连线。",
            (p) => ({
              field: "connectHover", value: !!p.connectHover,
              options: ([[false, "关闭"], [true, "选中后显示"]] as [boolean, string][]).map(([value, label]) => ({ value, label, text: label, art: art.connectHover(value) })),
              onChange: set("connectHover"),
            })),
          tiles("排列间距", "成行、成列、网格、排序和推齐时卡片之间的距离。", (p) => ({
            field: "arrangeGap", value: p.arrangeGap ?? 20,
            options: [8, 12, 20, 32].map((value) => ({ value, label: value + " 像素", text: String(value), art: art.pitch(value) })),
            onChange: set("arrangeGap"),
          })),
        ],
      },
      {
        type: "group",
        heading: "画布操作",
        items: [
          tiles("拖动空白处", "选择框选时，按住空格或中键拖动来平移；选择平移时，按住 Shift 拖动来框选。", (p) => ({
            field: "blankDrag", value: p.blankDrag,
            options: [["select", "框选"], ["pan", "平移"]].map(([value, label]) => ({ value, label, text: label, art: art.blankDrag(value) })),
            onChange: set("blankDrag"),
          })),
        ],
      },
      {
        type: "group",
        heading: "背景与网格",
        items: [
          {
            name: "背景色",
            desc: "画布的底色。预设色随明暗主题自动调整，自定义颜色在两种主题下保持不变。",
            render: (setting: import("obsidian").Setting) => {
              backgroundStrip(setting.controlEl, prefs().background || "", set("background"));
            },
          },
          tiles("网格", "", (p) => ({
            field: "grid", value: p.grid,
            options: [["dots", "点阵"], ["lines", "方格"], ["none", "无"]].map(([value, label]) => ({ value, label, text: label, art: art.grid(value) })),
            onChange: set("grid"),
          })),
          tiles("吸附到网格", "拖动、改尺寸和放置卡片时对齐到格点。", (p) => ({
            field: "snap", value: !!p.snap,
            options: ([[false, "关闭"], [true, "开启"]] as [boolean, string][]).map(([value, label]) => ({ value, label, text: label, art: art.snap(value) })),
            onChange: set("snap"),
          })),
          tiles("格距", "", (p) => ({
            field: "gridSize", value: p.gridSize,
            options: [16, 20, 24, 32].map((value) => ({ value, label: value + " 像素", text: String(value), art: art.pitch(value) })),
            onChange: set("gridSize"),
          })),
        ],
      },
      {
        type: "group",
        heading: "工具栏",
        items: [
          tiles("位置", "", (p) => ({
            field: "toolbarSide", value: p.toolbarSide || "right",
            options: [["right", "右侧"], ["left", "左侧"], ["top", "顶部"], ["bottom", "底部"]]
              .map(([value, label]) => ({ value, label, text: label, art: art.toolbarSide(value) })),
            onChange: set("toolbarSide"),
          })),
          tiles("按钮大小", "", (p) => ({
            field: "toolbarSize", value: p.toolbarSize || "normal",
            options: [["compact", "小"], ["normal", "中"], ["large", "大"]]
              .map(([value, label]) => ({ value, label, text: label, art: art.toolbarSize(value) })),
            onChange: set("toolbarSize"),
          })),
          {
            name: "新建工具",
            desc: "点亮的放在工具栏上，未点亮的收进工具栏的「更多」里；拖动或按 Option/Alt 加左右方向键调整顺序，工具栏和「更多」都按这个顺序排列。",
            render: (setting: import("obsidian").Setting) => this.renderTools(setting.controlEl),
          },
        ],
      },
      {
        type: "group",
        heading: "默认打开方式",
        items: [
          {
            name: "用 Folio 打开的文件夹",
            desc: "这些文件夹（含子文件夹）里的画布打开时自动使用 Folio Canvas；可从「分屏与更多选项」切回原生画布。",
            render: (setting: import("obsidian").Setting) => this.renderFolders(setting.controlEl),
          },
        ],
      },
      ...this.shortcutGroups(lead),
    ];
  }
  renderTools(controlEl: HTMLElement) {
    const prefs = this.plugin.settings;
    const row = controlEl.createDiv({ cls: "fc-settings-tools" });
    row.setAttribute("role", "group");
    row.setAttribute("aria-label", "新建工具");
    const ordered = () => {
      const order = Array.isArray(prefs.toolOrder) ? prefs.toolOrder : [];
      const rank = (kind: string) => { const i = order.indexOf(kind); return i < 0 ? order.length + creationTools.findIndex(([k]) => k === kind) : i; };
      return [...creationTools].sort(([a], [b]) => rank(a) - rank(b));
    };
    const saveOrder = () => this.plugin.setPreference("toolOrder", [...row.children].map((chip) => (chip as HTMLElement).dataset.kind).filter(kind => kind !== undefined));
    let dragged: HTMLElement | null = null;
    for (const [kind, label, icon] of ordered()) {
      const chip = row.createEl("button", { cls: "fc-settings-tool", attr: { type: "button", "aria-label": label, "data-kind": kind, draggable: "true" } });
      toolIcon(chip, icon);
      chip.createSpan({ text: label });
      const hiddenNow = () => (Array.isArray(prefs.hiddenTools) ? prefs.hiddenTools : MORE_TOOLS);
      const paint = () => chip.setAttribute("aria-pressed", String(!hiddenNow().includes(kind)));
      paint();
      chip.addEventListener("click", () => {
        const hidden = new Set(hiddenNow());
        if (hidden.has(kind)) hidden.delete(kind);
        else hidden.add(kind);
        this.plugin.setPreference("hiddenTools", creationTools.map(([k]) => k).filter((k) => hidden.has(k)));
        paint();
      });
      chip.addEventListener("keydown", (e) => {
        if (!e.altKey || !["ArrowLeft", "ArrowRight"].includes(e.key)) return;
        e.preventDefault();
        const sibling = e.key === "ArrowLeft" ? chip.previousElementSibling : chip.nextElementSibling;
        if (!sibling) return;
        if (e.key === "ArrowLeft") row.insertBefore(chip, sibling);
        else row.insertBefore(sibling, chip);
        chip.focus();
        saveOrder();
      });
      chip.addEventListener("dragstart", (e) => {
        dragged = chip;
        chip.classList.add("is-dragging");
        e.dataTransfer?.setData("text/plain", kind);
      });
      chip.addEventListener("dragend", () => {
        chip.classList.remove("is-dragging");
        dragged = null;
      });
      chip.addEventListener("dragover", (e) => {
        if (!dragged || dragged === chip) return;
        e.preventDefault();
        const r = chip.getBoundingClientRect();
        row.insertBefore(dragged, e.clientX < r.left + r.width / 2 ? chip : chip.nextElementSibling);
      });
      chip.addEventListener("drop", (e) => {
        e.preventDefault();
        saveOrder();
      });
    }
  }
  renderFolders(controlEl: HTMLElement) {
    const prefs = this.plugin.settings;
    const list = controlEl.createDiv({ cls: "fc-settings-folders" });
    const paintFolders = () => {
      list.empty();
      for (const path of prefs.folders || []) {
        const chip = list.createDiv({ cls: "fc-settings-folder" });
        chip.createSpan({ text: path === "/" ? "整个库" : path });
        const remove = chip.createEl("button", { cls: "fc-settings-folder-remove", attr: { type: "button", "aria-label": "移除 " + path } });
        toolIcon(remove, "x");
        remove.addEventListener("click", () => {
          this.plugin.setPreference("folders", (prefs.folders || []).filter((p) => p !== path));
          paintFolders();
        });
      }
      const add = list.createEl("button", { cls: "fc-settings-folder-add", attr: { type: "button" } });
      toolIcon(add, "folder-plus");
      add.createSpan({ text: "添加文件夹" });
      add.addEventListener("click", () => new FolderPicker(this.app, (folder) => {
        const path = folder.isRoot() ? "/" : folder.path;
        if (!(prefs.folders || []).includes(path)) this.plugin.setPreference("folders", [...(prefs.folders || []), path]);
        paintFolders();
      }).open());
    };
    paintFolders();
  }
  /** One group per shortcut family, each command a row with a key recorder and a reset button. */
  shortcutGroups(lead: (text:string)=>LeadRow): import("obsidian").SettingDefinitionGroup[] {
    const prefs = () => this.plugin.settings;
    const recorders: Map<string, (combo: string|undefined, stop?: boolean | null) => void> = new Map();
    const store = (id: string, combo: string) => {
      const own = { ...(prefs().shortcuts || {}) };
      const command = shortcutCommands.find((c) => c.id === id);
      if (!command) return;
      // A combination belongs to one command: take it away from any other.
      if (combo) for (const [other, value] of resolveShortcuts(own)) if (other !== id && value === combo) {
        const def = shortcutCommands.find((c) => c.id === other)?.key;
        own[other] = "";
        if (def === "") delete own[other];
      }
      if (combo === command.key) delete own[id];
      else own[id] = combo;
      this.plugin.setPreference("shortcuts", own);
      const now = resolveShortcuts(own);
      for (const [cid, paint] of recorders) paint(now.get(cid), cid === id ? false : null);
    };
    const row = (command: Shortcut) => ({
      name: command.label,
      id: command.id,
      aliases: ["快捷键"],
      render: (setting: import("obsidian").Setting) => {
        setting.settingEl.addClass("fc-settings-shortcut");
        const key = setting.controlEl.createEl("button", { cls: "fc-shortcut-key", attr: { type: "button" } });
        const reset = setting.controlEl.createEl("button", { cls: "fc-shortcut-reset", attr: { type: "button", "aria-label": "恢复默认" } });
        toolIcon(reset, "rotate-ccw");
        let recording = false;
        const current = () => resolveShortcuts(prefs().shortcuts).get(command.id);
        const paint = (combo: string|undefined, stop: boolean|null = null) => {
          if (stop === false) recording = false;
          key.toggleClass("is-recording", recording);
          key.toggleClass("is-empty", !combo && !recording);
          key.setText(recording ? "按下快捷键…" : combo ? formatCombo(combo) : "未设置");
          key.setAttribute("aria-label", command.label + "：" + (combo ? formatCombo(combo) : "未设置"));
          reset.hidden = combo === command.key;
        };
        recorders.set(command.id, paint);
        paint(current());
        key.addEventListener("click", () => {
          recording = !recording;
          paint(current());
        });
        key.addEventListener("blur", () => {
          if (!recording) return;
          recording = false;
          paint(current());
        });
        key.addEventListener("keydown", (e) => {
          if (!recording) return;
          e.preventDefault();
          e.stopPropagation();
          if (e.key === "Escape") {
            recording = false;
            return paint(current());
          }
          if (e.key === "Backspace" || e.key === "Delete") return store(command.id, "");
          const combo = comboOf(e);
          if (combo) store(command.id, combo);
        });
        reset.addEventListener("click", () => store(command.id, command.key));
      },
    });
    const families: { name: string, commands: Shortcut[] }[] = [];
    for (const command of shortcutCommands) {
      let family = families.find((f) => f.name === command.group);
      if (!family) families.push((family = { name: command.group, commands: [] }));
      family.commands.push(command);
    }
    return families.map((family, i) => ({
      type: "group",
      id: "shortcuts-" + i,
      heading: "快捷键：" + family.name,
      items: [
        ...(i ? [] : [lead("点按组合键后按下新的按键；Backspace 清除，Esc 取消。与其他命令重复时，另一条会被清除。撤销、重做、全选、方向键、Delete、Enter、Esc 和空格固定不变。")]),
        ...family.commands.map(row),
      ],
    }));
  }
}

export { FolioSettingTab };
