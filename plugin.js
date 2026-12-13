const {
  Plugin,
  FileView,
  FuzzySuggestModal,
  MarkdownRenderer,
  Menu,
  Notice,
  PluginSettingTab,
  Scope,
  Setting,
  TFile,
  TFolder,
  normalizePath,
} = require("obsidian");
const { CanvasDocument, FileSession } = require("./document");
const { relink } = require("./references");
const { Board, backgroundStrip, boardShortcuts, DEFAULT_PREFERENCES, MORE_TOOLS, creationTools, toolIcon } = require("./board");
const { comboOf, formatCombo, resolveShortcuts, shortcutCommands } = require("./shortcuts");
const { optionStrip, art, drawIcon } = require("./options");
const { submitCardEditor } = require("./cards");
const TYPE = "folio-canvas-view";

class CanvasView extends FileView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.scope = new Scope(this.app.scope);
    this.bindShortcuts();
    this.mountActions();
    this.scope.register(["Mod"], "Enter", (event) => {
      const input = event.target;
      if (event.isComposing || event.keyCode === 229 || event.defaultPrevented ||
        input !== this.contentEl.ownerDocument.activeElement || !this.contentEl.contains(input))
        return;
      if (submitCardEditor(input)) return false;
    });
    this.scope.register([], "F2", (event) => {
      const topic = event.target;
      if (event.isComposing || event.keyCode === 229 || event.defaultPrevented ||
        topic !== this.contentEl.ownerDocument.activeElement || !this.contentEl.contains(topic))
        return;
      if (this.board?.editFocusedTopic(topic)) return false;
    });
  }
  /** Registers the board's key combinations with this view's Scope, again after the settings change. */
  bindShortcuts() {
    for (const handler of this.shortcutHandlers || []) this.scope.unregister(handler);
    const seen = new Set();
    this.shortcutHandlers = [];
    for (const [modifiers, key] of boardShortcuts(this.plugin.settings)) {
      const id = modifiers.join("+") + "+" + key;
      if (seen.has(id)) continue;
      seen.add(id);
      this.shortcutHandlers.push(this.scope.register(modifiers, key, (e) => {
        const stage = this.board?.stage;
        if (stage?.contains(e.target) && this.board.keys(e)) return false;
      }));
    }
  }
  /** Board preferences shared by every Folio view. */
  get preferences() {
    return this.plugin?.settings;
  }
  savePreferences() {
    if (!this.plugin) return;
    this.plugin.savePreferences(this);
  }
  getViewType() {
    return TYPE;
  }
  getIcon() {
    return "layout-dashboard";
  }
  canAcceptExtension(ext) {
    return ext === "canvas";
  }
  getState() {
    const state = super.getState();
    if (this.board?.fitted) {
      const vp = this.board.viewport();
      state.folioViewport = {
        centerX: vp.x + vp.width / 2,
        centerY: vp.y + vp.height / 2,
        zoom: this.board.camera.z,
      };
    }
    return state;
  }
  async setState(state, result) {
    await super.setState(state, result);
    const vp = state.folioViewport;
    if (
      this.board &&
      vp &&
      [vp.centerX, vp.centerY, vp.zoom].every(Number.isFinite) &&
      vp.zoom >= 0.04 &&
      vp.zoom <= 8
    ) {
      this.board.restoreViewport(vp);
    }
  }
  markdown(text, element, path = this.file?.path || "") {
    return MarkdownRenderer.render(this.app, text, element, path, this);
  }
  async onLoadFile(file) {
    await this.closeBoard();
    const vault = this.app.vault,
      source = await vault.read(file);
    this.session = new FileSession(
      vault,
      file,
      source,
      async (local, original) => {
        const stem = original.path.slice(0, -7);
        const copy = await vault.create(
          stem +
            " (本地冲突副本 " +
            Date.now() +
            "-" +
            crypto.randomUUID().slice(0, 4) +
            ").canvas",
          local,
        );
        new Notice("原文件已有外部修改。本地编辑已另存为 " + copy.path, 12000);
        return copy;
      },
    );
    this.show();
  }
  show() {
    this.board?.destroy();
    this.board = null;
    this.contentEl.empty();
    this.contentEl.addClass("fc-view");
    if (this.session.doc.issue) {
      const box = this.contentEl.createDiv({ cls: "fc-readonly" });
      box.createEl("h3", { text: "画布以只读方式打开" });
      box.createEl("p", { text: this.session.doc.issue });
      box.createEl("pre", { text: this.session.doc.source });
      return;
    }
    this.board = new Board(this.contentEl, this.session, this);
  }
  scheduleSave() {
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(
      () =>
        this.flush().catch(
          (e) => new Notice("画布保存失败：" + e.message, 10000),
        ),
      220,
    );
  }
  async flush() {
    window.clearTimeout(this.timer);
    const session = this.session;
    if (!session) return;
    await session.save();
    if (this.session === session && this.file !== session.file) {
      this.file = session.file;
      this.app.workspace.requestSaveLayout();
    }
  }
  async external(file) {
    const s = this.session;
    if (!s || s.file !== file || s.doc.source !== s.base) return;
    const source = await this.app.vault.read(file);
    if (s !== this.session || s.doc.source !== s.base || s.base === source)
      return;
    if (this.board?.hasEditor()) {
      // Pending input has not reached the model yet. The save-time comparison
      // will preserve both edits if the user commits this draft.
      return;
    }
    this.board?.endGesture?.();
    s.base = source;
    s.doc = new CanvasDocument(source);
    this.show();
  }
  /** The header's own actions: 分屏与更多选项 (the host's pane menu, ⋯ hidden), and 原生画布. */
  mountActions() {
    if (!this.addAction) return;
    // One button for the pane: Obsidian's own 更多选项 menu (its 分屏 items, close, rename, window…)
    // opens from the split icon, and the separate ⋯ is hidden.
    const split = this.addAction("columns-2", "分屏与更多选项", (event) => this.paneMenu(event, split));
    split.classList.add("fc-split-action");
    split.replaceChildren();
    drawIcon(split, "fc-split");
    const native = this.addAction("layout-dashboard", "用原生画布打开", () => this.openNative());
    native.classList.add("fc-native-action");
    native.replaceChildren();
    drawIcon(native, "fc-native");
    this.moreOptionsButtonEl?.classList.add("fc-hidden-more");
  }
  paneMenu(event, button) {
    if (typeof this.onMoreOptions !== "function") return this.splitMenu(event, button);
    this.board?.finishEditors();
    this.onMoreOptions({ preventDefault() {}, target: button, currentTarget: button });
  }
  /** Without the host's pane menu: beside, below, or in a window of its own. */
  splitMenu(event, button) {
    if (!Menu) return this.openSplit("vertical");
    const menu = new Menu();
    for (const [title, icon, how] of [
      ["向右分屏", "separator-vertical", "vertical"],
      ["向下分屏", "separator-horizontal", "horizontal"],
      ["在新窗口中打开", "app-window", "window"],
    ]) menu.addItem((item) => item.setTitle(title).setIcon(icon).onClick(() => this.openSplit(how)));
    const box = button?.getBoundingClientRect?.();
    if (box) menu.showAtPosition({ x: box.left, y: box.bottom + 4 });
    else menu.showAtMouseEvent(event);
  }
  async openSplit(how = "vertical") {
    if (!this.file) return;
    this.board?.finishEditors();
    await this.flush();
    const leaf = how === "window" ? this.app.workspace.getLeaf("window") : this.app.workspace.getLeaf("split", how);
    await leaf.setViewState({ type: TYPE, state: { file: this.file.path }, active: true });
  }
  async openNative() {
    this.board?.finishEditors();
    await this.flush();
    // Asked for by name: the folder default must not turn it straight back into Folio.
    if (this.file) this.plugin.nativeLeaves.set(this.leaf, this.file.path);
    if (this.file)
      await this.leaf.setViewState({
        type: "canvas",
        state: { file: this.file.path },
        active: true,
      });
  }
  async closeBoard() {
    this.board?.finishEditors();
    await this.flush();
    this.board?.destroy();
    this.board = null;
    this.session = null;
  }
  async onUnloadFile() {
    await this.closeBoard();
  }
  async onClose() {
    await this.closeBoard();
  }
}
/** The plugin's settings: every choice is a row of drawn samples, like the board's own panels. */
/** Picks a vault folder by name. */
class FolderPicker extends FuzzySuggestModal {
  constructor(app, choose) {
    super(app);
    this.choose = choose;
    this.setPlaceholder("选择文件夹");
  }
  getItems() {
    return this.app.vault.getAllLoadedFiles().filter((f) => f instanceof TFolder);
  }
  getItemText(folder) {
    return folder.isRoot() ? "/（整个库）" : folder.path;
  }
  onChooseItem(folder) {
    this.choose(folder);
  }
}

class FolioSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }
  display() {
    const { containerEl } = this;
    const prefs = this.plugin.settings;
    const set = (key) => (value) => this.plugin.setPreference(key, value);
    containerEl.empty();
    containerEl.addClass("fc-settings");
    containerEl.createEl("p", {
      cls: "fc-settings-lead",
      text: "这些设置对所有用 Folio Canvas 打开的画布生效，改动会立即应用到已打开的画布。",
    });
    const strip = (setting, options) => optionStrip(setting.controlEl, { tiles: true, ...options });
    const cardKinds = [["note", "文本"], ["text", "无框文字"], ["sticky", "便签"], ["callout", "提示框"], ["checklist", "待办"]];

    new Setting(containerEl).setName("新建").setHeading();
    strip(new Setting(containerEl).setName("双击空白处").setDesc("在画布空白处双击时新建的卡片。"), {
      field: "doubleClick", value: prefs.doubleClick,
      options: [...cardKinds, ["none", "不新建"]].map(([value, label]) => ({ value, label, text: label, art: art.card(value) })),
      onChange: set("doubleClick"),
    });
    strip(new Setting(containerEl).setName("粘贴文字").setDesc("把纯文字粘贴到画布上时生成的卡片。"), {
      field: "pasteText", value: prefs.pasteText,
      options: cardKinds.map(([value, label]) => ({ value, label, text: label, art: art.card(value) })),
      onChange: set("pasteText"),
    });
    strip(new Setting(containerEl).setName("清空的文本卡").setDesc("编辑时删光文字并退出后，保留这张空卡片还是自动删除（删除后可撤销）。"), {
      field: "dropEmptyText", value: !!prefs.dropEmptyText,
      options: [[false, "保留"], [true, "自动删除"]].map(([value, label]) => ({ value, label, text: label, art: art.emptyText(value) })),
      onChange: set("dropEmptyText"),
    });
    strip(new Setting(containerEl).setName("默认字号").setDesc("新建文字类卡片的字号，之后仍可逐张修改。"), {
      field: "fontSize", value: prefs.fontSize ?? 16,
      options: [14, 16, 18, 20, 24].map((value) => ({
        value, label: value + " 像素", text: String(value), art: art.glyph("Aa", { fontSize: Math.round(value * 0.8) + "px" }),
      })),
      onChange: set("fontSize"),
    });

    new Setting(containerEl).setName("连线与排列").setHeading();
    strip(new Setting(containerEl).setName("新连线路径").setDesc("新建连线默认使用的路径，可在连线工具栏逐条修改。"), {
      field: "edgeRoute", value: prefs.edgeRoute ?? "",
      options: [["", "曲线"], ["straight", "直线"], ["elbow", "折线"]]
        .map(([value, label]) => ({ value, label, text: label, art: art.route(value || "curve") })),
      onChange: set("edgeRoute"),
    });
    strip(new Setting(containerEl).setName("边框连线点")
      .setDesc("开启后，指针移到卡片边框外侧时出现连线点，按住拖到另一张卡片即可连线；贴着边框拖动仍是调整大小。关闭时用右侧的连线工具或 L 键连线。"), {
      field: "connectHover", value: !!prefs.connectHover,
      options: [[false, "关闭"], [true, "悬停边框显示"]].map(([value, label]) => ({ value, label, text: label, art: art.connectHover(value) })),
      onChange: set("connectHover"),
    });
    strip(new Setting(containerEl).setName("排列间距").setDesc("成行、成列、网格、排序和推齐时卡片之间的距离。"), {
      field: "arrangeGap", value: prefs.arrangeGap ?? 20,
      options: [8, 12, 20, 32].map((value) => ({ value, label: value + " 像素", text: String(value), art: art.pitch(value) })),
      onChange: set("arrangeGap"),
    });

    new Setting(containerEl).setName("画布操作").setHeading();
    strip(new Setting(containerEl).setName("拖动空白处")
      .setDesc("选择框选时，按住空格或中键拖动来平移；选择平移时，按住 Shift 拖动来框选。"), {
      field: "blankDrag", value: prefs.blankDrag,
      options: [["select", "框选"], ["pan", "平移"]].map(([value, label]) => ({ value, label, text: label, art: art.blankDrag(value) })),
      onChange: set("blankDrag"),
    });

    new Setting(containerEl).setName("背景与网格").setHeading();
    backgroundStrip(new Setting(containerEl).setName("背景色").setDesc("画布的底色。预设色随明暗主题自动调整，自定义颜色在两种主题下保持不变。").controlEl,
      prefs.background || "", set("background"));
    strip(new Setting(containerEl).setName("网格"), {
      field: "grid", value: prefs.grid,
      options: [["dots", "点阵"], ["lines", "方格"], ["none", "无"]].map(([value, label]) => ({ value, label, text: label, art: art.grid(value) })),
      onChange: set("grid"),
    });
    strip(new Setting(containerEl).setName("吸附到网格").setDesc("拖动、改尺寸和放置卡片时对齐到格点。"), {
      field: "snap", value: !!prefs.snap,
      options: [[false, "关闭"], [true, "开启"]].map(([value, label]) => ({ value, label, text: label, art: art.snap(value) })),
      onChange: set("snap"),
    });
    strip(new Setting(containerEl).setName("格距"), {
      field: "gridSize", value: prefs.gridSize,
      options: [16, 20, 24, 32].map((value) => ({ value, label: value + " 像素", text: String(value), art: art.pitch(value) })),
      onChange: set("gridSize"),
    });

    new Setting(containerEl).setName("工具栏").setHeading();
    strip(new Setting(containerEl).setName("位置"), {
      field: "toolbarSide", value: prefs.toolbarSide || "right",
      options: [["right", "右侧"], ["left", "左侧"], ["top", "顶部"], ["bottom", "底部"]]
        .map(([value, label]) => ({ value, label, text: label, art: art.toolbarSide(value) })),
      onChange: set("toolbarSide"),
    });
    strip(new Setting(containerEl).setName("按钮大小"), {
      field: "toolbarSize", value: prefs.toolbarSize || "normal",
      options: [["compact", "小"], ["normal", "中"], ["large", "大"]]
        .map(([value, label]) => ({ value, label, text: label, art: art.toolbarSize(value) })),
      onChange: set("toolbarSize"),
    });
    const tools = new Setting(containerEl).setName("新建工具")
      .setDesc("点亮的放在工具栏上，未点亮的收进工具栏的「更多」里；拖动或按 Option/Alt 加左右方向键调整顺序，工具栏和「更多」都按这个顺序排列。");
    const row = tools.controlEl.createDiv({ cls: "fc-settings-tools" });
    row.setAttribute("role", "group");
    row.setAttribute("aria-label", "新建工具");
    const ordered = () => {
      const order = Array.isArray(prefs.toolOrder) ? prefs.toolOrder : [];
      const rank = (kind) => { const i = order.indexOf(kind); return i < 0 ? order.length + creationTools.findIndex(([k]) => k === kind) : i; };
      return [...creationTools].sort(([a], [b]) => rank(a) - rank(b));
    };
    const saveOrder = () => this.plugin.setPreference("toolOrder", [...row.children].map((chip) => chip.dataset.kind));
    let dragged = null;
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

    new Setting(containerEl).setName("默认打开方式").setHeading();
    const folders = new Setting(containerEl).setName("用 Folio 打开的文件夹")
      .setDesc("这些文件夹（含子文件夹）里的画布打开时自动使用 Folio Canvas；点工具栏「原生画布」仍可切回内置视图。");
    const list = folders.controlEl.createDiv({ cls: "fc-settings-folders" });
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

    new Setting(containerEl).setName("快捷键").setHeading();
    containerEl.createEl("p", {
      cls: "fc-settings-lead",
      text: "点按组合键后按下新的按键；Backspace 清除，Esc 取消。与其他命令重复时，另一条会被清除。撤销、重做、全选、方向键、Delete、Enter、Esc 和空格固定不变。",
    });
    const resolved = resolveShortcuts(prefs.shortcuts);
    const recorders = new Map();
    const store = (id, combo) => {
      const own = { ...(prefs.shortcuts || {}) };
      const command = shortcutCommands.find((c) => c.id === id);
      // A combination belongs to one command: take it away from any other.
      if (combo) for (const [other, value] of resolveShortcuts(own)) if (other !== id && value === combo) {
        const def = shortcutCommands.find((c) => c.id === other).key;
        own[other] = "";
        if (def === "") delete own[other];
      }
      if (combo === command.key) delete own[id];
      else own[id] = combo;
      this.plugin.setPreference("shortcuts", own);
      const now = resolveShortcuts(own);
      for (const [cid, paint] of recorders) paint(now.get(cid), cid === id ? false : null);
    };
    let group = "";
    for (const command of shortcutCommands) {
      if (command.group !== group) {
        group = command.group;
        containerEl.createDiv({ cls: "fc-settings-subhead", text: group });
      }
      const setting = new Setting(containerEl).setName(command.label);
      setting.settingEl.addClass("fc-settings-shortcut");
      const key = setting.controlEl.createEl("button", { cls: "fc-shortcut-key", attr: { type: "button" } });
      const reset = setting.controlEl.createEl("button", { cls: "fc-shortcut-reset", attr: { type: "button", "aria-label": "恢复默认" } });
      toolIcon(reset, "rotate-ccw");
      let recording = false;
      const paint = (combo, stop = null) => {
        if (stop === false) recording = false;
        key.toggleClass("is-recording", recording);
        key.toggleClass("is-empty", !combo && !recording);
        key.setText(recording ? "按下快捷键…" : combo ? formatCombo(combo) : "未设置");
        key.setAttribute("aria-label", command.label + "：" + (combo ? formatCombo(combo) : "未设置"));
        reset.hidden = combo === command.key;
      };
      recorders.set(command.id, paint);
      paint(resolved.get(command.id));
      key.addEventListener("click", () => {
        recording = !recording;
        paint(resolveShortcuts(prefs.shortcuts).get(command.id));
      });
      key.addEventListener("blur", () => {
        if (!recording) return;
        recording = false;
        paint(resolveShortcuts(prefs.shortcuts).get(command.id));
      });
      key.addEventListener("keydown", (e) => {
        if (!recording) return;
        e.preventDefault();
        e.stopPropagation();
        if (e.key === "Escape") {
          recording = false;
          return paint(resolveShortcuts(prefs.shortcuts).get(command.id));
        }
        if (e.key === "Backspace" || e.key === "Delete") return store(command.id, "");
        const combo = comboOf(e);
        if (combo) store(command.id, combo);
      });
      reset.addEventListener("click", () => store(command.id, command.key));
    }
  }
}

