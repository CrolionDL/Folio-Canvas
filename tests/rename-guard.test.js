"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {duplicateLinkPass, renameGuard} = require("../src/plugin/rename-guard.ts");

const moves = [{from:"资料/a.md",to:"归档/b.md",folder:false}];
const file = {extension:"canvas",path:"board.canvas"};
const card = {id:"n",type:"file",file:"资料/a.md",x:10,y:0,width:100,height:100};
const before = JSON.stringify({nodes:[card],big:"BIG"}).replace('"BIG"', "9007199254740993");
const native = node => '{\n\t"nodes":[\n\t\t'+JSON.stringify(node)+'\n\t],\n\t"big":9007199254740992\n}';
const renamed = {...card,file:"归档/b.md"};

test("rename deduplication requires the matching source and destination and excludes mixed changes",()=>{
  const match = s=>duplicateLinkPass(before,s,moves,file.path);
  assert.equal(match(native(renamed)),true);
  for(const n of [{...renamed,x:11},{...renamed,id:"other"},{...renamed,file:"归档/other.md"},
    {...renamed,folio:{caption:"edit"}}]) assert.equal(match(native(n)),false);
  assert.equal(match(native(renamed).replace("9007199254740992","42")),false);
  assert.equal(match("invalid"),false);
  assert.equal(match(before.replace("资料/a.md","归档/b.md")),false);
});

test("rename deduplication recognises stale offsets and moved-board relative links",()=>{
  const text = {...card,type:"text",file:undefined,text:"[[归档/b|别名]] ![[pic.png]]"};
  const match=(value,other,source=file.path)=>duplicateLinkPass(
    JSON.stringify({nodes:[{...text,text:value}],big:9007199254740992}),
    native({...text,text:other}),[...moves,{from:"Old",to:"New",folder:true}],source);
  assert.equal(match(text.text,"[[b|别名]]ic.png]]"),true);
  assert.equal(match("[[../记录]]","[[记录]]","New/x.canvas"),true);
  assert.equal(match("[[../记录]]","[[记录]]","Newer/x.canvas"),false);
  assert.equal(match("![[New/图 1.png|200]]","![[图 1.png|200]]]"),true);
  assert.equal(match("![[New/图 1.png|200]]","![[图 1.png|200]]说明"),false);
  assert.equal(match("other","edited"),false);
});

test("the rename guard forwards plugin saves, failures, and options and restores the vault method",async t=>{
  globalThis.window={setTimeout,clearTimeout};
  const opts={mtime:12};
  const vault = { async process(f,fn,o) {
    assert.equal(this,vault);
    assert.equal(o,opts);
    return fn(before);
  }};
  const initial=vault.process;
  const guard=renameGuard(vault);
  t.after(()=>{guard.clear();delete globalThis.window;});
  guard.track("资料/a.md","归档/b.md",false);
  const wrapped=vault.process;
  guard.track("other","next",true);
  assert.equal(vault.process,wrapped);
  assert.equal(await vault.process(file,()=>native(renamed),opts),native(renamed));
  await assert.rejects(vault.process(file,()=>{throw Error("no write");},opts),/no write/);
  guard.clear();
  assert.equal(vault.process,initial);
  guard.track("one","two",false);
  const later=vault.process.bind(vault);
  vault.process=later;
  guard.clear();
  assert.equal(vault.process,later);
  assert.equal(await later(file,()=>before,opts),before);
});

test("anonymous maintenance cannot suppress a text edit or an unrelated file update",()=>{
  const text={...card,type:"text",file:undefined,text:"[[资料/a]]"};
  const raw=JSON.stringify({nodes:[text],big:9007199254740992});
  assert.equal(duplicateLinkPass(raw,native({...text,text:"[[归档/b]]"}),moves,file.path,false),false);
  assert.equal(duplicateLinkPass(before,native(renamed),moves,file.path,false),true);
  assert.equal(duplicateLinkPass(before,native(renamed),[],file.path,false),false);
});

test("the host guard leaves a locked vault API intact",t=>{
  globalThis.window={setTimeout,clearTimeout};
  const vault=Object.freeze({process:async()=>""});
  const guard=renameGuard(vault);
  t.after(()=>{guard.clear();delete globalThis.window;});
  assert.doesNotThrow(()=>guard.track("old","new",true));
});

test("one folder move rebases descendants once without consuming unrelated events",async t=>{
  const {TFolder} = require("obsidian");
  const {default:FolioCanvas}=require("../src/main.ts");
  const plugin=new FolioCanvas(), seen=[];
  let rename;
  globalThis.window={setTimeout,clearTimeout};
  t.after(()=>{plugin.cleanup.forEach(fn=>fn());delete globalThis.window;});
  const noop=()=>{};
  Object.assign(plugin,{
    app:{workspace:{on:noop},vault:{getFiles:()=>[{path:"board.canvas",name:"board.canvas",extension:"canvas"}],on(event,fn){if(event==="rename")rename=fn;}}},
    loadData:async()=>({}),registerEvent:noop,addCommand:noop,registerView:noop,
    addRibbonIcon:noop,addSettingTab:noop,
    relinkAll:async renames=>{for(const r of renames)seen.push([r.oldPath,r.path]);},
  });
  await plugin.onload();
  const folder=path=>Object.assign(new TFolder(),{path});
  rename(folder("archive/A"),"A");
  rename(folder("archive/A/sub"),"A/sub");
  rename({path:"archive/A/sub/x.canvas"},"A/sub/x.canvas");
  rename({path:"archive/AB/out.md"},"AB/out.md");
  rename({path:"B/new.png"},"A/sub/old.png");
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(seen,[["A","archive/A"],["AB/out.md","archive/AB/out.md"],["A/sub/old.png","B/new.png"]]);
});

test("an indexed rename cannot discard surrounding prose, another link, or a changed alias",()=>{
  const text={...card,type:"text",file:undefined,text:"说明 [[资料/a|原名]] [[保留]]"};
  const raw=JSON.stringify({nodes:[text],big:9007199254740992});
  const match=value=>duplicateLinkPass(raw,native({...text,text:value}),moves,file.path);
  assert.equal(match("说明 [[归档/b|原名]] [[保留]]"),true);
  for(const value of ["新说明 [[归档/b|原名]] [[保留]]","说明 [[归档/b|新别名]] [[保留]]",
    "说明 [[归档/b|原名]] [[其他]]","说明 [[归档/b|原名]] [[保留]] 补充"])assert.equal(match(value),false);
});

test("replay pre-move offsets only when they explain the exact loss of draft text or adjacent links",()=>{
  const match=(from,to,move)=>{
    const node={...card,type:"text",file:undefined,text:from};
    return duplicateLinkPass(JSON.stringify({nodes:[node],big:9007199254740992}),
      native({...node,text:to}),[move],file.path);
  };
  const move={from:"P/归档/新/资源/内层/笔记.md",to:"P/归档/笔记.md",folder:false};
  const draft="[[P/归档/笔记.md|引用]] 保留草稿";
  assert.equal(match(draft,"[[笔记|引用]]",move),true);
  assert.equal(match(draft,"[[笔记|引用]] 新草稿",move),false);
  assert.equal(match(draft,"[[笔记|引用]]",{...move,from:"P/归档/内/笔记.md"}),false);
  assert.equal(match("[[P/归档/新/资源/内层/笔记#章节|别名]] ![[P/归档/新/资源/内层/图 1.png|200]]",
    "[[笔记#章节|别名]]|![[图 1.png|200]].png|200]]",{from:"P/资源",to:"P/归档/新/资源",folder:true}),true);
});
