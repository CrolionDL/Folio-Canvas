import { getLanguage, PluginSettingTab } from "obsidian";
import { backgroundStrip, creationTools, MORE_TOOLS, themeStrip, toolIcon } from "../board/common.ts";
import { comboOf, formatCombo, resolveShortcuts, shortcutCommands } from "../board/shortcuts.ts";
import type FolioCanvas from "../main.ts";
import type { Preferences } from "../types/preferences.ts";
import { DICTIONARIES, LANGUAGE_NAMES, resolveLanguage, t, type LanguageSetting } from "../i18n/index.ts";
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
    const cardKinds = [["note", t("settings.note")], ["text", t("settings.text")], ["sticky", t("settings.stickyNote")], ["callout", t("settings.callout")], ["checklist", t("settings.checklist")]];

    return [
      lead(t("settings.intro")),
      {
        name: t("settings.language.name"),
        desc: t("settings.language.desc"),
        aliases: ["Language", DICTIONARIES.zh["settings.language.name"] as string],
        render: (setting: import("obsidian").Setting) => {
          const host = LANGUAGE_NAMES[resolveLanguage("auto", getLanguage())];
          setting.addDropdown((dropdown) => dropdown
            .addOption("auto", t("settings.language.auto", { language: host }))
            .addOption("en", LANGUAGE_NAMES.en)
            .addOption("zh", LANGUAGE_NAMES.zh)
            .setValue(prefs().language)
            .onChange((value) => set("language")(value as LanguageSetting)));
        },
      },
      {
        type: "group",
        heading: t("settings.create"),
        items: [
          tiles(t("settings.doubleClickEmptySpace"), t("settings.doubleClickHelp"), (p) => ({
            field: "doubleClick", value: p.doubleClick,
            options: [...cardKinds, ["none", t("settings.doNothing")]].map(([value, label]) => ({ value, label, text: label, art: art.card(value) })),
            onChange: set("doubleClick"),
          })),
          tiles(t("settings.pasteText"), t("settings.pasteHelp"), (p) => ({
            field: "pasteText", value: p.pasteText,
            options: cardKinds.map(([value, label]) => ({ value, label, text: label, art: art.card(value) })),
            onChange: set("pasteText"),
          })),
          tiles(t("settings.emptyNotes"), t("settings.emptyHelp"), (p) => ({
            field: "dropEmptyText", value: !!p.dropEmptyText,
            options: ([[false, t("settings.keep")], [true, t("settings.deleteAutomatically")]] as [boolean, string][]).map(([value, label]) => ({ value, label, text: label, art: art.emptyText(value) })),
            onChange: set("dropEmptyText"),
          })),
          tiles(t("settings.defaultFontSize"), t("settings.fontHelp"), (p) => ({
            field: "fontSize", value: p.fontSize ?? 16,
            options: [14, 16, 18, 20, 24].map((value) => ({
              value, label: t("settings.pixels", { value }), text: String(value), art: art.glyph("Aa", { fontSize: Math.round(value * 0.8) + "px" }),
            })),
            onChange: set("fontSize"),
          })),
        ],
      },
      {
        type: "group",
        heading: t("settings.connectionsAndArrangement"),
        items: [
          tiles(t("settings.newConnectionPath"), t("settings.pathHelp"), (p) => ({
            field: "edgeRoute", value: p.edgeRoute ?? "",
            options: [["", t("settings.curve")], ["straight", t("settings.straightLine")], ["elbow", t("settings.elbow")]]
              .map(([value, label]) => ({ value, label, text: label, art: art.route(value || "curve") })),
            onChange: set("edgeRoute"),
          })),
          tiles(t("settings.connectionPoints"),
            t("settings.pointsHelp", { key: "L" }),
            (p) => ({
              field: "connectHover", value: !!p.connectHover,
              options: ([[false, t("settings.off")], [true, t("settings.showOnSelection")]] as [boolean, string][]).map(([value, label]) => ({ value, label, text: label, art: art.connectHover(value) })),
              onChange: set("connectHover"),
            })),
          tiles(t("settings.cardSpacing"), t("settings.spacingHelp"), (p) => ({
            field: "arrangeGap", value: p.arrangeGap ?? 20,
            options: [8, 12, 20, 32].map((value) => ({ value, label: t("settings.pixels", { value }), text: String(value), art: art.pitch(value) })),
            onChange: set("arrangeGap"),
          })),
        ],
      },
      {
        type: "group",
        heading: t("settings.canvasControls"),
        items: [
          tiles(t("settings.dragEmptySpace"), t("settings.dragHelp"), (p) => ({
            field: "blankDrag", value: p.blankDrag,
            options: [["select", t("settings.boxSelect")], ["pan", t("settings.pan")]].map(([value, label]) => ({ value, label, text: label, art: art.blankDrag(value) })),
            onChange: set("blankDrag"),
          })),
        ],
      },
      {
        type: "group",
        heading: t("settings.colors"),
        items: [
          {
            name: t("settings.colorScheme.name"),
            desc: t("settings.colorScheme.desc"),
            render: (setting: import("obsidian").Setting) => {
              setting.addDropdown((dropdown) => dropdown
                .addOption("folio", t("settings.colorScheme.folio"))
                .addOption("theme", t("settings.colorScheme.theme"))
                .setValue(prefs().colorScheme)
                .onChange((value) => set("colorScheme")(value === "theme" ? "theme" : "folio")));
            },
          },
        ],
      },
      {
        type: "group",
        heading: t("settings.backgroundAndGrid"),
        items: [
          {
            name: t("settings.canvasTheme"),
            desc: t("settings.canvasThemeHelp"),
            render: (setting: import("obsidian").Setting) => {
              themeStrip(setting.controlEl, prefs().canvasTheme, set("canvasTheme"));
            },
          },
          {
            name: t("settings.backgroundColor"),
            desc: t("settings.backgroundHelp"),
            render: (setting: import("obsidian").Setting) => {
              backgroundStrip(setting.controlEl, prefs().background || "", set("background"));
            },
          },
          tiles(t("settings.grid"), "", (p) => ({
            field: "grid", value: p.grid,
            options: [["dots", t("settings.dots")], ["lines", t("settings.squares")], ["none", t("settings.none")]].map(([value, label]) => ({ value, label, text: label, art: art.grid(value) })),
            onChange: set("grid"),
          })),
          tiles(t("settings.snapToGrid"), t("settings.snapHelp"), (p) => ({
            field: "snap", value: !!p.snap,
            options: ([[false, t("settings.off")], [true, t("settings.on")]] as [boolean, string][]).map(([value, label]) => ({ value, label, text: label, art: art.snap(value) })),
            onChange: set("snap"),
          })),
          tiles(t("settings.gridSpacing"), "", (p) => ({
            field: "gridSize", value: p.gridSize,
            options: [16, 20, 24, 32].map((value) => ({ value, label: t("settings.pixels", { value }), text: String(value), art: art.pitch(value) })),
            onChange: set("gridSize"),
          })),
        ],
      },
      {
        type: "group",
        heading: t("settings.toolbar"),
        items: [
          tiles(t("settings.position"), "", (p) => ({
            field: "toolbarSide", value: p.toolbarSide || "right",
            options: [["right", t("settings.right")], ["left", t("settings.left")], ["top", t("settings.top")], ["bottom", t("settings.bottom")]]
              .map(([value, label]) => ({ value, label, text: label, art: art.toolbarSide(value) })),
            onChange: set("toolbarSide"),
          })),
          tiles(t("settings.buttonSize"), "", (p) => ({
            field: "toolbarSize", value: p.toolbarSize || "normal",
            options: [["compact", t("settings.small")], ["normal", t("settings.medium")], ["large", t("settings.large")]]
              .map(([value, label]) => ({ value, label, text: label, art: art.toolbarSize(value) })),
            onChange: set("toolbarSize"),
          })),
          {
            name: t("settings.creationTools"),
            desc: t("settings.toolsHelp"),
            render: (setting: import("obsidian").Setting) => this.renderTools(setting.controlEl),
          },
        ],
      },
      {
        type: "group",
        heading: t("settings.defaultView"),
        items: [
          {
            name: t("settings.foldersToOpenInFolio"),
            desc: t("settings.folderHelp"),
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
    row.setAttribute("aria-label", t("settings.creationTools"));
    const ordered = () => {
      const order = Array.isArray(prefs.toolOrder) ? prefs.toolOrder : [];
      const rank = (kind: string) => { const i = order.indexOf(kind); return i < 0 ? order.length + creationTools().findIndex(([k]) => k === kind) : i; };
      return [...creationTools()].sort(([a], [b]) => rank(a) - rank(b));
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
        this.plugin.setPreference("hiddenTools", creationTools().map(([k]) => k).filter((k) => hidden.has(k)));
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
        chip.createSpan({ text: path === "/" ? t("settings.entireVault") : path });
        const remove = chip.createEl("button", { cls: "fc-settings-folder-remove", attr: { type: "button", "aria-label": t("settings.remove") + path } });
        toolIcon(remove, "x");
        remove.addEventListener("click", () => {
          this.plugin.setPreference("folders", (prefs.folders || []).filter((p) => p !== path));
          paintFolders();
        });
      }
      const add = list.createEl("button", { cls: "fc-settings-folder-add", attr: { type: "button" } });
      toolIcon(add, "folder-plus");
      add.createSpan({ text: t("settings.addFolder") });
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
      aliases: [t("settings.hotkeys")],
      render: (setting: import("obsidian").Setting) => {
        setting.settingEl.addClass("fc-settings-shortcut");
        const key = setting.controlEl.createEl("button", { cls: "fc-shortcut-key", attr: { type: "button" } });
        const reset = setting.controlEl.createEl("button", { cls: "fc-shortcut-reset", attr: { type: "button", "aria-label": t("settings.restoreDefault") } });
        toolIcon(reset, "rotate-ccw");
        let recording = false;
        const current = () => resolveShortcuts(prefs().shortcuts).get(command.id);
        const paint = (combo: string|undefined, stop: boolean|null = null) => {
          if (stop === false) recording = false;
          key.toggleClass("is-recording", recording);
          key.toggleClass("is-empty", !combo && !recording);
          key.setText(recording ? t("settings.pressAHotkey") : combo ? formatCombo(combo) : t("settings.notSet"));
          key.setAttribute("aria-label", command.label + t("settings.separator") + (combo ? formatCombo(combo) : t("settings.notSet")));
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
    const families: { id: string, name: string, commands: Shortcut[] }[] = [];
    for (const command of shortcutCommands) {
      let family = families.find((f) => f.id === command.groupId);
      if (!family) families.push((family = { id: command.groupId, name: command.group, commands: [] }));
      family.commands.push(command);
    }
    return families.map((family, i) => ({
      type: "group",
      id: "shortcuts-" + i,
      heading: t("settings.hotkeyGroup") + family.name,
      items: [
        ...(i ? [] : [lead(t("settings.hotkeyHelp"))]),
        ...family.commands.map(row),
      ],
    }));
  }
}

export { FolioSettingTab };
