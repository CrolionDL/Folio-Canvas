import { initialSettings } from "./initial-settings.ts";
import { initialPreview, hasInitial, type PreviewState } from "./initial-preview.ts";
import { structural } from "../cards/initial.ts";
import { t } from "../i18n/index.ts";
import type FolioCanvas from "../main.ts";
import type { CanvasNode } from "../types/canvas.ts";
import { defaultGroups, readCardDefaults, type CardStyle, type DefaultKind } from "../cards/defaults.ts";
import { appearanceSettings, applyAppearance, cardBorder, colorRibbon, shapeSettings, surfaceHex, TEXT_STYLE_KINDS } from "../cards/appearance.ts";
import { applyCanvasTheme } from "../board/theme-scope.ts";
import { draw } from "../ui/elements.ts";
import { art } from "../ui/art.ts";
import { optionStrip } from "../ui/controls.ts";
import { surfaceColors } from "../ui/color-controls.ts";

export const typeNames = (): Record<DefaultKind,string> => ({
  note: t("board.note"), text: t("board.text"), sticky: t("board.stickyNote"), callout: t("board.callout"), checklist: t("board.checklist"),
  table: t("board.table"), mindmap: t("board.mindMap"), kanban: t("board.kanban"), calendar: t("board.calendar"),
  file: t("settings.vaultNote"), attachment: t("settings.attachment"), image: t("card.image"), link: t("board.webLink"),
  column: t("board.container"), group: t("board.group"), swatch: t("board.colorSwatch"), drawing: t("settings.drawing"),
});

// Local examples only. The actual appearance functions paint the surrounding card.
function sampleBody(body: HTMLElement, kind: DefaultKind, name: string, style: CardStyle) {
  if (kind === "drawing") {
    const svg = draw(body, "svg", { viewBox: "0 0 220 40", class: "fc-sample-ink" });
    draw(svg, "path", { d: "M8 32 Q63 -10 45 22 T108 18 T202 12", fill: "none",
      stroke: style.ink ?? "currentColor", "stroke-width": 4, "stroke-linecap": "round" });
  } else if (kind === "swatch") {
    const color = style.swatch ?? "#7999C4";
    body.createDiv({ cls: "fc-sample-swatch" }).style.backgroundColor = color;
    body.createSpan({ text: color });
  } else if (kind === "note" || kind === "text" || kind === "sticky" || kind === "callout" || kind === "checklist") {
    body.createDiv({ text: (kind === "checklist" ? "☐ " : "") + t("settings.sample") });
  } else {
    art.card(kind === "attachment" ? "file" : kind)(body);
    body.createSpan({ text: kind === "mindmap" ? t("widget.centralTopic") : name });
  }
}

