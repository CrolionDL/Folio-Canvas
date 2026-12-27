"use strict";

const { execFileSync } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");
const root = process.argv[2];
if (!root || !path.isAbsolute(root) || path.basename(root) !== "FolioCanvas-TestVault")
  throw Error("Supply the absolute path to FolioCanvas-TestVault.");

async function exercise(expectedVault, widgets, scoped) {
  if (app.vault.adapter.getBasePath() !== expectedVault) throw Error("Unexpected test vault");
  const plugin = app.plugins.plugins["folio-canvas"];
  const previous = app.workspace.activeLeaf;
  const prefix = "工程/Folio-Tools-" + crypto.randomUUID().slice(0, 8);
  const files = new Set();
  const attachments = new Set();
  const leaves = new Set();
  const report = [];
  const pause = ms => new Promise(r => setTimeout(r, ms));
  const check = (ok, message) => { if (!ok) throw Error(message); };
  async function run(id, work) {
    // Avoid changing settings, creating folders, or using configured attachment paths.
    if (scoped && /^(G3|G4|G8|G11|G12) /.test(id)) return;
    // A check that hangs fails on its own instead of stalling the run.
    const start = performance.now();
    try {
      await Promise.race([work(), new Promise((_, no) => setTimeout(() => no(Error("timed out after 25 s")), 25000))]);
      report.push({ id, passed: true, ms: Math.round(performance.now() - start) });
    }
    catch (e) { report.push({ id, passed: false, error: String(e.message), ms: Math.round(performance.now() - start) }); }
  }
  async function file(suffix, raw) {
    const f = await app.vault.create(prefix + "-" + suffix, raw);
    files.add(f);
    return f;
  }
  async function open(f) {
    await plugin.openBoard(f);
    const v = plugin.views().find(v => v.file === f);
    leaves.add(v.leaf);
    await pause(60);
    return v;
  }
  async function canvas(name, data) {
    return open(await file(name + ".canvas", JSON.stringify(data)));
  }
  const note = (id, x, y) => ({ id,x,y,type:"text",text:id,width:150,height:85,folio:{kind:"note"} });
  function tool(view, label) {
    const button = [...view.contentEl.querySelectorAll(".fc-context-tools button")]
      .find(el => el.getAttribute("aria-label") === label && !el.disabled);
    check(button, "missing tool " + label);
    button.click();
  }
  function choice(popup, text) {
    const button = [...popup.querySelectorAll("button")].find(el =>
      el.getAttribute("aria-label") === text || el.textContent.trim() === text);
    check(button, "missing choice " + text);
    button.click();
  }
  const panel = v => v.contentEl.querySelector(".folio-card-popover");
  const frame = (v,id) => v.contentEl.querySelector('.fc-frame[data-id="' + id + '"]');
  function checkIcons(v,labels) {
    for(const label of labels) {
      const svg=v.contentEl.querySelector('.fc-context-tools button[aria-label="'+label+'"] svg.fc-icon');
      check(svg,"missing Folio icon "+label);
      const {y,height}=svg.getBBox(), box=svg.getBoundingClientRect();
      check(box.width===18 && box.height===18 && Math.abs(y-3.5)<.001 && Math.abs(height-17)<.001 &&
        getComputedStyle(svg).strokeWidth==="1.5px",label+" icon "+[box.width,box.height,y,height,getComputedStyle(svg).strokeWidth]);
    }
  }
  try {
    await run("C2c container typography reaches the description, table and all text cards", async()=>{
      const nodes=[
        {id:"col",type:"group",label:"Title",x:0,y:0,width:294,height:540,folio:{kind:"column",description:"Body",descriptionHeight:44}},
        ...["table","text","sticky","note"].map((kind,i)=>({...note(kind,12,100+106*i),width:270,height:94,
          text: i ? "Text "+i : "| A | B |\n| --- | --- |\n| 1 | 2 |",folio:{kind,foreign:i}})),
        note("outside",320,100)
      ];
      const v=await canvas("column-style",{nodes,edges:[]});
      const f=v.file;
      v.board.select(["col"]);tool(v,"字体与文字颜色");
      choice(panel(v).querySelector(".folio-ribbon-tabs"),"浅色");
      choice(panel(v).querySelector(".folio-ribbon-strip"),"浅色 雾蓝");
      const select=(field,value)=>panel(v).querySelector('[data-appearance-field="'+field+'"] [data-value="'+value+'"]').click();
      select("fontFamily","serif");select("fontSize","20");
      await pause(220);await v.flush();
      const saved=JSON.parse(await app.vault.read(v.file)).nodes;
      const verify=view=>{
        for(const [id,selector] of [["col",".folio-group-label"],["col",".folio-column-text p"],["table",".fc-table-value"],
          ["text",".folio-card-body"],["sticky",".folio-card-body"],["note",".folio-card-rendered p"]]){
          const el=frame(view,id).querySelector(selector);
          check(el,"missing "+id+selector);
          const css=getComputedStyle(el);
          check(css.color==="rgb(53, 86, 111)" && css.fontFamily.includes("Georgia") && css.fontSize==="20px",
            id+selector+" got "+[css.color,css.fontFamily,css.fontSize]);
        }
      };
      verify(v);
      check(saved.slice(1,5).every((n,i)=>n.folio.foreign===i && n.folio.fontColor==="#35566F" && n.folio.fontFamily==="serif" && n.folio.fontSize===20)
        && JSON.stringify(saved[5])===JSON.stringify(nodes[5]),"wrong scope or lost extension");
      v.leaf.detach();leaves.delete(v.leaf);
      const reopened=await open(f);await pause(100);verify(reopened);
    });
    await run("C2d calendar and appearance icons share optical bounds",async()=>{
      const v=await open(await file("icon-check.canvas",widgets));
      v.board.select(["cal"]);
      checkIcons(v,["回到今天","切换为周视图","锁定翻页"]);
      tool(v,"切换为周视图");tool(v,"锁定翻页");
      checkIcons(v,["回到今天","切换为月视图","解除锁定"]);
      v.board.select(["todo"]);
      checkIcons(v,["字体与文字颜色","卡片颜色","边框"]);
    });
    await run("B4 document release and external reload cancel a live drag",async()=>{
      const v=await canvas("drag",{nodes:[note("a",20,20)],edges:[]});
      const coords=()=>{const r=frame(v,"a").getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2];};
      const send=(target,type,at)=>target.dispatchEvent(new PointerEvent(type,{bubbles:true,cancelable:true,pointerId:26,pointerType:"mouse",button:0,buttons:type==="pointerup"?0:1,clientX:at[0],clientY:at[1]}));
      let at=coords();
      send(frame(v,"a"),"pointerdown",at);
      send(document,"pointermove",[at[0]+12,at[1]+7]);
      send(document,"pointerup",[at[0]+12,at[1]+7]);
      const node=()=>v.board.nodes.find(n=>n.id==="a");
      const after=[node().x,node().y];check(after[0]!==20,"release did not commit drag");
      send(document,"pointermove",[at[0]+500,at[1]+400]);
      check(node().x===after[0] && node().y===after[1],"document release left active drag");
      await v.flush();
      const beforeBoard=v.board;at=coords();
      send(frame(v,"a"),"pointerdown",at);
      send(document,"pointermove",[at[0]+19,at[1]+5]);
      const raw=JSON.parse(await app.vault.read(v.file));raw.external="release";
      await app.vault.modify(v.file,JSON.stringify(raw));
      for(let i=0;i<40 && v.board===beforeBoard;i++)await pause(30);
      check(v.board!==beforeBoard,"external refresh did not replace board");
      send(document,"pointermove",[at[0]+450,at[1]+450]);
      send(document,"pointerup",[at[0]+450,at[1]+450]);
      await v.flush();
      check(node().x===after[0] && node().y===after[1],"reload retained drag coordinates");
    });
    await run("C4 unchanged nearby card and mind-map geometry survive two reopens",async()=>{
      const g={id:"group",type:"group",x:0,y:0,width:330,height:230,label:"项目"};
      const m={...note("map",30,70),folio:{kind:"mindmap",ox:50,oy:30,mm:{layout:"right",root:{id:"root",text:"研究",children:[{id:"child",text:"非常长的子主题",children:[]}]}}}};
      const near=note("near",333,90);
      const raw=JSON.stringify({nodes:[g,m,near],edges:[]});
      const f=await file("reload.canvas",raw);
      for(let i=0;i<2;i++){
        const v=await open(f);await pause(1250);await v.flush();
        check(await app.vault.read(f)===raw,"layout rewrote nodes after reopen");
        check(v.board.expanded(new Set(["group"])).has("map") && !v.board.expanded(new Set(["group"])).has("near"),"group adopted neighbour");
        leaves.delete(v.leaf);v.leaf.detach();await pause(35);
      }
    });
    await run("C5 pointer hit prioritizes card, column, then outer group",async()=>{
      const g={id:"g",type:"group",x:0,y:0,width:540,height:350,label:"组"};
      const c={...g,id:"c",x:75,y:60,width:315,height:255,label:"列",folio:{kind:"column"}};
      const v=await canvas("hit",{nodes:[g,c,note("n",110,145)],edges:[]});
      const hit=(id,fx,fy)=>{
        const rect=frame(v,id).getBoundingClientRect();
        const target=document.elementFromPoint(rect.left+rect.width*fx,rect.top+rect.height*fy);
        return target?.closest(".fc-frame")?.dataset.id;
      };
      check(hit("n",.5,.5)==="n" && hit("c",.5,.08)==="c" && hit("g",.04,.85)==="g","overlapping card hit order");
      const members=v.board.expanded(new Set(["c"]));
      check(members.has("n") && !members.has("g"),"column would move its parent");
    });
    await run("C1/C2 card controls write to existing legacy fields", async () => {
      const v = await canvas("appearance", {nodes:[note("n",0,0)], edges:[]});
      v.board.select(["n"]);
      tool(v,"边框");
      const border = panel(v).querySelector('[data-appearance-field="border"]');
      border.querySelector('[data-value="dashed"]').click();
      const drawing = frame(v,"n").querySelector(".folio-card-frame rect");
      const screenWidth = Number.parseFloat(getComputedStyle(drawing).strokeWidth) * v.board.camera.z;
      check(drawing.hasAttribute("stroke-dasharray") && Math.abs(screenWidth - 1) < .01,"non-scaling dashed border");
      tool(v,"卡片颜色"); choice(panel(v).querySelector(".folio-ribbon-tabs"),"经典");
      choice(panel(v).querySelector(".folio-ribbon-strip"),"石墨灰");
      check(v.board.nodes[0].color.toLowerCase()==="#595959","graphite token");
      tool(v,"字体与文字颜色");
      const font = panel(v).querySelector('[data-appearance-field="fontFamily"]');
      font.querySelector('[data-value="serif"]').click();
      await v.flush(); check(JSON.parse(await app.vault.read(v.file)).nodes[0].folio.fontFamily==="serif","serif writeback");
    });
    await run("C2a style ribbon preview, three tools, independent colour roles and reopen", async () => {
      const legacy = { ...note("legacy",260,0),color:"#9D2933" };
      const raw = JSON.stringify({nodes:[{...note("p",0,0),color:"3",folio:{kind:"note",palette:"classic",future:"sentinel"}},legacy],edges:[]});
      const f = await file("ribbons.canvas", raw);
      const v = await open(f);
      const card = (view,id="p")=>frame(view,id).querySelector(".folio-card");
      const fill = (view,id)=>getComputedStyle(card(view,id)).backgroundColor;
      const old = fill(v,"legacy"), original = fill(v);
      v.board.select(["p"]);
      const labels = ["字体与文字颜色","卡片颜色","边框"];
      const buttons = labels.map(label => v.contentEl.querySelector('.fc-context-tools button[aria-label="'+label+'"]'));
      check(buttons.every(b=>b?.querySelector(".fc-tool-icon svg.fc-icon") && b.classList.contains("is-compact")) &&
        buttons[0].nextElementSibling===buttons[1] && buttons[1].nextElementSibling===buttons[2], "style tools must be adjacent compact Folio icons");
      const group = name => choice(panel(v).querySelector(".folio-ribbon-tabs"),name);
      const pick = name => choice(panel(v).querySelector(".folio-ribbon-strip"),name);
      tool(v,labels[1]);group("传统");
      const chip=panel(v).querySelector('.folio-ribbon-strip [aria-label="传统 胭脂"]');
      check(chip.offsetHeight>=60 && getComputedStyle(chip).backgroundColor==="rgb(157, 41, 51)","host button styles covered the bookmark");
      chip.dispatchEvent(new PointerEvent("pointerenter"));
      check(fill(v)==="rgb(157, 41, 51)","hover did not preview on card");
      panel(v).dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true,cancelable:true}));
      await v.flush();
      check(fill(v)===original && (await app.vault.read(f))===raw,"preview persisted or did not revert");
      tool(v,labels[1]);group("传统");pick("传统 胭脂");
      check(fill(v)==="rgb(157, 41, 51)" && fill(v,"legacy")===old && old!==fill(v),"hex legacy rendering changed");
      tool(v,labels[0]);group("浅色");pick("浅色 雾蓝");
      panel(v).querySelector('[data-appearance-field="fontFamily"] [data-value="serif"]').click();
      tool(v,labels[2]);group("浅色");pick("浅色 水青");
      panel(v).querySelector('[data-appearance-field="border"] [data-value="dashed"]').click();
      await v.flush();
      const saved=JSON.parse(await app.vault.read(f)).nodes[0];
      check(saved.color==="#9D2933" && saved.folio.palette==="folio-v1" &&
        saved.folio.future==="sentinel" && saved.folio.fontColor && saved.folio.borderColor && saved.folio.border==="dashed" &&
        saved.folio.fontFamily==="serif","missing independent styles: "+JSON.stringify(saved));
      v.leaf.detach();leaves.delete(v.leaf);
      const reopened=await open(f);
      check(fill(reopened)==="rgb(157, 41, 51)" && fill(reopened,"legacy")===old &&
        card(reopened).querySelector("rect[stroke-dasharray]") && getComputedStyle(card(reopened)).fontFamily.includes("Georgia"),"reopened appearance");
      reopened.board.select(["p"]);tool(reopened,labels[1]);
      panel(reopened).querySelector(".folio-ribbon-reset").click();
      await reopened.flush();
      const reset=JSON.parse(await app.vault.read(f)).nodes[0];
      check(!reset.color && !reset.folio.palette && reset.folio.fontColor===saved.folio.fontColor &&
        reset.folio.borderColor===saved.folio.borderColor, "reset affected unrelated fields");
    });
    await run("C2b CodeMirror selection colours, cancel preview, save and render", async()=>{
      const v=await canvas("ink",{nodes:[{...note("i",0,0),text:"before focus after",width:310,height:160}],edges:[]});
      v.board.select(["i"]);v.board.items.get("i").ctrl.edit();await pause(140);
      const cm=app.workspace.activeEditor?.editor?.cm;
      check(cm,"missing CodeMirror");cm.dispatch({selection:{anchor:7,head:12}});await pause(90);
      const openInk=label=>{choice(v.contentEl.querySelector(".folio-author-tools"),label);check(panel(v),"no selection palette");choice(panel(v).querySelector(".folio-ribbon-tabs"),"浅色");};
      openInk("选区字色");
      const escape=new KeyboardEvent("keydown",{key:"Escape",bubbles:true,cancelable:true});
      cm.contentDOM.dispatchEvent(escape);
      check(!panel(v) && cm.contentDOM.isConnected && cm.state.doc.toString()==="before focus after","Escape lost text editor");
      openInk("选区字色");choice(panel(v).querySelector(".folio-ribbon-strip"),"浅色 雾蓝");
      await pause(65);
      openInk("选区高亮");choice(panel(v).querySelector(".folio-ribbon-strip"),"浅色 暖沙");
      await pause(65);
      check(cm.state.sliceDoc(cm.state.selection.main.from,cm.state.selection.main.to)==="focus","ink lost range");
      cm.contentDOM.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",metaKey:true,bubbles:true,cancelable:true}));
      await pause(150);await v.flush();
      const n=JSON.parse(await app.vault.read(v.file)).nodes[0];
      const span=frame(v,"i").querySelector(".folio-card-rendered span[style]");
      check(!n.folio.fontColor && span?.textContent==="focus" && span.style.color && span.style.backgroundColor,
        "inline styles not rendered: "+n.text+" / "+frame(v,"i").querySelector(".folio-card-rendered")?.innerHTML);
    });
    await run("C3 group refit after content edit and member deletion",async()=>{
      const v=await canvas("group",{nodes:[note("a",20,20),note("b",220,70)],edges:[]});
      v.board.select(["a","b"]);tool(v,"群组");
      const group=()=>v.board.nodes.find(n=>n.type==="group");
      check(group().width===398 && group().x===-4,"group initial 24-unit padding");
      v.board.patch("b",{width:105});
      check(group().width===353,"group did not refit");
      for(const id of ["a","b"]){v.board.select([id]);tool(v,"删除卡片");}
      check(group().width<=200 && group().height<=100,"empty group cap");
    });
    await run("C7 copy group and cut only its frame",async()=>{
      const v=await canvas("copy",{nodes:[note("a",20,20),note("b",220,70)],edges:[{id:"e",fromNode:"a",toNode:"b"}]});
      v.board.select(["a","b"]);tool(v,"群组");tool(v,"建副本");
      check(v.board.nodes.length===6 && v.board.data.edges.length===2,"group contents and internal edge");
      const cloned=v.board.nodes.find(n=>n.type==="group"&&v.board.selected.has(n.id)) || v.board.nodes.filter(n=>n.type==="group").at(-1);
      v.board.select([cloned.id]);
      v.board.stage.dispatchEvent(new ClipboardEvent("cut",{clipboardData:new DataTransfer(),bubbles:true,cancelable:true}));
      check(v.board.nodes.length===5 && v.board.nodes.filter(n=>n.type==="text").length===4,"cut removed implicit members");
    });
    await run("D1 edge width, light token and classic token",async()=>{
      const v=await canvas("edges",{nodes:[note("a",0,0),note("b",400,10)],edges:[{id:"line",fromNode:"a",toNode:"b"}]});
      v.board.select([],"line");
      // The style panel stays open while choices are made; open it only when it is closed.
      const menu=()=>{if(!v.contentEl.querySelector(".fc-tool-popover"))tool(v,"线条样式");return v.contentEl.querySelector(".fc-tool-popover");};
      for(const width of [1,2,3,4,6]){
        choice(menu(),width+" px");
        check(v.board.data.edges[0].folio.width===width,"width "+width);
      }
      choice(menu(),"雾蓝");
      check(v.board.data.edges[0].color==="3" && v.board.data.edges[0].folio.palette==="light","light edge");
      choice(menu(),"黄");
      await v.flush();const edge=JSON.parse(await app.vault.read(v.file)).edges[0];
      check(edge.color==="3" && edge.folio.palette===undefined,"classic edge");
    });
    await run("F2 opaque topic on differently colored groups",async()=>{
      const map={...note("map",20,60),width:280,height:120,folio:{kind:"mindmap",ox:65,oy:35,mm:{layout:"right",root:{id:"topic",text:"根",style:{fill:"#6B8CF7",fillOpacity:1},children:[]}}}};
      const v=await canvas("map",{nodes:[{id:"g",type:"group",x:0,y:0,width:350,height:200,label:"群组"},map],edges:[]});
      for(const color of ["#F2F3F5","#FF0000"]){
        v.board.patch("g",{color});
        const topic=frame(v,"map").querySelector('[data-topic-id="topic"]');
        check(getComputedStyle(topic).backgroundColor==="rgb(107, 140, 247)","opaque topic fill");
        check(getComputedStyle(frame(v,"map").querySelector(".folio-card-mindmap")).backgroundColor==="rgba(0, 0, 0, 0)","map background transparency");
      }
    });
    await run("G3 pasted image is stored as a vault attachment card",async()=>{
      const v=await canvas("attach",{nodes:[],edges:[]});
      const sheet=document.createElement("canvas");sheet.width=120;sheet.height=60;
      const blob=await new Promise(r=>sheet.toBlob(r,"image/png"));
      const data=new DataTransfer();data.items.add(new File([blob],"image.png",{type:"image/png"}));
      const paste=new ClipboardEvent("paste",{clipboardData:data,bubbles:true,cancelable:true});
      v.contentEl.querySelector(".fc-stage").dispatchEvent(paste);
      check(paste.defaultPrevented,"paste not handled");
      let node;for(let i=0;i<60&&!(node=v.board.nodes[0]);i++)await pause(50);
      check(node,"no card for pasted image");
      const saved=app.vault.getAbstractFileByPath(node.file);if(saved)attachments.add(saved);
      check(saved&&/^Pasted image \d{14}\.png$/.test(saved.name),"attachment not stored: "+node.file);
      check(node.type==="file"&&node.width===120&&node.height===60,"card did not take the image size");
      check((await app.vault.readBinary(saved)).byteLength===blob.size,"attachment bytes differ");
      check(node.folio?.showName===false&&v.contentEl.querySelector('.folio-card[data-image="bare"] img.folio-file-preview'),"pasted picture is not shown bare");
      v.board.select([node.id]);await pause(60);
      tool(v,"图片");
      v.contentEl.querySelector('.folio-card-popover [data-appearance-field="radius"] [data-value="14"]').click();
      v.contentEl.querySelector('.folio-card-popover [data-appearance-field="imageSize"] [data-value="0.5"]').click();
      for(let i=0;i<60&&v.board.nodes[0].width!==60;i++)await pause(50);
      check(v.board.nodes[0].folio.radius===14&&v.board.nodes[0].width===60&&v.board.nodes[0].height===30,"picture panel did not apply: "+JSON.stringify([v.board.nodes[0].folio,v.board.nodes[0].width,v.contentEl.querySelector('.folio-file-preview')?.naturalWidth,v.contentEl.querySelector('.folio-file-preview')?.complete,!!v.contentEl.querySelector('.folio-card-popover')]));
      await v.flush();const written=JSON.parse(await app.vault.read(v.file)).nodes[0];
      check(written.file===saved.path&&written.folio.radius===14&&written.width===60,"card not written");
    });
    await run("G4 grid preferences are shared by views and saved with the plugin",async()=>{
      const saved={...plugin.settings};
      const a=await canvas("grid-a",{nodes:[note("a",3,7)],edges:[]});
      const b=await canvas("grid-b",{nodes:[],edges:[]});
      try{
        const button=[...a.contentEl.querySelectorAll(".fc-view-tools button")].find(x=>x.getAttribute("aria-label")==="背景");
        check(button,"no grid tool");button.click();await pause(30);
        a.contentEl.querySelector('.fc-tool-popover [data-appearance-field="grid"] [data-value="lines"]').click();
        a.contentEl.querySelector('.fc-tool-popover [data-appearance-field="snap"] [data-value="true"]').click();
        a.contentEl.querySelector('.fc-tool-popover [data-appearance-field="background"] [data-value="paper"]').click();
        const stage=v=>v.contentEl.querySelector(".fc-stage");
        check(stage(b).dataset.background==="paper","background not shared across views");
        check(stage(a).dataset.grid==="lines"&&stage(b).dataset.grid==="lines","grid not shared across views");
        await pause(200);
        const data=await plugin.loadData();
        check(data?.grid==="lines"&&data?.snap===true&&data?.background==="paper","preferences not saved: "+JSON.stringify(data));
      }finally{
        Object.assign(plugin.settings,saved);await plugin.saveData(plugin.settings);
        for(const v of plugin.views())v.board?.paintGrid();
      }
    });
    await run("G5 mind-map boundary and summary are saved and redrawn after reopening",async()=>{
      const map={id:"map",type:"text",x:0,y:0,width:420,height:220,text:"根",folio:{kind:"mindmap",ox:70,oy:110,mm:{layout:"right",theme:"classic",
        root:{id:"r",text:"根",children:[{id:"a",text:"甲",children:[]},{id:"b",text:"乙",children:[]}]}}}};
      const v=await canvas("extras",{nodes:[map],edges:[]});
      const panel=async(id)=>{
        v.board.select(["map"]);await pause(40);
        v.contentEl.querySelector('[data-topic-id="'+id+'"] .folio-map-topic-text').click();await pause(40);
        tool(v,"主题操作");await pause(40);
        return v.contentEl.querySelector('.folio-card-popover[data-tool="topic"]');
      };
      (await panel("a")).querySelector('[data-appearance-field="mapExtra"] [data-value="boundary"]').click();await pause(40);
      (await panel("a")).querySelector('[data-appearance-field="boundarySpan"] [data-value="grow-end"]').click();await pause(40);
      (await panel("b")).querySelector('[data-appearance-field="mapExtra"] [data-value="summary"]').click();await pause(40);
      const editor=v.contentEl.querySelector(".folio-card-editor");check(editor,"summary editor did not open");
      editor.value="小结";editor.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",metaKey:true,bubbles:true}));await pause(60);
      if(v.contentEl.querySelector(".folio-card-editor"))v.board.finishEditors?.();
      await v.flush();
      const saved=JSON.parse(await app.vault.read(v.file)).nodes[0].folio.mm;
      check(saved.boundaries?.[0]?.from==="a"&&saved.boundaries[0].to==="b","boundary not saved: "+JSON.stringify(saved.boundaries));
      check(saved.summaries?.[0]?.from==="b"&&saved.summaries[0].topic.text==="小结","summary not saved: "+JSON.stringify(saved.summaries));
      const leaf=v.leaf;await leaf.view.flush?.();leaf.detach();leaves.delete(leaf);
      const again=await open(v.file);
      check(again.contentEl.querySelector("rect.folio-map-boundary")&&again.contentEl.querySelector('.folio-map-topic[data-summary="true"]'),"boundary or summary not redrawn");
    });
    await run("G6 swatch random colour and copy, and the table cell bar, in the host",async()=>{
      const swatch={id:"s",type:"text",x:0,y:0,width:168,height:168,text:"### 🎨 #4C8DAE\n群青",folio:{kind:"swatch",color:"#4C8DAE"}};
      const table={id:"t",type:"text",x:220,y:0,width:280,height:120,text:"| 列一 | 列二 |\n| --- | --- |\n| 甲 | 乙 |",folio:{kind:"table"}};
      const v=await canvas("swatch",{nodes:[swatch,table],edges:[]});
      v.board.select(["s"]);await pause(40);
      tool(v,"随机颜色");await pause(60);
      let data=JSON.parse(await (await v.flush(),app.vault.read(v.file)));
      const s=data.nodes.find(n=>n.id==="s");
      check(s.folio.color!=="#4C8DAE"&&!("name" in s.folio)&&s.text.startsWith("### 🎨 "+s.folio.color+"\n"),"random colour not saved in the swatch text format: "+s.text);
      // Copy goes through the host clipboard API; stubbed so the run leaves the user's clipboard alone.
      const clip=navigator.clipboard,original=clip.writeText;let copied;
      clip.writeText=async(value)=>{copied=value;};
      try{tool(v,"拷贝色码");await pause(60);}finally{clip.writeText=original;}
      check(copied===s.folio.color,"copy did not hand the colour code to the clipboard: "+copied);
      v.board.select(["t"]);await pause(40);
      const cell=v.contentEl.querySelector('[data-row="1"][data-col="0"]');
      const r=cell.getBoundingClientRect(),at={bubbles:true,cancelable:true,pointerId:1,button:0,clientX:r.left+r.width/2,clientY:r.top+r.height/2};
      cell.dispatchEvent(new PointerEvent("pointerdown",at));document.dispatchEvent(new PointerEvent("pointerup",at));await pause(60);
      const bar=document.querySelector(".fc-cellbar");check(bar&&bar.offsetWidth>0,"cell bar did not show in the host");
      bar.querySelector('[aria-label="粗体"]').click();await pause(60);
      data=JSON.parse(await (await v.flush(),app.vault.read(v.file)));
      check(data.nodes.find(n=>n.id==="t").text.includes("**甲**"),"bold cell not saved");
      check(cell.isConnected?true:v.contentEl.querySelector('[data-row="1"][data-col="0"] strong'),"bold cell not rendered");
      v.board.select([]);await pause(40);
      check(!document.querySelector(".fc-cellbar"),"cell bar outlived the table selection");
    });
    await run("G7 text cards edit in Obsidian live preview and save the typed Markdown",async()=>{
      const v=await canvas("live",{nodes:[{id:"t",type:"text",x:0,y:0,width:300,height:200,text:"",folio:{kind:"text"}}],edges:[]});
      v.board.select(["t"]);await pause(40);
      v.board.items.get("t").ctrl.edit();await pause(150);
      const live=frame(v,"t").querySelector(".folio-live-editor .is-live-preview");check(live,"live preview editor did not open");
      const content=live.querySelector(".cm-content");content.focus();
      // Narrow the menu so a resting pointer cannot select a different block before Enter.
      document.execCommand("insertText",false,"/h1");await pause(100);
      check(v.contentEl.querySelector('.folio-slash-menu [aria-label="一级标题"]'),"heading command did not open in the live editor");
      content.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true,cancelable:true}));await pause(100);
      document.execCommand("insertText",false,"实时标题");await pause(150);
      const heading = () => live.querySelector(".HyperMD-header-1, .cm-header-1");
      for (let i=0; i<20 && !heading(); i++) await pause(50);
      check(heading(),"heading was not rendered while editing: "+JSON.stringify(content.textContent));
      document.execCommand("insertText",false,"\n加粗词");await pause(100);
      const cm=app.workspace.activeEditor?.editor?.cm;check(cm,"the card editor did not become the workspace's active editor");
      const end=cm.state.doc.length;cm.dispatch({selection:{anchor:end-3,head:end}});await pause(150);
      const bar=document.querySelector(".folio-author-tools");
      check(bar && !bar.hidden,"format bar did not appear over a selection in the live editor");
      bar.querySelector('button[aria-label="粗体"]').click();await pause(120);
      check(live.querySelector(".cm-strong"),"bold from the format bar was not rendered live");
      content.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",metaKey:true,bubbles:true,cancelable:true}));await pause(150);
      await v.flush();
      const saved=JSON.parse(await app.vault.read(v.file)).nodes[0];
      check(saved.text==="# 实时标题\n**加粗词**","typed Markdown not saved as typed: "+JSON.stringify(saved.text));
      check(saved.folio.markdown===true,"a text card edited live did not keep rendering Markdown");
      check(!frame(v,"t").querySelector(".folio-live-editor"),"live editor outlived editing");
      for(let i=0;i<20&&!frame(v,"t").querySelector(".folio-card-rendered h1");i++)await pause(50);
      check(frame(v,"t").querySelector(".folio-card-rendered h1"),"card did not render the heading after editing");
      check(app.workspace.activeEditor?.editMode?.containerEl?.closest?.(".folio-live-editor")==null,"workspace kept the closed card editor active");
    });
    await run("G8 settings tab saves choices and applies them to open boards",async()=>{
      const saved=JSON.parse(JSON.stringify(plugin.settings));
      const v=await canvas("settings",{nodes:[],edges:[]});
      try{
        app.setting.open();app.setting.openTabById("folio-canvas");await pause(150);
        const tab=app.setting.activeTab;check(tab?.id==="folio-canvas","Folio settings tab is not registered");
        const pane=tab.containerEl;
        const pick=(field,value)=>{const b=pane.querySelector('[data-appearance-field="'+field+'"] [data-value="'+value+'"]');check(b,"no "+field+" choice "+value);b.click();};
        pick("doubleClick","note");pick("blankDrag","pan");pick("gridSize","32");
        pane.querySelector('.fc-settings-tool[data-kind="calendar"]').click();await pause(150);
        const data=await plugin.loadData();
        check(data.doubleClick==="note"&&data.blankDrag==="pan"&&data.gridSize===32&&data.hiddenTools.includes("calendar"),"settings were not saved: "+JSON.stringify(data));
        check(v.board.stage.dataset.blankDrag==="pan","open board did not take the blank-drag setting");
        const hiddenTool=v.contentEl.querySelector('.fc-tools-create button[aria-label="日历"]');check(hiddenTool?.hidden,"open board still shows a hidden tool");
        const r=v.board.stage.getBoundingClientRect();
        v.board.stage.dispatchEvent(new MouseEvent("dblclick",{bubbles:true,cancelable:true,clientX:r.left+r.width/2,clientY:r.top+r.height/2}));await pause(60);
        check(v.board.nodes.at(-1)?.folio?.kind==="note","double-click did not create the chosen card");
      }finally{
        app.setting.close();
        Object.assign(plugin.settings,saved);for(const k of Object.keys(plugin.settings))if(!(k in saved))delete plugin.settings[k];
        plugin.savePreferences();await pause(80);
      }
    });
    await run("G9 kanban, calendar and checklist cards render and edit in place in Obsidian",async()=>{
      const v=await open(await file("widgets.canvas",widgets));await pause(250);
      check(frame(v,"kb").querySelectorAll(".folio-kb-item").length===4,"the kanban did not draw its four cards");
      v.board.select(["kb"]);await pause(40);
      frame(v,"kb").querySelector('.folio-kb-item[data-col="0"][data-item="0"] .folio-kb-check').click();await pause(80);
      v.board.select(["cal"]);await pause(80);
      check(frame(v,"cal").querySelector('.folio-cal-cell[data-date="2026-12-03"] .folio-cal-chip'),"the calendar note is missing");
      check(frame(v,"cal").querySelector('.folio-cal-cell[data-date="2026-12-18"] .folio-cal-chip.is-task'),"the checklist's dated to-do is not on the calendar");
      check(frame(v,"cal").querySelector('.folio-cal-cell[data-date="2026-12-25"][data-importance="medium"]'),"the day style was not drawn");
      v.board.select(["todo"]);
      let boxes=[];for(let i=0;i<20&&boxes.length<3;i++){await pause(50);boxes=frame(v,"todo").querySelectorAll(".folio-card-rendered input.task-list-item-checkbox");}
      check(boxes.length===3,"Obsidian rendered "+boxes.length+" checklist boxes");
      boxes[0].click();await pause(80);
      await v.flush();
      const raw=await app.vault.read(v.file);
      const source=JSON.parse(widgets).nodes;
      const expected=widgets.replace(JSON.stringify(source[0].text),JSON.stringify(source[0].text.replace("- [ ] 写提纲","- [x] 写提纲")))
        .replace(JSON.stringify(source[2].text),JSON.stringify(source[2].text.replace("- [ ] 联系嘉宾","- [x] 联系嘉宾")));
      check(raw===expected,"bytes outside the two toggled lines changed");
    });
    await run("G10 paragraphs line up with Obsidian's rendering, move by grip, and rich paste becomes Markdown",async()=>{
      const v=await canvas("paragraphs",{nodes:[{id:"p",type:"text",x:0,y:0,width:320,height:260,text:"段一\n\n## 标题\n- [ ] 甲\n- [ ] 乙\n\n> 引用",folio:{kind:"note"}}],edges:[]});
      v.board.select(["p"]);await pause(60);
      let blocks=[];for(let i=0;i<20&&blocks.length<4;i++){await pause(50);blocks=[...frame(v,"p").querySelectorAll(".folio-card-rendered > *")];}
      check(blocks.length===4,"Obsidian rendered "+blocks.length+" top-level blocks for four Markdown blocks");
      const at=(el)=>{const r=el.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+Math.min(8,r.height/2)};};
      const first=at(blocks[0]);
      blocks[0].dispatchEvent(new PointerEvent("pointermove",{bubbles:true,clientX:first.x,clientY:first.y}));
      const grip=frame(v,"p").querySelector(".folio-para-grip");check(grip&&!grip.hidden,"no paragraph grip in Obsidian");
      const g=grip.getBoundingClientRect(),end=blocks[3].getBoundingClientRect();
      grip.dispatchEvent(new PointerEvent("pointerdown",{bubbles:true,cancelable:true,pointerId:7,button:0,buttons:1,clientX:g.left+4,clientY:g.top+4}));
      document.dispatchEvent(new PointerEvent("pointermove",{bubbles:true,pointerId:7,buttons:1,clientX:g.left+12,clientY:g.top+12}));
      document.dispatchEvent(new PointerEvent("pointermove",{bubbles:true,pointerId:7,buttons:1,clientX:end.left+20,clientY:end.bottom-2}));
      document.dispatchEvent(new PointerEvent("pointerup",{bubbles:true,pointerId:7,buttons:0,clientX:end.left+20,clientY:end.bottom-2}));
      await v.flush();
      const moved=JSON.parse(await app.vault.read(v.file)).nodes[0].text;
      check(moved==="## 标题\n- [ ] 甲\n- [ ] 乙\n\n> 引用\n\n段一","the paragraph did not move to the end: "+JSON.stringify(moved));
      // Rich paste into the live editor.
      const t=await canvas("paste",{nodes:[{id:"t",type:"text",x:0,y:0,width:300,height:200,text:"",folio:{kind:"note"}}],edges:[]});
      t.board.select(["t"]);await pause(40);t.board.items.get("t").ctrl.edit();await pause(150);
      const content=frame(t,"t").querySelector(".folio-live-editor .cm-content");check(content,"live editor did not open");
      content.focus();
      const data=new DataTransfer();
      data.setData("text/html","<h2>小结</h2><p>这是<b>重点</b>和<a href=\"https://example.com\">链接</a></p><ul><li>一</li><li>二</li></ul>");
      data.setData("text/plain","小结\n这是重点和链接\n一\n二");
      content.dispatchEvent(new ClipboardEvent("paste",{clipboardData:data,bubbles:true,cancelable:true}));await pause(200);
      content.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",metaKey:true,bubbles:true,cancelable:true}));await pause(150);
      await t.flush();
      const pasted=JSON.parse(await app.vault.read(t.file)).nodes[0].text;
      check(/^## 小结/m.test(pasted)&&/\*\*重点\*\*/.test(pasted)&&/\[链接\]\(https:\/\/example\.com\/?\)/.test(pasted)&&/^[-*] 一/m.test(pasted),"rich paste was not converted to Markdown: "+JSON.stringify(pasted));
    });
    await run("G11 ribbon, folder menu, border connection points, duplicate refusal and tool keys",async()=>{
      const doc=app.workspace.containerEl.ownerDocument;
      check([...doc.querySelectorAll(".side-dock-ribbon-action")].some(el=>(el.getAttribute("aria-label")||"").startsWith("Folio Canvas")),"no ribbon button");
      // The folder menu offers a new canvas there, created through the same command.
      const folder=await app.vault.createFolder(prefix+"-folder");
      const items=[];
      const item={setTitle(t){this.title=t;return this;},setIcon(){return this;},onClick(fn){this.run=fn;return this;}};
      app.workspace.trigger("file-menu",{addItem(fn){const i=Object.create(item);fn(i);items.push(i);return this;},addSeparator(){return this;}},folder,"file-explorer");
      const entry=items.find(i=>i.title==="新建 Folio 画布");
      check(entry,"the folder menu has no new-canvas item");
      try{
        await entry.run();await pause(400);
        const made=app.vault.getFiles().find(f=>f.path.startsWith(folder.path+"/")&&f.extension==="canvas");
        check(made,"no canvas was made in the folder");
        check(plugin.views().some(v=>v.file===made),"the new canvas did not open in Folio");
        for(const l of app.workspace.getLeavesOfType("folio-canvas-view"))if(l.view.file===made)l.detach();
      }finally{await app.vault.trash(folder,false);}
      // With the setting on, the band just outside a card's right border shows a point; dragging
      // from it to another card connects them, and doing so again is refused.
      const savedHover=plugin.settings.connectHover;
      const v=await canvas("dots",{nodes:[note("a",0,0),note("b",320,0)],edges:[]});
      const b=v.board;b.camera={x:80,y:120,z:1};b.transform();b.applyZoomStyles();b.select([]);await pause(60);
      b.prefs.connectHover=true;
      const center=el=>{const r=el.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2};};
      const send=(type,el,p,buttons)=>el.dispatchEvent(new PointerEvent(type,{bubbles:true,cancelable:true,pointerId:1,button:0,buttons,clientX:p.x,clientY:p.y}));
      const drag=()=>{
        b.select(["a"]);
        const r=frame(v,"a").getBoundingClientRect(),from={x:r.right+12,y:r.top+r.height/2},to=center(frame(v,"b"));
        send("pointermove",b.stage,from,0);
        const dot=v.contentEl.querySelector(".fc-connect-dot");
        check(dot&&!dot.hidden&&b.stage.classList.contains("is-connect-hover"),"no connection point in the band outside the border");
        send("pointerdown",b.stage,from,1);send("pointermove",b.stage,to,1);send("pointerup",doc.elementFromPoint(to.x,to.y),to,0);
      };
      try{
        drag();await pause(60);
        b.select(["a"]);await pause(60);drag();await v.flush();
      }finally{b.prefs.connectHover=savedHover;}
      const edges=JSON.parse(await app.vault.read(v.file)).edges;
      check(edges.length===1&&edges[0].fromNode==="a"&&edges[0].fromSide==="right"&&edges[0].toNode==="b","dot drag did not make exactly one edge: "+JSON.stringify(edges));
      // Tool keys reach the board through the view's key handling.
      b.select([]);b.stage.focus();
      b.stage.dispatchEvent(new KeyboardEvent("keydown",{key:"t",bubbles:true,cancelable:true}));
      check(b.placement?.kind==="note","T did not arm the text tool");
      b.stage.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true,cancelable:true}));
      check(!b.placement,"Escape did not drop the text tool");
    });
    await run("G12 arrange panel, settings-page shortcut recording, toolbar side and folder takeover",async()=>{
      const saved=JSON.parse(JSON.stringify({shortcuts:plugin.settings.shortcuts||{},toolbarSide:plugin.settings.toolbarSide||"right",folders:plugin.settings.folders||[]}));
      const folder=await app.vault.createFolder(prefix+"-auto");
      try{
        // Arrange by name through the selection toolbar.
        const named=(id,x,y,text)=>({...note(id,x,y),text});
        const v=await canvas("arrange",{nodes:[named("c",500,300,"Cherry"),named("a",250,0,"apple"),named("b",0,150,"Banana")],edges:[]});
        v.board.select(["a","b","c"]);await pause(80);
        v.contentEl.querySelector('.fc-context-tools [aria-label="排列"]').click();await pause(80);
        v.containerEl.ownerDocument.querySelector('.fc-tool-popover button[aria-label="按名称"]').click();
        await v.flush();
        const order=JSON.parse(await app.vault.read(v.file)).nodes.sort((p,q)=>p.y-q.y||p.x-q.x).map(n=>n.id).join("");
        check(order==="abc","arrange by name gave "+order);
        // Record a key on the settings page, use it on the board, then reset it there.
        app.setting.open();app.setting.openTabById("folio-canvas");await pause(300);
        const tab=app.setting.activeTab.containerEl;
        const row=[...tab.querySelectorAll(".fc-settings-shortcut")].find(el=>el.querySelector(".setting-item-name")?.textContent==="文本");
        const keyButton=row.querySelector(".fc-shortcut-key");
        keyButton.click();
        keyButton.dispatchEvent(new KeyboardEvent("keydown",{key:"y",code:"KeyY",bubbles:true,cancelable:true}));
        check(plugin.settings.shortcuts?.["tool-note"]==="Y","the settings page did not record Y: "+JSON.stringify(plugin.settings.shortcuts));
        tab.querySelector('[data-appearance-field="toolbarSide"] button[data-value="bottom"]').click();
        check(v.contentEl.querySelector(".fc-tools").dataset.side==="bottom","the toolbar did not move to the bottom");
        app.setting.close();await pause(100);
        v.board.select([]);v.board.stage.focus();
        v.board.stage.dispatchEvent(new KeyboardEvent("keydown",{key:"y",code:"KeyY",bubbles:true,cancelable:true}));
        check(v.board.placement?.kind==="note","the recorded key did not arm the text tool");
        v.board.stage.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true,cancelable:true}));
        app.setting.open();app.setting.openTabById("folio-canvas");await pause(300);
        const again=[...app.setting.activeTab.containerEl.querySelectorAll(".fc-settings-shortcut")].find(el=>el.querySelector(".setting-item-name")?.textContent==="文本");
        again.querySelector(".fc-shortcut-reset").click();
        check(!plugin.settings.shortcuts?.["tool-note"],"reset did not restore the default");
        app.setting.close();
        // Canvases in a chosen folder open in Folio; asking for the core Canvas keeps it.
        plugin.setPreference("folders",[folder.path]);
        const f=await app.vault.create(folder.path+"/auto.canvas",JSON.stringify({nodes:[note("n",0,0)],edges:[]}));
        const leaf=app.workspace.getLeaf("tab");leaves.add(leaf);
        await leaf.openFile(f);await pause(600);
        check(leaf.view.getViewType()==="folio-canvas-view","a canvas in the chosen folder opened in "+leaf.view.getViewType());
        await leaf.view.openNative();await pause(600);
        check(leaf.view.getViewType()==="canvas","switching to the core Canvas was turned back");
      }finally{
        app.setting.close();
        for(const [key,value] of Object.entries(saved))plugin.setPreference(key,value);
        await app.vault.trash(folder,false);
      }
    });
    await run("G13 picture crop, flip, link, caption and details, and GIF pause and step, in the host",async()=>{
      const sheet=document.createElement("canvas");sheet.width=400;sheet.height=200;
      const g=sheet.getContext("2d");g.fillStyle="#3a6";g.fillRect(0,0,400,200);g.fillStyle="#fc3";g.fillRect(0,0,100,200);
      const blob=await new Promise(r=>sheet.toBlob(r,"image/png"));
      const png=await app.vault.createBinary(prefix+"-photo.png",await blob.arrayBuffer());files.add(png);
      const gifBytes=[0x47,0x49,0x46,0x38,0x39,0x61,1,0,1,0,0x80,0,0,255,0,0,0,0,255,0x21,0xFF,0x0B,...[..."NETSCAPE2.0"].map(c=>c.charCodeAt(0)),3,1,0,0,0];
      for(const code of [[0x44,0x01],[0x4C,0x01]])gifBytes.push(0x21,0xF9,4,0,10,0,0,0,0x2C,0,0,0,0,1,0,1,0,0,2,2,...code,0);
      gifBytes.push(0x3B);
      const anim=await app.vault.createBinary(prefix+"-anim.gif",new Uint8Array(gifBytes).buffer);files.add(anim);
      const v=await canvas("picture",{nodes:[
        {id:"p",type:"file",file:png.path,x:0,y:0,width:400,height:200,folio:{showName:false}},
        {id:"g",type:"file",file:anim.path,x:500,y:0,width:120,height:120,folio:{showName:false}}],edges:[]});
      const picture=()=>frame(v,"p").querySelector("img.folio-file-preview");
      for(let i=0;i<100&&!picture()?.naturalWidth;i++)await pause(20);
      check(picture()?.naturalWidth===400,"picture did not load");
      v.board.select(["p"]);await pause(60);
      tool(v,"裁剪");await pause(60);
      const handle=v.contentEl.querySelector('.fc-crop-handle[data-side="w"]');check(handle,"crop mode did not open");
      const r=handle.getBoundingClientRect(),z=v.board.camera.z,x=r.left+r.width/2,y=r.top+r.height/2;
      const at={bubbles:true,cancelable:true,pointerId:1,button:0,buttons:1};
      handle.dispatchEvent(new PointerEvent("pointerdown",{...at,clientX:x,clientY:y}));
      window.dispatchEvent(new PointerEvent("pointermove",{...at,clientX:x+100*z,clientY:y}));
      window.dispatchEvent(new PointerEvent("pointerup",{...at,buttons:0,clientX:x+100*z,clientY:y}));
      v.board.stage.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true,cancelable:true}));
      await v.flush();await pause(60);
      let n=JSON.parse(await app.vault.read(v.file)).nodes.find(n=>n.id==="p");
      check(Math.abs(n.x-100)<0.5&&Math.abs(n.width-300)<0.5&&Math.abs(n.folio.crop?.x-0.25)<1e-3,"crop not saved in place: "+JSON.stringify(n));
      check(getComputedStyle(picture()).objectViewBox?.startsWith("inset(0"),"the host does not show the crop: "+getComputedStyle(picture()).objectViewBox);
      v.board.select(["p"]);await pause(60);
      tool(v,"图片");await pause(80);
      document.querySelector('.folio-card-popover [data-appearance-field="flip"] [data-value="v"]').click();await pause(60);
      const link=document.querySelector(".folio-card-popover .folio-media-link-input");
      link.value="example.org/photo";link.dispatchEvent(new Event("change",{bubbles:true}));await pause(200);
      v.board.select(["p"]);await pause(60);
      tool(v,"添加说明");await pause(200);
      const content=frame(v,"p").querySelector(".folio-media-desc .cm-content");check(content,"caption did not open in the live editor");
      content.focus();document.execCommand("insertText",false,"**金色**的一角");await pause(120);
      content.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",metaKey:true,bubbles:true,cancelable:true}));await pause(250);
      await v.flush();
      n=JSON.parse(await app.vault.read(v.file)).nodes.find(n=>n.id==="p");
      check(n.folio.flipV===true&&n.folio.link==="https://example.org/photo"&&n.folio.caption==="**金色**的一角","flip, link or caption not saved: "+JSON.stringify(n.folio));
      const shown=picture().getBoundingClientRect().height/z;
      check(n.folio.captionHeight>26&&Math.abs(n.height-200-n.folio.captionHeight)<1.5&&Math.abs(shown-200)<1.5,"the card did not grow by its link and caption: "+JSON.stringify({h:n.height,captionHeight:n.folio.captionHeight,shown}));
      check(frame(v,"p").querySelector(".folio-media-desc strong"),"caption is not rendered");
      v.board.select(["p"]);await pause(60);
      tool(v,"信息");await pause(80);
      const info=document.querySelector(".folio-card-popover .folio-info")?.textContent||"";
      check(info.includes("400 × 200 px")&&info.includes("2:1")&&info.includes("300 × 200 px"),"details wrong: "+info);
      v.board.closeToolMenus?.();
      const before=await app.vault.read(v.file);
      let bar;for(let i=0;i<100&&!(bar=frame(v,"g").querySelector(".folio-gif-bar"));i++)await pause(20);
      check(bar,"the GIF got no player bar in the host");
      v.board.select(["g"]);await pause(60);
      bar.querySelector('[aria-label="暂停"]').click();
      for(let i=0;i<50&&!/\d \/ 2/.test(bar.textContent);i++)await pause(20);
      const count=bar.querySelector(".folio-gif-count").textContent;check(/^[12] \/ 2$/.test(count),"pausing gave no frame number: "+count);
      bar.querySelector('[aria-label="下一帧"]').click();
      for(let i=0;i<50&&bar.querySelector(".folio-gif-count").textContent===count;i++)await pause(20);
      check(bar.querySelector(".folio-gif-count").textContent!==count,"stepping did not change the frame");
      await v.flush();
      check(await app.vault.read(v.file)===before,"GIF playback changed the canvas file");
    });
    await run("G14 mind-map picks, boundary, summary subtopic, topic copy and paste, and keep drawing, in the host",async()=>{
      const map={id:"map",type:"text",x:0,y:0,width:470,height:260,text:"Root",folio:{kind:"mindmap",ox:70,oy:130,mm:{layout:"right",root:{id:"root",text:"Root",children:[
        {id:"a",text:"Alpha",children:[{id:"a1",text:"Alpha one",children:[]}]},{id:"b",text:"Beta",children:[]},{id:"c",text:"Gamma",children:[]}]}}}};
      const v=await canvas("mindmap",{nodes:[map],edges:[]});
      const saved=async()=>{await v.flush();return JSON.parse(await app.vault.read(v.file));};
      const mm=async()=>(await saved()).nodes.find(n=>n.id==="map").folio.mm;
      const topicEl=id=>frame(v,"map").querySelector('[data-topic-id="'+id+'"]');
      const click=(id,o={})=>{const t=topicEl(id).querySelector(".folio-map-topic-text"),r=t.getBoundingClientRect(),at={bubbles:true,cancelable:true,button:0,clientX:r.left+r.width/2,clientY:r.top+r.height/2,...o};
        if(o.shiftKey)t.dispatchEvent(new PointerEvent("pointerdown",at));t.dispatchEvent(new MouseEvent("click",at));};
      const clip=(type,el,items={})=>{const data=new DataTransfer();for(const [k,val] of Object.entries(items))data.setData(k,val);
        const e=new ClipboardEvent(type,{bubbles:true,cancelable:true,clipboardData:data});el.dispatchEvent(e);return {data,handled:e.defaultPrevented};};
      v.board.select(["map"]);await pause(60);
      click("a");click("c",{shiftKey:true});await pause(60);
      check(topicEl("c").dataset.picked==="true"&&v.board.selected.size===1,"shift-click did not pick a second topic");
      tool(v,"主题操作");await pause(80);
      document.querySelector('.folio-card-popover [data-appearance-field="mapExtra"] [data-value="boundary"]').click();await pause(80);
      let m=await mm();
      check(m.boundaries?.[0]?.from==="a"&&m.boundaries[0].to==="c","boundary did not span the picked topics: "+JSON.stringify(m.boundaries));
      click("b");await pause(60);
      tool(v,"主题操作");await pause(80);
      document.querySelector('.folio-card-popover [data-appearance-field="mapExtra"] [data-value="summary"]').click();await pause(120);
      let input=frame(v,"map").querySelector(".folio-card-editor");check(input,"summary editor did not open");
      input.value="要点";input.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",metaKey:true,bubbles:true,cancelable:true}));await pause(120);
      const sid=(await mm()).summaries[0].topic.id;
      topicEl(sid).focus();topicEl(sid).dispatchEvent(new KeyboardEvent("keydown",{key:"Tab",bubbles:true,cancelable:true}));await pause(120);
      input=frame(v,"map").querySelector(".folio-card-editor");check(input,"Tab on the summary did not start a subtopic");
      input.value="细节";input.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",metaKey:true,bubbles:true,cancelable:true}));await pause(120);
      m=await mm();
      const sub=m.summaries[0].topic.children[0];
      check(sub?.text==="细节","summary subtopic not saved: "+JSON.stringify(m.summaries));
      check(topicEl(sub.id).getBoundingClientRect().left>topicEl(sid).getBoundingClientRect().right,"summary subtopic not drawn past the summary");
      click("a");await pause(40);
      const copied=clip("copy",topicEl("a"));
      check(copied.handled&&copied.data.getData("text/plain")==="- Alpha\n  - Alpha one","topic copy not handled: "+copied.data.getData("text/plain"));
      click("b");await pause(40);
      check(clip("paste",topicEl("b"),{"application/x-folio-canvas":copied.data.getData("application/x-folio-canvas")}).handled,"topic paste not handled");
      click("c");await pause(40);
      clip("paste",topicEl("c"),{"text/plain":"- 一\n- 二"});
      m=await mm();
      const kids=id=>m.root.children.find(t=>t.id===id).children;
      check(kids("b")[0]?.text==="Alpha"&&kids("b")[0].children[0]?.text==="Alpha one"&&kids("c").map(t=>t.text).join()==="一,二","pasted topics wrong: "+JSON.stringify(m.root));
      // 继续画 into a resized sketch.
      v.board.select([]);
      const pen=v.contentEl.querySelector('.fc-tools [aria-label="画笔"]');pen.click();await pause(60);
      const stage=v.board.stage.getBoundingClientRect();
      const at={bubbles:true,cancelable:true,pointerId:1,button:0,buttons:1};
      const stroke=(x,y)=>{const p={x:stage.left+x,y:stage.top+y};const hit=document.elementFromPoint(p.x,p.y);
        hit.dispatchEvent(new PointerEvent("pointerdown",{...at,clientX:p.x,clientY:p.y}));
        for(const d of [12,30,50])hit.dispatchEvent(new PointerEvent("pointermove",{...at,clientX:p.x+d,clientY:p.y+d/4}));
        hit.dispatchEvent(new PointerEvent("pointerup",{...at,buttons:0,clientX:p.x+50,clientY:p.y+12}));};
      stroke(560,80);await pause(60);
      v.board.stage.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true,cancelable:true}));
      let sketch=(await saved()).nodes.find(n=>n.folio?.kind==="drawing");check(sketch,"pen made no drawing");
      check(frame(v,sketch.id).querySelector("svg path").getAttribute("stroke")==="none","pen stroke is not a filled outline in the host");
      v.board.commit(d=>{const n=d.nodes.find(x=>x.id===sketch.id);n.width*=2;n.height*=2;});
      v.board.select([sketch.id]);await pause(60);
      tool(v,"继续画");await pause(60);
      stroke(340,320);await pause(60); // clear of the right-hand toolbar on a narrow window
      v.board.stage.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true,cancelable:true}));
      const all=(await saved()).nodes.filter(n=>n.folio?.kind==="drawing");
      check(all.length===1&&all[0].folio.strokes.length===2&&Math.abs(all[0].width/all[0].folio.vw-2)<0.02,"keep drawing did not add to the resized sketch: "+JSON.stringify(all.map(n=>({w:n.width,vw:n.folio.vw,s:n.folio.strokes.length}))));
    });
    if (scoped) {
      await run("F5 scoped file, wiki alias and calendar image update", async()=>{
        const f = await file("attachment.md", "# 记录");
        const n = note("note",250,0);
        n.text = "[["+f.basename+"#记录|附件]]";
        const day = "2026-12-14";
        const calendar = {...note("calendar",500,0),folio:{kind:"calendar",days:{[day]:{image:prefix+".png"}}}};
        const v = await canvas("links",{nodes:[{id:"f",type:"file",x:0,y:0,width:200,height:100,file:f.path},n,calendar],edges:[]});
        const context = Object.assign(Object.create(plugin), {views:()=>[v],app:{vault:{getFiles:()=>[v.file]}}});
        await plugin.updateReferences.call(context,f.path,prefix+"-new.md",{folder:false,resolve:key=>key===f.basename?f.path:null});
        await plugin.updateReferences.call(context,prefix+".png",prefix+"-new.png",{folder:false});
        await v.flush();
        const {nodes} = JSON.parse(await app.vault.read(v.file));
        check(nodes[0].file===prefix+"-new.md" && nodes[1].text==="[["+prefix+"-new#记录|附件]]" &&
          nodes[2].folio.days[day].image===prefix+"-new.png","scoped path update failed");
      });
    } else await run("F5 rename file and wiki alias in the host vault",async()=>{
      const f=await file("attachment.md","# 标题");
      const n=note("n",250,0); n.text="引用 [["+f.basename+"#标题|附件]]"; 
      const v=await canvas("links",{nodes:[{id:"f",type:"file",x:0,y:0,width:200,height:100,file:f.path},n],edges:[]});
      await app.fileManager.renameFile(f,prefix+"-renamed.md");
      let data;
      for(let i=0;i<30;i++){
        data=JSON.parse(await app.vault.read(v.file));
        if(data.nodes[0].file===f.path && data.nodes[1].text.includes(f.basename+"#标题|附件"))break;
        await pause(65);
      }
      check(data.nodes[0].file===f.path && data.nodes[1].text.includes(f.basename+"#标题|附件"),"file path or alias not updated");
    });
    return { version:plugin.manifest.version, report };
  } finally {
    for(const leaf of leaves) { await leaf.view.flush?.(); leaf.detach(); }
    if(previous && !leaves.has(previous)) await app.workspace.revealLeaf(previous);
    for(const f of files) if(f.path.startsWith(prefix) && app.vault.getAbstractFileByPath(f.path)===f) await app.vault.delete(f);
    for(const f of attachments) if(app.vault.getAbstractFileByPath(f.path)===f) await app.vault.delete(f);
  }
}
const cli=process.env.OBSIDIAN_CLI || (process.platform==="darwin" ? "/Applications/Obsidian.app/Contents/MacOS/obsidian-cli" : "obsidian");
const widgets=fs.readFileSync(path.join(__dirname,"../fixtures/widgets.canvas"),"utf8");
const output=execFileSync(cli,["vault="+path.basename(root),"eval","code=("+exercise.toString()+")("+JSON.stringify(root)+","+JSON.stringify(widgets)+","+process.argv.includes("--scoped")+")"],{encoding:"utf8",timeout:240000});
const result=JSON.parse(output.trim().replace(/^=>\s*/,""));
console.log(JSON.stringify(result,null,2));
if(result.report.some(x=>!x.passed))process.exitCode=1;
