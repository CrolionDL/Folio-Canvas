"use strict";
// Destructive fixture operations are restricted to one freshly generated tree.
const fs = require("node:fs");
const path = require("node:path");
const {execFileSync} = require("node:child_process");
const vault = process.argv[2];
const name = "FolioCanvas-AutoVault";
if (!vault || path.basename(vault) !== name || fs.realpathSync(vault) !== vault ||
    !fs.existsSync(path.join(vault, ".no-plugin-sync"))) throw Error("Expected the isolated automation vault");
const dir = path.join(vault, ".obsidian/plugins/folio-canvas");
if (fs.realpathSync(dir) !== dir || fs.readdirSync(path.dirname(dir)).join() !== "folio-canvas")
  throw Error("Shared or unexpected plugins");
const cli = process.env.OBSIDIAN_CLI || "/Applications/Obsidian.app/Contents/MacOS/obsidian-cli";
const run = (...args) => execFileSync(cli, ["vault="+name,...args], {encoding:"utf8",timeout:90000}).trim();
if (run("vault","info=path") !== vault) throw Error("Wrong vault");
const prefix = "Rename-"+crypto.randomUUID();
async function exercise(root, prefix, managed) {
  const v=app.vault, w=app.workspace, plugin=app.plugins.plugins["folio-canvas"], previous=w.activeLeaf;
  const check=(ok,msg)=>{if(!ok) throw Error(msg);};
  check(v.adapter.getBasePath()===root && plugin && Object.keys(app.plugins.plugins).length===1 &&
    !plugin.views().length && !w.getLeavesOfType("canvas").length && !document.querySelector(".modal"),"Unexpected host state");
  check(v.getAllLoadedFiles().every(f=>["/","欢迎.md","Welcome.md"].includes(f.path)),"Expected empty automation vault");
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const created=new Set(), rows=[], events=[], writes=[];
  const initialProcess=v.process;
  const original=v.getConfig("alwaysUpdateLinks");
  const folder=async p=>{const f=await v.createFolder(p);created.add(f);return f;};
  const file=async (p,s)=>{const f=await v.create(prefix+"/"+p,s);created.add(f);return f;};
  const guard=f=>created.has(f)&&f.path.startsWith(prefix+"/");
  const modify=v.on("modify",f=>{if(guard(f))writes.push(f.path.slice(prefix.length+1));});
  const rename=v.on("rename",(f,old)=>events.push([old.slice(prefix.length+1),f.path.slice(prefix.length+1)]));
  const report={version:plugin.manifest.version,managed,rows,events};
  try {
    if (managed) v.setConfig("alwaysUpdateLinks",true);
    await folder(prefix);
    for(const p of ["素材","素材/内层","归档","画布","归档/新"])await folder(prefix+"/"+p);
    const group=v.getAbstractFileByPath(prefix+"/素材");
    const note=await file("素材/内层/记录.md","# 章节\ncontent");
    const png=Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="),c=>c.charCodeAt(0));
    const image=await v.createBinary(prefix+"/素材/内层/图片.png",png.buffer);created.add(image);
    const node=(id,type,data)=>({id,type,x:0,y:0,width:220,height:180,...data});
    const opaque={image:image.path, file:note.path, big:"BIG"};
    const raw=(img,md)=>JSON.stringify({nodes:[
      node("a","file",{file:img}), node("b","group",{background:img}),
      node("c","file",{file:md,subpath:"#章节"}),
      node("d","text",{text:"calendar",folio:{kind:"calendar",days:{"2026-12-14":{image:img}}}}),
      node("e","text",{text:"[["+md.slice(0,-3)+"#章节|别名]] ![["+img+"|200]]"}),
    ],edges:[],folio:{schemaVersion:1},opaque},null,2).replace('"BIG"',"9007199254740993");
    const ordinary=await file("宿主对照.md","[["+note.path.slice(0,-3)+"#章节|宿主别名]]");
    const short=await file("短链接.canvas",JSON.stringify({nodes:[node("w","text",{text:"[[记录#章节|别名]]"})],edges:[]}));
    const initial=raw(image.path,note.path);
    const opened=await file("画布/打开.canvas",initial),closed=await file("关闭.canvas",initial);
    const controls=new Map();
    for(const [n,s] of [["无关",raw(prefix+"/素材库/p.png",prefix+"/素材库/n.md")],["未来",initial.replace('"schemaVersion": 1','"schemaVersion": 2')],["损坏",'{"nodes":[']])
      controls.set(await file(n+".canvas",s),s);
    const outside=await file("归档/外部.md","outer");
    const relative=await file("画布/相对.canvas",JSON.stringify({nodes:[node("r","text",{text:"[[../归档/外部|外]]"})],edges:[]}));
    const nested=await file("素材/内层/随迁.canvas",JSON.stringify({nodes:[node("s","text",{text:"[[../../归档/外部|外]]"})],edges:[]}));
    const edit=await file("草稿.canvas",JSON.stringify({nodes:[node("draft","text",{text:"[["+note.path+"|引用]]"})],edges:[]}));
    await plugin.openBoard(opened);
    const view=plugin.views().find(x=>x.file===opened);
    check(view?.board,"open failed");
    await wait(700);
    async function move(label,f,to){
      check(guard(f)&&!v.getAbstractFileByPath(prefix+"/"+to),"invalid move");
      writes.length=0;
      if(managed) await app.fileManager.renameFile(f,prefix+"/"+to);
      else await v.rename(f,prefix+"/"+to);
      await wait(1050);
      const expected=raw(image.path,note.path);
      const row={label,writes:writes.slice(),fail:[]};rows.push(row);
      for(const target of [opened,closed]){
        const text=await v.read(target);
        if(text!==expected){
          const data=JSON.parse(text);
          row.fail.push([target.basename,data.nodes.map(n=>n.file||n.background||n.folio?.days?.["2026-12-14"].image||n.text),text.includes("9007199254740993"),text.length,expected.length]);
        }
      }
      if(JSON.parse(await v.read(short)).nodes[0].text!=="[["+note.path.slice(0,-3)+"#章节|别名]]") row.fail.push("short name");
      if(view.session.doc.source!==expected)row.fail.push("active session");
      for(const [target,s] of controls)if(await v.read(target)!==s||writes.includes(target.name)){
        const actual=await v.read(target);
        row.fail.push([target.name,actual===s,actual.includes("9007199254740993"),actual.length,s.length]);
      }
      if(!new Uint8Array(await v.readBinary(image)).every((byte,i)=>byte===png[i])||(await v.readBinary(image)).byteLength!==png.length||await v.read(note)!=="# 章节\ncontent")row.fail.push("attachment");
      if(!v.getAbstractFileByPath(outside.path))row.fail.push("missing");
      if(v.getFiles().some(x=>!created.has(x)&&x.extension==="canvas"))row.fail.push("unexpected canvas");
    }
    await plugin.openBoard(edit);
    const editor=plugin.views().find(b=>b.file===edit);
    editor.board.select(["draft"]);
    editor.board.items.get("draft").ctrl.edit();
    await wait(200);
    const content=editor.contentEl.querySelector(".folio-live-editor .cm-content");
    const input=editor.contentEl.querySelector(".folio-card-editor");
    if(content){
      const cm=w.activeEditor?.editor?.cm;
      check(cm?.contentDOM===content,"editor focus");
      cm.dispatch({changes:{from:cm.state.doc.length,insert:" 保留草稿"}});
    }else{
      check(input,"editor missing");
      input.value+=" 保留草稿";
      input.dispatchEvent(new InputEvent("input",{bubbles:true,inputType:"insertText"}));
    }
    check(editor.board.hasEditor(),"expected draft");
    await move("note rename",note,"素材/内层/笔记.md");
    editor.board.finishEditors();
    await editor.flush();
    report.draft=JSON.parse(await v.read(edit)).nodes[0].text;
    if(report.draft!=="[["+note.path+"|引用]] 保留草稿") rows.at(-1).fail.push("draft");
    editor.board.select(["draft"]);
    editor.board.items.get("draft").ctrl.edit();
    await wait(200);
    check(editor.board.hasEditor(),"control editor missing");
    await move("image rename",image,"素材/内层/图 1.png");
    if(!editor.board.hasEditor())rows.at(-1).fail.push("unrelated editor closed");
    editor.board.finishEditors();
    await editor.flush();
    editor.leaf.detach();
    await wait(250);
    await move("folder rename",group,"资源");
    await move("folder move",group,"归档/新/资源");
    report.nested=JSON.parse(await v.read(nested)).nodes[0].text;
    if(report.nested!=="[[../../../外部|外]]") rows.at(-1).fail.push("nested relative");
    await move("note move",note,"归档/笔记.md");
    await move("image move",image,"归档/图 1.png");
    await move("board move",relative,"归档/新/相对.canvas");
    report.relative=JSON.parse(await v.read(relative)).nodes[0].text;
    if(report.relative!=="[[../外部|外]]")rows.at(-1).fail.push("relative");
    const close=async b=>{await b.flush();b.leaf.detach();await wait(200);};
    const markdown=await v.read(ordinary);
    const target=/\[\[([^#|]+)#章节\|宿主别名\]\]/.exec(markdown)?.[1];
    report.markdown=managed ? !!target && app.metadataCache.getFirstLinkpathDest(target,ordinary.path)===note :
      markdown==="[["+prefix+"/素材/内层/记录#章节|宿主别名]]";
    if(!report.markdown)rows.at(-1).fail.push("ordinary Markdown control");
    await close(view);
    if(JSON.parse(await v.read(edit)).nodes[0].text!=="[["+note.path+"|引用]] 保留草稿")rows.at(-1).fail.push("final draft");
    for(const f of [opened,closed]){
      await plugin.openBoard(f);
      const b=plugin.views().find(x=>x.file===f);
      check(b?.board,"reopen");
      await wait(300);
      const img=b.contentEl.querySelector("img.folio-file-preview");
      rows.push({label:"reopen "+f.name,fail:b.session.doc.source===raw(image.path,note.path)&&img?.naturalWidth===1?[]:["image or bytes"]});
      await close(b);
    }
    for(let i=0;i<50 && v.process!==initialProcess;i++)await wait(100);
    check(v.process===initialProcess,"vault method was not restored");
  } catch(e){report.error=e.message;report.stack=e.stack?.slice(0,300);}
  finally {
    v.offref(modify);v.offref(rename);
    if(managed && v.getConfig("alwaysUpdateLinks")!==original)v.setConfig("alwaysUpdateLinks",original);
    for(const b of plugin.views())if(guard(b.file)){await b.flush();b.leaf.detach();}
    if(previous)w.setActiveLeaf(previous,{focus:true});
    await wait(450);
    for(const f of [...created].reverse())if(guard(f)&&!f.children&&v.getAbstractFileByPath(f.path)===f)await v.delete(f);
    report.unexpected=v.getFiles().filter(f=>f.path.startsWith(prefix+"/")).map(f=>f.path);
    report.dirs=[...created].filter(f=>f.children).map(f=>f.path).sort((a,b)=>b.length-a.length);
    report.restored=v.getConfig("alwaysUpdateLinks")===original;
  }
  return JSON.stringify(report);
}
const managed=process.argv.includes("--managed");
const output=run("eval","code=("+exercise+")("+JSON.stringify(vault)+","+JSON.stringify(prefix)+","+managed+")").replace(/^=>\s*/,"");
const result=output.split("\n").findLast(line=>line.startsWith("=> {")||line.startsWith("{"))?.replace(/^=>\s*/,"");
if (!result) throw Error(output.slice(-600));
console.log(result);
const report=JSON.parse(result);
for(const relative of report.dirs) {
  const folder=path.join(vault,relative);
  if((relative===prefix||relative.startsWith(prefix+"/"))&&path.resolve(folder).startsWith(vault+"/"+prefix)&&
     fs.existsSync(folder)&&fs.realpathSync(folder)===folder&&!fs.readdirSync(folder).length)fs.rmdirSync(folder);
}
if(report.error||!report.restored||report.unexpected.length||report.rows.length!==9||report.rows.some(r=>r.fail.length))process.exitCode=1;