type Section = "initial"|"theme"|"color"|"border"|"font"|"shape";
export function cardEditor(root: HTMLElement, plugin: FolioCanvas, refreshSize: () => void) {
  const names = typeNames();
  const groups = [t("settings.writing"), t("settings.structure"), t("settings.references"), t("settings.other")];
  const labels = { color: t("card.color"), border: t("card.border"), font: t("card.font"), shape: t("card.appearance") };
  let kind: DefaultKind = "note";
  let section: Section = "color";
  const prefs = plugin.settings;
  const state: PreviewState = { example:true, attachment:"pdf", picker:false };
  let disposePreview: (()=>void) | undefined;
  function dispose() {
    disposePreview?.();
    disposePreview = undefined;
  }
  function render() {
    dispose();
    const structure = structural.some(item => item === kind);
    const titles = { ...labels, theme: kind === "mindmap" ? t("board.theme") : t("card.format"),
      initial: structure ? kind === "calendar" ? t("widget.view") : t("defaults.structure") : t("defaults.display") };
    const focus = root.ownerDocument.activeElement;
    const field = focus && root.contains(focus) ? focus.closest<HTMLElement>("[data-appearance-field]")?.dataset.appearanceField : undefined;
    root.empty();
    root.addClass("fc-defaults");
    const sections: Section[] = ["border","shape"];
    if (kind !== "mindmap") sections.unshift("color");
    if (TEXT_STYLE_KINDS.has(kind)) sections.push("font");
    if (kind === "mindmap" || kind === "table") sections.unshift("theme");
    if (hasInitial(kind)) sections.unshift("initial");
    if (!sections.includes(section)) section = sections[0];
    // Each heading labels the choices beside it. Only one card is selected across all four groups.
    const region = (title: string, cls: string) => {
      const box = root.createDiv({ cls: "fc-default-region " + cls, attr: { role: "group", "aria-label": title } });
      const head = box.createDiv({ cls: "fc-region-head" });
      head.createSpan({ cls: "fc-region-title", text: title });
      return { box, head };
    };
    const types = region(t("settings.cardType"),"fc-type-region");
    const picker = types.box.createDiv({ cls: "fc-kind-picker" });
    picker.createDiv({ cls: "fc-kind-help", text: t("settings.defaultHelp") });
    defaultGroups.forEach((values, i) => {
      const row = picker.createDiv({ cls: "fc-kind-row" });
      row.createSpan({ cls: "fc-kind-label", text: groups[i] });
      const strip = optionStrip<DefaultKind>(row, { field: "kind", value: kind, wrap: true,
        options: values.map(value => ({ value, label: names[value], text: names[value], art: art.card(value === "attachment" ? "file" : value) })),
        onChange: value => { kind = value; section = hasInitial(value) ? "initial" : "color"; render(); },
      });
      strip.setAttribute("aria-label", groups[i]);
    });
    const sampleArea = region(t("defaults.preview"),"fc-preview-region");
    if (structure || kind === "image") {
      const image = kind === "image";
      const choices = image ? [t("defaults.paste"),t("defaults.picker")] : [t("defaults.new"),t("defaults.example")];
      const mode = optionStrip<boolean>(sampleArea.head, { field:image?"imageSource":"previewMode", wrap:true,
        value:image?state.picker:state.example, options: choices.map((label,i)=>({value:!!i,label,text:label})),
        onChange:value=>{ if(image) state.picker=value; else state.example=value; render(); } });
      mode.setAttribute("aria-label", image ? t("defaults.source") : t("defaults.preview"));
    }
    const stage = sampleArea.box.createDiv({ cls: "fc-default-preview" });
    const look = kind === "image" || kind === "attachment" ? "file" : kind;
    const preview = (style = prefs.cardDefaults[kind] ?? {}) => {
      dispose();
      stage.empty();
      if (hasInitial(kind)) {
        stage.addClass("is-initial");
        const result = initialPreview(stage,kind,style,state);
        disposePreview = result.dispose;
        return result;
      }
      const { color, ink, swatch, initial, ...folio } = style;
      const node: CanvasNode = { id: "preview", type: "text", x: 0, y: 0, width: 240, height: 82, color, folio };
      if (kind === "sticky") node.folio = { ...folio, kind };
      if (defaultGroups[0].some(value => value === kind) && !folio.fontSize) folio.fontSize = prefs.fontSize;
      const card = stage.createDiv({ cls: "folio-card folio-card-" + look });
      applyAppearance(card, node, look);
      cardBorder(card, node, look);
      const body = card.createDiv({ cls: "fc-default-body" });
      if (folio.textAlign) body.style.textAlign = folio.textAlign;
      sampleBody(body, kind, names[kind], style);
      return { node, card };
    };
    applyCanvasTheme(stage, prefs.canvasTheme);
    stage.dataset.folioColors = prefs.colorScheme;
    stage.dataset.folioMenus = prefs.menuColors;
    const { node, card } = preview();
    const options = region(t("settings.cardOptions"),"fc-settings-region");
    const toolbar = options.head;
    toolbar.addClass("fc-style-bar");
    toolbar.createEl("strong", { text: names[kind] });
    optionStrip<Section>(toolbar, { field: "section", value: section, wrap: true,
      options: sections.map(value => ({ value, text: titles[value], label: titles[value] })),
      onChange: value => { section = value; render(); },
    });
    const controls = options.box.createDiv({ cls: "fc-options-body" });
    const panel = controls.createDiv({ cls: "fc-default-panel folio-batch-palette" });
    panel.dataset.folioColors = prefs.colorScheme;
    panel.dataset.folioMenus = prefs.menuColors;
    panel.dataset.folioMode = stage.dataset.folioMode;
    const save = (patch: CardStyle, redraw = false) => {
      const next = readCardDefaults({ ...prefs.cardDefaults, [kind]: { ...prefs.cardDefaults[kind], ...patch } });
      plugin.setPreference("cardDefaults", next);
      if (redraw || "border" in patch) render();
      else preview();
    };
    if (section === "initial" || section === "theme") initialSettings(panel,kind,prefs.cardDefaults[kind] ?? {},section === "theme",state,save,render);
    else if (section === "shape") shapeSettings(panel, node, patch => save(patch));
    else if (section === "color" && (kind === "drawing" || kind === "swatch")) {
      const pen = kind === "drawing";
      const key = pen ? "ink" : "swatch";
      surfaceColors(panel, pen ? t("board.inkColor") : t("card.swatchColor"), prefs.cardDefaults[kind]?.[key],
        value => save({ [key]: value || undefined }), { empty: pen ? t("board.themeInk") : t("card.randomColor") });
    } else {
      const role = section;
      const key = role === "font" ? "fontColor" : "borderColor";
      const patch = (value?: string, variant?: string): CardStyle => role === "color" ? { color: value, palette: variant } : { [key]: value };
      // A missing size follows the common creation size, even when the preview displays it.
      const sample = { ...node, folio: { ...node.folio, fontSize: prefs.cardDefaults[kind]?.fontSize } };
      appearanceSettings(panel, sample, look, role,
        fields => save(fields), null, () => colorRibbon(panel, role, {
          background: surfaceHex(card),
          current: role === "color" ? node.color : node.folio?.[key],
          variant: node.folio?.palette,
          match: role === "font" ? t("card.matchCard") : undefined,
          label: { color: t("card.cardBackground"), font: t("card.fontColor"), border: t("card.borderColor") }[role],
          reset: { color: t("card.followTheme"), font: t("card.automaticTextColor"), border: t("card.automaticBorder") }[role],
          choose: (value, variant) => save(patch(value, variant)),
          preview: (value, variant) => preview(value ? { ...prefs.cardDefaults[kind], ...patch(value, variant) } : undefined),
        }));
    }
    const actions = controls.createDiv({ cls: "fc-default-actions" });
    actions.createEl("button", { text: t("settings.resetOne") }).onclick = () => {
      const next = { ...prefs.cardDefaults };
      delete next[kind];
      plugin.setPreference("cardDefaults", next);
      render();
    };
    actions.createEl("button", { text: t("settings.resetAll") }).onclick = () => {
      actions.empty();
      actions.createEl("button", { text: t("board.cancel") }).onclick = render;
      actions.createEl("button", { cls: "mod-warning", text: t("settings.confirm") }).onclick = () => {
        plugin.settings.fontSize = 16;
        plugin.setPreference("cardDefaults", {});
        refreshSize();
        render();
      };
    };
    if (field) root.querySelector<HTMLElement>(`[data-appearance-field="${field}"] [aria-pressed="true"]`)?.focus({ preventScroll: true });
  }
  render();
  return Object.assign(render,{dispose});
}
