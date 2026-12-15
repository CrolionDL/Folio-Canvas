import { t } from "../i18n/index.ts";
import { optionStrip } from "../ui/controls.ts";
import { surfaceColors } from "../ui/color-controls.ts";
import { MAP_LAYOUTS, MAP_THEMES } from "../cards/mindmap/model.ts";
import { mapExample, MAP_THEME_NAMES } from "../cards/mindmap/view.ts";
import { attachments, defaultLanes, limits, type Initial } from "../cards/initial.ts";
import type { CardStyle, DefaultKind } from "../cards/defaults.ts";
import type { PreviewState } from "./initial-preview.ts";

type Save = (patch: CardStyle, redraw?: boolean) => void;
export function initialSettings(panel: HTMLElement, kind: DefaultKind, style: CardStyle, theme: boolean,
  state: PreviewState, save: Save, render: () => void) {
  const v: Initial = { ...style.initial };
  const update = (patch: Initial, redraw = false) => {
    Object.assign(v, patch);
    save({ initial: { ...v } }, redraw);
  };
  const help = (text: string) => panel.createEl("p", { cls: "fc-initial-help", text });
  const choose = <V extends string|boolean>(field: string, title: string, value: V, entries: [V,string][], fn: (val:V)=>void) =>
    optionStrip<V>(panel,{ field, title, value, wrap: true,
      options: entries.map(([value,label]) => ({value,label,text:label})), onChange: fn });
  const toggle = (key: keyof Initial, title: string, fallback: boolean) =>
    choose(key,title,Boolean(v[key] ?? fallback),[[true,t("settings.on")],[false,t("settings.off")]],value => update({[key]:value}));
  const numeric = (key: "rows"|"columns"|"branches"|"width"|"height"|"columnWidth"|"fontSize", title: string,
    min: number, max: number, fallback?: number, parent = panel) => {
    const label = parent.createEl("label",{cls:"fc-initial-number"});
    label.createSpan({text:title});
    const input = label.createEl("input",{type:"number",attr:{min:String(min),max:String(max),"data-number":key,"aria-label":title}});
    const current = key === "fontSize" ? style.fontSize : v[key];
    input.value = String(current ?? fallback ?? "");
    input.placeholder = t("defaults.auto");
    input.onchange = () => {
      const value = input.value === "" ? fallback : Math.min(max,Math.max(min,Math.round(input.valueAsNumber)));
      input.value = String(value ?? "");
      if (key === "fontSize") save({fontSize:value});
      else update({[key]:value});
      if (key === "rows" || key === "columns") markGrid();
    };
  };
  const dimensions = () => {
    const line = panel.createDiv({cls:"fc-initial-numbers"});
    numeric("width",kind === "image" ? t("defaults.maxWidth") : t("defaults.width"),100,2400,undefined,line);
    if (kind !== "file" || !v.autoHeight || v.noteView === "title") numeric("height",kind === "image" ? t("defaults.maxHeight") : t("defaults.height"),60,1800,undefined,line);
  };
  function markGrid() {
    for (const cell of panel.querySelectorAll<HTMLElement>(".fc-matrix button")) {
      cell.classList.toggle("is-filled",Number(cell.dataset.row) <= (v.rows ?? 2) && Number(cell.dataset.col) <= (v.columns ?? 2));
    }
  }
  if (kind === "mindmap") {
    const layout = v.layout ?? "right";
    const palette = v.theme ?? "classic";
    if (theme) {
      const names = MAP_THEME_NAMES();
      optionStrip(panel,{title:t("board.theme"),field:"mapTheme",value:palette,wrap:true,tiles:true,
        options: MAP_THEMES.map((value,i) => ({value,label:names[i],text:names[i],art: el => mapExample(el,layout,value)})),
        onChange: value => update({theme:value})});
      choose<NonNullable<Initial["size"]>>("mapSize",t("card.size"),v.size ?? "normal",
        [["compact",t("card.compact")],["normal",t("card.normal")],["large",t("card.large")]],size => update({size}));
    } else {
      optionStrip(panel,{title:t("card.layout"),field:"mapLayout",value:layout,tiles:true,wrap:true,
        options:MAP_LAYOUTS().map(([value,label]) => ({value,label,text:label,art: el => mapExample(el,value,palette)})),
        onChange: value => update({layout:value})});
      numeric("branches",t("defaults.branches"),0,limits.branches,0);
      toggle("align",t("defaults.equal"),false);
      help(t("defaults.mapHelp"));
    }
  } else if (kind === "table") {
    if (theme) {
      numeric("fontSize",t("card.fontSize"),10,64,13);
      choose<NonNullable<Initial["alignment"]>>("tableAlign",t("defaults.align"),v.alignment ?? "left",
        [["left",t("card.alignLeft")],["center",t("card.center")],["right",t("card.alignRight")]],alignment => update({alignment}));
      for (const key of ["header","body"] as const) surfaceColors(panel,key === "header" ? t("defaults.header") : t("defaults.body"),
        v[key],value => update({[key]:value || undefined}));
    } else {
      const box = panel.createDiv({ cls:"fc-grid-config" });
      const grid = box.createDiv({cls:"fc-matrix",attr:{"aria-label":t("defaults.matrix"),role:"group"}});
      for (let row=1; row<=7; row++) for (let col=1; col<=8; col++) {
        const cell = grid.createEl("button",{attr:{"data-row":String(row),"data-col":String(col),"aria-label":row+" × "+col}});
        cell.disabled = row === 1;
        cell.onclick = () => update({rows:row,columns:col},true);
        cell.onpointerenter = () => {
          for (const item of grid.querySelectorAll<HTMLElement>("button"))
            item.classList.toggle("is-filled",Number(item.dataset.row) <= row && Number(item.dataset.col) <= col);
        };
      }
      grid.onpointerleave = markGrid;
      markGrid();
      const fields = box.createDiv({cls:"fc-grid-values"});
      numeric("rows",t("defaults.rows"),2,limits.rows,2,fields);
      numeric("columns",t("defaults.columns"),1,limits.columns,2,fields);
      numeric("columnWidth",t("defaults.cellWidth"),56,640,undefined,fields);
      help(t("defaults.tableHelp"));
    }
  } else if (kind === "kanban") {
    const lanes = [...(v.lanes ?? defaultLanes())];
    const list = panel.createDiv({cls:"fc-lane-config"});
    list.createEl("strong",{text:t("defaults.lanes")+" · "+lanes.length});
    const move = (from:number,to:number) => {
      if (to < 0 || to >= lanes.length || from === to) return;
      lanes.splice(to,0,lanes.splice(from,1)[0]);
      update({lanes},true);
    };
    let dragging: number | undefined;
    lanes.forEach((name,i) => {
      const line = list.createDiv({cls:"fc-lane-row"});
      const grip = line.createSpan({text:"⠿",attr:{draggable:"true"}});
      grip.ondragstart = e => { dragging=i; e.dataTransfer?.setData("text/plain",name); };
      grip.ondragend = () => { dragging=undefined; };
      line.ondragover = e => {if(dragging!==undefined)e.preventDefault();};
      line.ondrop = e => {e.preventDefault(); if(dragging!==undefined)move(dragging,i);};
      const input = line.createEl("input",{type:"text",attr:{maxlength:"80","aria-label":t("widget.columnName")+" "+(i+1)}});
      input.value=name;
      input.onchange = () => {
        input.value = input.value.trim() || lanes[i];
        lanes[i] = input.value;
        update({lanes});
      };
      for (const d of [-1,1]) {
        const button = line.createEl("button",{text:d<0?"↑":"↓",attr:{"aria-label":d<0?t("settings.moveUp"):t("settings.moveDown")}});
        button.disabled=!lanes[i+d];
        button.onclick=()=>move(i,i+d);
      }
      const remove = line.createEl("button",{text:"×",attr:{"aria-label":t("widget.deleteColumn")}});
      remove.disabled=lanes.length===1;
      remove.onclick=()=>update({lanes:lanes.filter((_,j)=>j!==i)},true);
    });
    const add = list.createEl("button",{text:"+ "+t("widget.addColumn")});
    add.disabled=lanes.length>=limits.lanes;
    add.onclick=()=>update({lanes:[...lanes,t("widget.newColumn")+" "+(lanes.length+1)]},true);
    help(t("defaults.laneHelp"));
    numeric("columnWidth",t("defaults.laneWidth"),140,640,232);
    numeric("height",t("defaults.height"),60,1800,380);
  } else if (kind === "calendar") {
    choose<"week"|"month">("mode",t("defaults.view"),v.mode ?? "month",[["month",t("widget.month")],["week",t("widget.week")]],mode => update({mode}));
    toggle("locked",t("widget.lockNavigation"),false);
    toggle("collectTasks",t("defaults.collect"),true);
    toggle("showDone",t("defaults.completed"),true);
    help(t("defaults.current"));
  } else if (kind === "file") {
    choose<NonNullable<Initial["noteView"]>>("noteView",t("defaults.notes"),v.noteView ?? "both",
      [["both",t("defaults.both")],["title",t("defaults.title")],["body",t("defaults.text")]],noteView=>update({noteView},true));
    if (v.noteView !== "title") choose("autoHeight",t("defaults.autoHeight"),v.autoHeight ?? false,
      [[true,t("settings.on")],[false,t("settings.off")]],autoHeight=>update({autoHeight},true));
    choose("newTab",t("defaults.open"),v.newTab ?? false,[[false,t("defaults.same")],[true,t("defaults.tab")]],newTab=>update({newTab}));
    dimensions();
  } else if (kind === "image") {
    choose("imageFrame",t("card.fileName"),String(v.showName ?? "auto"),
      [["auto",t("defaults.asIs")],["false",t("defaults.bare")],["true",t("defaults.framed")]],
      value=>update({showName:value==="auto"?undefined:value==="true"}));
    choose("lockRatio",t("card.aspectRatio"),v.lockRatio ?? true,[[true,t("card.locked")],[false,t("card.free")]],lockRatio=>update({lockRatio}));
    toggle("captionArea",t("defaults.caption"),false);
    dimensions();
    help(t("defaults.imageHelp"));
  } else if (kind === "attachment") {
    const names = ["PDF","Base",t("card.video"),t("defaults.audio"),t("settings.other")];
    choose("attachment",t("defaults.fileKind"),state.attachment,attachments.map((id,i)=>[id,names[i]]),value=>{state.attachment=value;render();});
    const type = state.attachment;
    choose("embed",t("defaults.display"),v.attachmentViews?.[type] ?? true,
      [[true,type==="other"?t("defaults.showPath"):t("defaults.embed")],[false,t("defaults.fileOnly")]],
      value=>update({attachmentViews:{...v.attachmentViews,[type]:value}}));
    dimensions();
    help(t("defaults.attachmentHelp"));
  } else if (kind === "link") {
    choose("showDomain",t("defaults.domain"),v.showDomain ?? true,[[true,t("settings.on")],[false,t("settings.off")]],showDomain=>update({showDomain},true));
    choose("showTitle",t("defaults.showTitle"),v.showTitle ?? true,[[true,t("settings.on")],[false,t("settings.off")]],showTitle=>update({showTitle},true));
    if (v.showTitle !== false || v.showDomain !== false)
      choose<NonNullable<Initial["address"]>>("address",t("defaults.address"),v.address ?? "path",
        [["full",t("defaults.full")],["path",t("defaults.path")],["none",t("card.hide")]],address=>update({address}));
    dimensions();
    help(t("defaults.linkHelp"));
  }
}
