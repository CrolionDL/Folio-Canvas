import { creationTools, MORE_TOOLS, toolIcon } from "../board/common.ts";
import { t } from "../i18n/index.ts";
import type FolioCanvas from "../main.ts";

export function renderTools(root: HTMLElement, plugin: FolioCanvas) {
  const prefs = plugin.settings;
  const catalog = creationTools();
  const names = new Map(catalog.map(([id, label]) => [id,label]));
  const icons = new Map(catalog.map(([id,, icon]) => [id,icon]));
  const order = [...new Set([...prefs.toolOrder, ...names.keys()])].filter(id => names.has(id));
  const hidden = new Set(prefs.hiddenTools ?? MORE_TOOLS);
  const lists = [order.filter(k => !hidden.has(k)), order.filter(k => hidden.has(k))];
  let drag: [number,number] | undefined;
  root.addClass("fc-tool-config");
  function move(from: number, i: number, to: number, j: number) {
    if (j < 0 || j > lists[to].length || (from === to && (i === j || j === lists[to].length))) return;
    const [kind] = lists[from].splice(i, 1);
    lists[to].splice(j, 0, kind);
    prefs.toolOrder = lists.flat();
    plugin.setPreference("hiddenTools", [...lists[1]]);
    paint();
    root.querySelector<HTMLElement>('[data-kind="'+kind+'"]')?.focus({ preventScroll: true });
  }
  function paint() {
    root.empty();
    const preview = root.createDiv({ cls: "fc-tool-preview" });
    const side = prefs.toolbarSide;
    const label = side === "top" ? t("settings.top") : side === "bottom" ? t("settings.bottom")
      : side === "left" ? t("settings.left") : t("settings.right");
    preview.dataset.size = prefs.toolbarSize;
    preview.createSpan({ text: t("settings.preview") + " · " + label + (side === "left" || side === "right" ? " ↓" : " →") });
    for (const id of lists[0]) toolIcon(preview.createSpan({ attr: { "aria-label": names.get(id) ?? id, "data-fc-tip": "" } }), icons.get(id));
    preview.createSpan({ cls: "fc-preview-divider" });
    for (const icon of ["fc-pen","fc-group","fc-connect"]) toolIcon(preview, icon);
    if (lists[1].length) {
      const more = preview.createEl("button", { attr: { "aria-label": t("board.more"), "aria-expanded": "false" } });
      toolIcon(more, "fc-more");
      const menu = root.createDiv({ cls: "fc-tool-preview" });
      menu.hidden = true;
      for (const id of lists[1]) {
        const entry = menu.createSpan();
        toolIcon(entry, icons.get(id));
        entry.createSpan({ text: names.get(id) });
      }
      more.onclick = () => { menu.hidden = !menu.hidden; more.setAttribute("aria-expanded", String(!menu.hidden)); };
    }
    const columns = root.createDiv({ cls: "fc-tool-columns" });
    lists.forEach((list, a) => {
      const lane = columns.createDiv({ cls: "fc-tool-list" });
      const title = a ? t("settings.hidden") : t("settings.shown");
      lane.createEl("strong", { text: title + " · " + list.length });
      if (!list.length) lane.createEl("p", { text: t("settings.drop") });
      const other = 1-a;
      let at = list.length;
      const clear = () => columns.querySelectorAll("[data-edge]").forEach(el => el.removeAttribute("data-edge"));
      lane.ondragover = event => {
        if (!drag) return;
        event.preventDefault();
        clear();
        const rows = Array.from(lane.querySelectorAll<HTMLElement>(".fc-tool-entry"));
        at = rows.findIndex(el => event.clientY < el.getBoundingClientRect().top + el.offsetHeight / 2);
        if (at < 0) at = list.length;
        const marker = rows[at] ?? rows.at(-1) ?? lane;
        marker.dataset.edge = rows[at] ? "before" : "after";
      };
      lane.ondrop = event => {
        event.preventDefault();
        if (!drag) return;
        const [from, i] = drag;
        drag = undefined;
        clear();
        move(from, i, a, at - Number(from === a && i < at));
      };
      list.forEach((id,i) => {
        const entry = lane.createDiv({ cls: "fc-tool-entry", attr: { draggable: "true" } });
        entry.createSpan({ text: "⠿", attr: { "aria-hidden": "true" } });
        toolIcon(entry, icons.get(id));
        const label = names.get(id) ?? id;
        entry.createSpan({ cls: "fc-entry-name", text: label });
        for (const d of [-1,1]) {
          const name = d < 0 ? t("settings.moveUp") : t("settings.moveDown");
          const button = entry.createEl("button", { text: d < 0 ? "↑" : "↓", attr: { "aria-label": name + " " + label } });
          button.disabled = !list[i+d];
          button.onclick = () => move(a,i,a,i+d);
        }
        const text = a ? t("card.show") : t("settings.collapse");
        const toggle = entry.createEl("button", { cls: "fc-settings-tool", text, attr: { "data-kind": id, "aria-label": text + " " + label, "data-fc-tip": "off" } });
        toggle.onclick = () => move(a,i,other,lists[other].length);
        entry.onkeydown = e => {
          if (!e.altKey || !e.key.startsWith("Arrow")) return;
          e.preventDefault();
          if (e.key === "ArrowUp" || e.key === "ArrowDown") move(a,i,a,i+(e.key === "ArrowUp" ? -1 : 1));
          else if ((e.key === "ArrowLeft") === Boolean(a)) move(a,i,other,lists[other].length);
        };
        entry.ondragstart = e => { drag = [a,i]; e.dataTransfer?.setData("text/plain",id); };
        entry.ondragend = () => { drag = undefined; clear(); };
      });
    });
    root.createEl("button", { text: t("settings.restoreTools") }).onclick = () => {
      prefs.toolOrder = [];
      plugin.setPreference("hiddenTools", null);
      renderTools(root, plugin);
    };
  }
  paint();
}