module.exports = class FolioCanvas extends Plugin {
  /** Creates an empty canvas ("新画布", numbered if taken) in `folder` or the new-file folder, and opens it. */
  async newBoard(folder = null) {
    const parent = folder || this.app.fileManager.getNewFileParent(
      this.app.workspace.getActiveFile()?.path ?? "",
    );
    const dir = !parent || parent.isRoot() ? "" : parent.path + "/";
    let i = 0,
      p;
    do {
      p = normalizePath(dir + "新画布" + (i ? " " + i : "") + ".canvas");
      i++;
    } while (this.app.vault.getAbstractFileByPath(p));
    const file = await this.app.vault.create(p, '{\n  "nodes": [],\n  "edges": []\n}\n');
    await this.openBoard(file);
    return file;
  }
  async onload() {
    this.settings = { ...DEFAULT_PREFERENCES, ...((await this.loadData()) || {}) };
    // 文本 and 笔记 became one card: the old 文本 default (frameless text) now means the 文本 card.
    if (!this.settings.textMerged) {
      for (const key of ["doubleClick", "pasteText"]) if (this.settings[key] === "text") this.settings[key] = "note";
      this.settings.textMerged = true;
    }
    // Every creation tool became one ordered list: 便签, 提示框, 待办清单, 色卡, files and links join
    // it in 更多, beside what was already hidden from the rail.
    if (!this.settings.toolsInMore) {
      const hidden = Array.isArray(this.settings.hiddenTools) ? this.settings.hiddenTools : [];
      this.settings.hiddenTools = [...new Set([...hidden, ...MORE_TOOLS])];
      this.settings.toolsInMore = true;
    }
    this.registerView(TYPE, (leaf) => new CanvasView(leaf, this));
    this.addSettingTab(new FolioSettingTab(this.app, this));
    this.addCommand({
      id: "open-board",
      name: "打开当前画布",
      checkCallback: (checking) => {
        const f = this.app.workspace.getActiveFile();
        if (!f || f.extension !== "canvas") return false;
        if (!checking) void this.openBoard(f);
        return true;
      },
    });
    this.addCommand({
      id: "new-board",
      name: "新建结构化画布",
      callback: () => this.newBoard(),
    });
    // Ribbon: open the active canvas in Folio, or start a new one.
    this.addRibbonIcon("layout-dashboard", "Folio Canvas：打开当前画布或新建", () => {
      const f = this.app.workspace.getActiveFile();
      if (f?.extension === "canvas") void this.openBoard(f);
      else void this.newBoard();
    });
    this.registerEvent(
      this.app.workspace.on("file-menu", (menu, file) => {
        if (file instanceof TFile && file.extension === "canvas")
          menu.addItem((i) =>
            i
              .setTitle("用 Folio Canvas 打开")
              .setIcon("layout-dashboard")
              .onClick(() => this.openBoard(file)),
          );
        if (file instanceof TFolder)
          menu.addItem((i) =>
            i
              .setTitle("新建 Folio 画布")
              .setIcon("layout-dashboard")
              .onClick(() => this.newBoard(file)),
          );
      }),
    );
    // Canvases in the folders chosen in the settings open in Folio instead of the core Canvas.
    this.nativeLeaves = new WeakMap();
    this.registerEvent(
      this.app.workspace.on("layout-change", () => this.takeOverFolders()),
    );
    this.registerEvent(
      this.app.workspace.on("file-open", () => this.takeOverFolders()),
    );
    this.registerEvent(
      this.app.vault.on("modify", (file) => {
        for (const view of this.views())
          void view.external(file).catch((e) => console.error(e));
      }),
    );
    let renames = Promise.resolve();
    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => {
        const path = file.path;
        const folder = file instanceof TFolder;
        // Reconstruct the previous directory index from this rename event. If a
        // basename resolved to multiple files, leave the original text alone.
        const names = new Map();
        for (const entry of this.app.vault.getFiles()) {
          const prior =
            entry.path === path || (folder && entry.path.startsWith(path + "/"))
              ? oldPath + entry.path.slice(path.length)
              : entry.path;
          const name = prior.split("/").at(-1);
          for (const key of new Set([name, name.replace(/\.md$/i, "")])) {
            names.set(key, names.has(key) ? null : prior);
          }
        }
        const resolve = (name) => names.get(name);
        renames = renames
          .then(() => this.updateReferences(oldPath, path, { folder, resolve }))
          .catch((e) => new Notice("画布引用更新失败：" + e.message));
      }),
    );
  }
  /** Saves the shared preferences and applies them to every open board but `except`. */
  savePreferences(except) {
    void this.saveData(this.settings);
    for (const view of this.views()) {
      view.bindShortcuts();
      if (view !== except) view.board?.applyPreferences();
    }
  }
  setPreference(key, value) {
    this.settings[key] = value;
    this.savePreferences();
  }
  views() {
    return this.app.workspace
      .getLeavesOfType(TYPE)
      .map((l) => l.view)
      .filter((v) => v instanceof CanvasView);
  }
  /** True when `path` lies in one of the folders whose canvases open in Folio. */
  inFolioFolder(path) {
    const folders = Array.isArray(this.settings.folders) ? this.settings.folders : [];
    return folders.some((folder) => folder === "/" || folder === "" ? true : path.startsWith(folder.replace(/\/+$/, "") + "/"));
  }
  takeOverFolders() {
    if (!this.settings.folders?.length) return;
    for (const leaf of this.app.workspace.getLeavesOfType("canvas")) {
      const file = leaf.view?.file;
      if (!file || this.nativeLeaves.get(leaf) === file.path || !this.inFolioFolder(file.path)) continue;
      void leaf.setViewState({ type: TYPE, state: { file: file.path }, active: leaf === this.app.workspace.activeLeaf });
    }
  }
  async openBoard(file) {
    const found = this.app.workspace
      .getLeavesOfType(TYPE)
      .find((l) => l.getViewState().state?.file === file.path);
    if (found) {
      await this.app.workspace.revealLeaf(found);
      return;
    }
    const leaf = this.app.workspace.getLeaf("tab");
    await leaf.setViewState({
      type: TYPE,
      state: { file: file.path },
      active: true,
    });
  }
  async updateReferences(oldPath, path, options) {
    for (const file of this.app.vault
      .getFiles()
      .filter((f) => f.extension === "canvas")) {
      const context = { ...options, sourcePath: file.path };
      const view = this.views().find((v) => v.session?.file === file);
      if (view) {
        if (view.board)
          view.board.commit((d) => relink(d, oldPath, path, context));
        continue;
      }
      const text = await this.app.vault.cachedRead(file);
      const patch = (raw) => {
        const d = new CanvasDocument(raw);
        if (!d.issue) d.edit((v) => relink(v, oldPath, path, context));
        return d.source;
      };
      if (patch(text) !== text) await this.app.vault.process(file, patch);
    }
  }
};
