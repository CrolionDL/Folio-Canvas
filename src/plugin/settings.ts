import { mountTooltips } from "../ui/tooltip.ts";
import { cardEditor, typeNames } from "./card-settings.ts";
import { renderTools } from "./tool-settings.ts";
import { apiVersion, getLanguage, Platform, PluginSettingTab, type Setting } from "obsidian";
import { backgroundStrip, themeStrip, toolIcon } from "../board/common.ts";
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
  private page = "general";
  private tips?: AbortController;
  private searchObserver?: MutationObserver;
  private disposeCard?: () => void;
  hide() {
    this.disposeCard?.();
    this.searchObserver?.disconnect();
    this.tips?.abort();
    super.hide();
  }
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
        setting.settingEl.addClass("fc-tile-setting");
        optionStrip(setting.controlEl, { tiles: true, ...options(prefs()) });
      },
    });
    const cardKinds = [["note", t("settings.note")], ["text", t("settings.text")], ["sticky", t("settings.stickyNote")], ["callout", t("settings.callout")], ["checklist", t("settings.checklist")]];

    const tabs = { general: t("settings.general"), cards: t("settings.cards"), canvas: t("settings.canvas"),
      tools: t("settings.toolbar"), keys: t("settings.hotkeys"), advanced: t("settings.advanced"), about: t("settings.about") };
    const page = (id: keyof typeof tabs) => ({ type: "group" as const, cls: "fc-page-" + id });
    let refreshPreview: (() => void) | undefined;
    let redrawSize: (() => void) | undefined;
    let redrawCard: (() => void) | undefined;
    const setPage = (id: string) => {
      this.page = id;
      this.containerEl.dataset.page = id;
      for (const btn of this.containerEl.querySelectorAll<HTMLElement>(".fc-tabs button"))
        btn.setAttribute("aria-pressed", String(btn.dataset.tab === id));
      if (id === "cards") redrawCard?.();
      else this.disposeCard?.();
    };
    this.containerEl.dataset.page = this.page;
    this.containerEl.dataset.folioColors = prefs().colorScheme;
    this.containerEl.dataset.folioMenus = prefs().menuColors;
    return [
      { type: "group", id: "navigation", cls: "fc-navigation", items: [{
        name: "", searchable: false, render: (setting: Setting) => {
          setting.settingEl.empty();
          // Obsidian marks the target of a global settings search, even inside a hidden group.
          this.searchObserver?.disconnect();
          this.searchObserver = new MutationObserver(records => {
            for (const { target } of records) {
              const row = target as HTMLElement;
              if (!row.matches(".setting-item.is-flashing")) continue;
              const id = Object.keys(tabs).find(key => row.closest(".fc-page-" + key));
              if (!id) continue;
              if (id === "keys" && (row.hidden || row.closest("[hidden]"))) {
                const search = this.containerEl.querySelector<HTMLInputElement>(".fc-page-keys input");
                if (search) {
                  search.value = "";
                  search.dispatchEvent(new Event("input", { bubbles: true }));
                }
              }
              setPage(id);
              row.scrollIntoView({ block: "center" });
            }
          });
          this.searchObserver.observe(this.containerEl, { subtree: true, attributes: true, attributeFilter: ["class"] });
          this.tips?.abort();
          this.tips = new AbortController();
          mountTooltips(this.containerEl, { signal: this.tips.signal });
          const nav = setting.settingEl.createDiv({ cls: "fc-tabs" });
          for (const [id, label] of Object.entries(tabs)) {
            const button = nav.createEl("button", { text: label, attr: { "data-tab": id, "aria-pressed": String(this.page === id) } });
            button.onclick = () => {
              setPage(id);
              this.containerEl.scrollTop = 0;
              button.scrollIntoView({ block: "nearest", inline: "nearest" });
            };
          }
        },
      }] },
      { ...page("general"), id: "general", heading: t("settings.system"), items: [
        {
          name: t("settings.language.name"),
          aliases: ["Language", DICTIONARIES.zh["settings.language.name"] as string],
          render: (setting: import("obsidian").Setting) => {
            const host = LANGUAGE_NAMES[resolveLanguage("auto", getLanguage())];
            setting.settingEl.addClass("fc-dropdown-setting");
            setting.addDropdown((dropdown) => dropdown
              .addOption("auto", t("settings.language.auto", { language: host }))
              .addOption("en", LANGUAGE_NAMES.en)
              .addOption("zh", LANGUAGE_NAMES.zh)
              .setValue(prefs().language)
              .onChange((value) => set("language")(value as LanguageSetting)));
          },
        },
      ] },
      {
        ...page("general"),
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
          {
            name: t("settings.linkPreview"),
            desc: t("settings.linkPreviewHelp"),
            render: (setting: import("obsidian").Setting) => {
              setting.addToggle((toggle) => toggle.setValue(prefs().linkPreview).onChange(set("linkPreview")));
            },
          },
        ],
      },
      {
        ...page("general"),
        heading: t("settings.defaultView"),
        items: [
          {
            name: t("settings.foldersToOpenInFolio"),
            desc: t("settings.folderHelp"),
            render: (setting: import("obsidian").Setting) => this.renderFolders(setting.controlEl),
          },
        ],
      },
      {
        ...page("cards"), cls: "fc-page-cards fc-card-editor-group",
        items: [
          {
            name: t("settings.defaults"), aliases: [t("settings.cardType"), ...Object.values(typeNames())],
            render: (setting: Setting) => {
              setting.settingEl.addClass("fc-wide", "fc-card-defaults");
              this.disposeCard?.();
              const editor = cardEditor(setting.controlEl, this.plugin, () => redrawSize?.());
              this.disposeCard = editor.dispose;
              redrawCard = editor;
            },
          },
        ],
      },
      {
        ...page("cards"),
        items: [
          {
            name: t("settings.defaultFontSize"), desc: t("settings.fontHelp"),
            render: (setting: Setting) => {
              setting.settingEl.addClass("fc-tile-setting");
              redrawSize = () => {
                setting.controlEl.empty();
                optionStrip<number>(setting.controlEl, {
                  field: "fontSize", tiles: true, value: prefs().fontSize,
                  options: [14, 16, 18, 20, 24].map(value => ({
                    value, label: t("settings.pixels", { value }), text: String(value),
                    art: art.glyph("Aa", { fontSize: Math.round(value * 0.8) + "px" }),
                  })),
                  onChange: size => { set("fontSize")(size); redrawCard?.(); },
                });
              };
              redrawSize();
            },
          },
        ],
      },
      {
        ...page("canvas"),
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
            options: [8, 12, 20, 32].map((value) => ({ value, label: t("settings.pixels", { value }), text: value + " px", art: art.cardGap(value) })),
            onChange: set("arrangeGap"),
          })),
        ],
      },
      {
        ...page("canvas"),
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
        ...page("canvas"),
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
                .onChange((value) => {
                  const next = value === "theme" ? "theme" : "folio";
                  this.containerEl.dataset.folioColors = next;
                  return set("colorScheme")(next);
                }));
            },
          },
          {
            name: t("settings.menuColors.name"),
            desc: t("settings.menuColors.desc"),
            render: (setting: import("obsidian").Setting) => {
              setting.addDropdown((dropdown) => dropdown
                .addOption("violet", t("settings.menuColors.violet"))
                .addOption("neutral", t("settings.menuColors.neutral"))
                .setValue(prefs().menuColors)
                .onChange((value) => {
                  const next = value === "neutral" ? "neutral" : "violet";
                  this.containerEl.dataset.folioMenus = next;
                  return set("menuColors")(next);
                }));
            },
          },
        ],
      },
      {
        ...page("canvas"),
        heading: t("settings.backgroundAndGrid"),
        items: [
          {
            name: t("settings.canvasTheme"),
            desc: t("settings.canvasThemeHelp"),
            render: (setting: import("obsidian").Setting) => {
              setting.settingEl.addClass("fc-tile-setting");
              themeStrip(setting.controlEl, prefs().canvasTheme, set("canvasTheme"));
            },
          },
          {
            name: t("settings.backgroundColor"),
            desc: t("settings.backgroundHelp"),
            render: (setting: import("obsidian").Setting) => {
              setting.settingEl.addClass("fc-tile-setting");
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
        ...page("tools"),
        heading: t("settings.toolbar"),
        items: [
          tiles<string>(t("settings.position"), "", (p) => ({
            field: "toolbarSide", value: p.toolbarSide || "right",
            options: [["right", t("settings.right")], ["left", t("settings.left")], ["top", t("settings.top")], ["bottom", t("settings.bottom")]]
              .map(([value, label]) => ({ value, label, text: label, art: art.toolbarSide(value) })),
            onChange: value => { set("toolbarSide")(value); refreshPreview?.(); },
          })),
          tiles<string>(t("settings.buttonSize"), "", (p) => ({
            field: "toolbarSize", value: p.toolbarSize || "normal",
            options: [["compact", t("settings.small")], ["normal", t("settings.medium")], ["large", t("settings.large")]]
              .map(([value, label]) => ({ value, label, text: label, art: art.toolbarSize(value) })),
            onChange: value => { set("toolbarSize")(value); refreshPreview?.(); },
          })),
          {
            name: t("settings.creationTools"),
            desc: t("settings.toolsHelp"),
            render: (setting: Setting) => {
              setting.settingEl.addClass("fc-wide");
              refreshPreview = () => renderTools(setting.controlEl, this.plugin);
              refreshPreview();
            },
          },
        ],
      },
      { ...page("keys"), id: "key-search", items: [{
        name: t("settings.findKey"), searchable: false,
        render: (setting: Setting) => {
          setting.addSearch(search => search.setPlaceholder(t("settings.findKey")).onChange(raw => {
            const query = raw.trim().toLowerCase();
            for (const group of this.containerEl.querySelectorAll<HTMLElement>(".fc-shortcut-group")) {
              const rows = group.querySelectorAll<HTMLElement>(".fc-settings-shortcut");
              for (const row of rows) row.hidden = !(row.textContent ?? "").toLowerCase().includes(query);
              group.hidden = !Array.from(rows).some(row => !row.hidden);
            }
          }));
        },
      }] },
      ...this.shortcutGroups(lead),
      {
        ...page("advanced"),
        heading: t("settings.notes"),
        items: [
          {
            name: t("settings.sheetPaste"),
            desc: t("settings.sheetPasteHelp"),
            aliases: ["Excel", "WPS"],
            render: (setting: Setting) => {
              setting.addToggle((toggle) => toggle.setValue(prefs().sheetPaste).onChange(set("sheetPaste")));
            },
          },
        ],
      },
      { ...page("about"), heading: this.plugin.manifest.name, items: [{
        name: t("settings.about"), aliases: [t("settings.version"), t("settings.author")],
        render: (setting: Setting) => { setting.settingEl.addClass("fc-wide"); this.about(setting.controlEl); },
      }] },
    ];
  }
  private about(root: HTMLElement) {
    const { name, author, authorUrl, version, minAppVersion } = this.plugin.manifest;
    const project = "https://github.com/CrolionDL/Folio-Canvas";
    root.addClass("fc-about");
    root.createEl("p", { text: t("settings.description") });
    const info = root.createEl("dl");
    const row = (label: string, value: string, href?: string) => {
      info.createEl("dt", { text: label });
      const item = info.createEl("dd");
      if (href) item.createEl("a", { text: value, href });
      else item.setText(value);
    };
    row(t("settings.version"), version);
    row(t("settings.author"), author, authorUrl);
    row("Obsidian", minAppVersion + "+ · " + t("settings.desktop"));
    row(t("settings.license"), "MIT", project + "/blob/main/LICENSE");
    const links = root.createDiv({ cls: "fc-default-actions" });
    for (const [label, path] of [[t("settings.project"), ""], [t("settings.releases"), "/releases"], [t("settings.issues"), "/issues"]])
      links.createEl("a", { text: label + " ↗", href: project + path });
    const copy = root.createEl("button", { text: t("settings.diagnostics") });
    copy.onclick = () => {
      const os = Platform.isMacOS ? "macOS" : Platform.isWin ? "Windows" : "Linux";
      const language = resolveLanguage(this.plugin.settings.language, getLanguage());
      void navigator.clipboard.writeText([name + " " + version, "Obsidian " + apiVersion, os, language].join("\n"))
        .then(() => copy.setText(t("settings.copied")), () => copy.setText(t("settings.copyFailed")));
    };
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
          key.dataset.fcTip = "off";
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
      cls: "fc-page-keys fc-shortcut-group",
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
