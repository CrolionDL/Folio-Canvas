"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { runBrowser } = require("./browser-runner.cjs");
const { bundleSources } = require("./bundle-src.cjs");

const { installDomHelpers } = require("./browser-dom.cjs");
const root = path.resolve(__dirname, "..");

function shimObsidian() {
  class Menu {
    constructor() { this.items = []; }
    addItem(configure) {
      const item = {
        setTitle(title) { this.title = title; return this; },
        onClick(handler) { this.handler = handler; return this; }
      };
      configure(item);
      this.items.push(item);
      return this;
    }
    showAtMouseEvent() {
      document.querySelector(".fixture-menu")?.remove();
      const popup = document.body.createDiv({ cls: "fixture-menu" });
      for (const { title, handler } of this.items) {
        popup.createEl("button", { text: title }).onclick = () => { popup.remove(); handler(); };
      }
    }
  }

  const notices = [];
  class Notice { constructor(message) { notices.push(message); } }
  const Platform = { isMacOS: /Mac/.test(navigator.platform) };
  class PluginSettingTab {
    constructor() { this.containerEl = document.createElement("div"); }
  }
  // The network: nothing is found unless a test answers through `net.respond`.
  const net = { respond: () => ({ status: 404, headers: {}, arrayBuffer: new ArrayBuffer(0) }) };
  const requestUrl = async request => net.respond(request);
  // Only the conversions a table cell needs.
  const htmlToMarkdown = html => {
    const { body } = new DOMParser().parseFromString(html, "text/html");
    for (const br of body.querySelectorAll("br")) br.replaceWith("  \n");
    for (const b of body.querySelectorAll("b")) b.replaceWith("**" + b.textContent + "**");
    for (const a of body.querySelectorAll("a")) a.replaceWith("[" + a.textContent + "](" + a.getAttribute("href") + ")");
    return body.textContent;
  };
  return { htmlToMarkdown, net, requestUrl, PluginSettingTab, getLanguage: () => document.documentElement.lang, FileView: class {}, Menu, Notice, notices, Platform, TFile: class {}, Modal: class {}, FuzzySuggestModal: class {} };
}

async function exerciseBoard() {
  const language = document.documentElement.lang;
  window.folioModules.i18n.setLanguage(language);
  const ui = (zh, en) => language === "en" ? en : zh;
  const { Board } = window.folioRequire("./board");
  const { FileSession } = window.folioRequire("./session");
  const { parseMarkdownTable } = window.folioRequire("./table");
  const { notices } = window.obsidianShim;
  const result = document.getElementById("result");
  const passed = [];
  const errors = [];
  const clipboardType = "application/x-folio-canvas";
  const canvasFile = { path: "Fixtures/Board.canvas", extension: "canvas" };
  const reference = { path: "Fixtures/Note.md", name: "Note.md", extension: "md" };
  let active;

  function check(condition, message) {
    if (!condition) throw new Error(message);
  }

  function equal(actual, expected, message) {
    check(JSON.stringify(actual) === JSON.stringify(expected),
      message + " (received " + JSON.stringify(actual) + ", wanted " + JSON.stringify(expected) + ")");
  }

  function note(id, x, y, text, extra = {}) {
    return { id, x, y, width: 120, height: 90, type: "text", text, folio: { kind: "note" }, ...extra };
  }

  function group(id, x, y, width, height, label) {
    return { id, x, y, width, height, type: "group", label };
  }

  // Pictures and GIF frames are coded on other threads in real time, while the page's timers run on
  // virtual time and pass at once: each step of a poll for them also does a little real work.
  let spun = 0;
  function codecStep() {
    for (let i = 0; i < 3e6; i++) spun = (spun + Math.sqrt(i)) % 1e6;
    return new Promise((resolve) => setTimeout(resolve, 10));
  }

  function mount(data, options = {}) {
    const source = typeof data === "string" ? data : JSON.stringify(data, null, 2) + "\n";
    const host = document.getElementById("fixture");
    const openLinks = [];
    const scheduled = [];
    let disk = source;
    const saved = [];
    const vault = {
      createBinary: async (file, data) => {
        saved.push([file, data.byteLength]);
        return { path: file };
      },
      getAbstractFileByPath: file => file === reference.path ? reference
        : window.testImages?.[file] ? { path: file, name: file.split("/").at(-1), extension: file.split(".").at(-1) } : null,
      getResourcePath: file => window.testImages?.[file.path] || "",
      // The GIF player reads a picture's bytes through the vault.
      readBinary: async file => Uint8Array.from(atob((window.testImages?.[file.path] || ",").split(",")[1]), c => c.charCodeAt(0)).buffer,
      cachedRead: async () => "Referenced fixture",
      process: async (file, update) => {
        equal(file, canvasFile, "FileSession attempted to write another file");
        disk = update(disk);
      }
    };
    const session = new FileSession(vault, canvasFile, source, () => {
      throw new Error("unexpected local save conflict");
    });
    check(!session.doc.issue, session.doc.issue);
    const board = new Board(host, session, {
      app: {
        vault,
        fileManager: { getAvailablePathForAttachment: async name => "Attachments/" + name },
        metadataCache: { getFirstLinkpathDest: name => name === "Note" ? reference : null },
        workspace: { openLinkText: (...args) => openLinks.push(args) }
      },
      markdown: options.markdown || ((text, element) => element.createEl("p", { text })),
      scheduleSave: () => scheduled.push(session.save())
    });
    active = { board, session, host, stage: host.querySelector(".fc-stage"), scheduled, openLinks, saved, getDisk: () => disk };
    return active;
  }

  function findNode(id) {
    return active.session.doc.data.nodes.find(node => node.id === id);
  }

  function frame(id) {
    const node = active.host.querySelector('.fc-frame[data-id="' + CSS.escape(id) + '"]');
    check(node, "no rendered node " + id);
    return node;
  }

  function selectedIds() {
    return Array.from(active.host.querySelectorAll(".fc-frame.is-picked"), node => node.dataset.id).sort();
  }

  function toolbar(title) {
    const button = Array.from(active.host.querySelectorAll(".fc-tools button, .fc-view-tools button"))
      .find(item => item.getAttribute("aria-label") === title || item.textContent.trim() === title);
    check(button, "no toolbar command " + title);
    button.click();
  }
  /** A choice of the rail's 更多 menu. */
  function moreTool(title) {
    active.host.querySelector(`.fc-tools [aria-label="${ui("更多", "More")}"]`).click();
    const choice = [...active.host.ownerDocument.querySelectorAll(".fc-menu-choice")].find(el => el.textContent === title);
    check(choice, "no 更多 choice " + title);
    choice.click();
  }

  function hostBar(selection) {
    const bar = active.host.querySelector('.fc-context-tools[data-selection="' + selection + '"]');
    check(bar && bar.offsetWidth > 0, "missing visible contextual toolbar for " + selection);
    const style = getComputedStyle(bar);
    check(style.position === "absolute" && style.borderTopStyle === "solid",
      "the contextual toolbar lost its floating box: " + style.position + " " + style.borderTopStyle);
    return bar;
  }

  function point(element, x = .5, y = .5) {
    const rect = element.getBoundingClientRect();
    return { x: rect.left + rect.width * x, y: rect.top + rect.height * y };
  }

  function svgPoint(element, x, y) {
    return new DOMPoint(x, y).matrixTransform(element.getScreenCTM());
  }

  function pointer(type, p, options = {}) {
    const target = document.elementFromPoint(p.x, p.y);
    check(target, "no hit-testing target at " + p.x + "," + p.y);
    target.dispatchEvent(new PointerEvent(type, {
      bubbles: true, cancelable: true, pointerId: 1, button: 0,
      buttons: type === "pointerup" ? 0 : 1, clientX: p.x, clientY: p.y, ...options
    }));
    return target;
  }

  function selectAt(p, options) {
    const target = pointer("pointerdown", p, options);
    pointer("pointerup", p, options);
    return target;
  }

  function rightClick(target, at = point(target)) {
    const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: at.x, clientY: at.y, button: 2 });
    target.dispatchEvent(event);
    return event;
  }

  function key(name, options = {}, target = document.activeElement) {
    const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: name, ...options });
    target.dispatchEvent(event);
    return event.defaultPrevented;
  }

  function clipboard(type, items = {}, target = document.activeElement) {
    const data = new DataTransfer();
    for (const [format, value] of Object.entries(items)) data.setData(format, value);
    const event = new ClipboardEvent(type, { bubbles: true, cancelable: true, clipboardData: data });
    target.dispatchEvent(event);
    return { data, handled: event.defaultPrevented };
  }

  function blankStage() {
    for (const x of [.985, .94, .8, .6, .4, .2, .06, .015]) {
      for (const y of [.015, .05, .22, .44, .66, .85, .97]) {
        const p = point(active.stage, x, y);
        const target = document.elementFromPoint(p.x, p.y);
        if (target === active.stage || target?.classList.contains("fc-world")) return p;
      }
    }
    throw new Error("no blank canvas point");
  }

  function drop(items, p = blankStage()) {
    const dataTransfer = new DataTransfer();
    for (const [format, value] of Object.entries(items)) dataTransfer.setData(format, value);
    const event = new DragEvent("drop", {
      dataTransfer, bubbles: true, cancelable: true, clientX: p.x, clientY: p.y
    });
    document.elementFromPoint(p.x, p.y).dispatchEvent(event);
    return event.defaultPrevented;
  }

  async function scenario(title, exercise) {
    try {
      await exercise();
      passed.push(title);
    } catch (error) {
      errors.push(title + "\n" + error.stack);
    } finally {
      active?.board.destroy();
      active = null;
      document.querySelector(".fixture-menu")?.remove();
    }
  }

  await scenario("an empty canvas file opens for editing and writes a canvas on its first card", async () => {
    const { board, session, scheduled, getDisk } = mount("");
    check(board.stage && !active.host.querySelector(".fc-readonly"), "an empty file opened read-only");
    equal(session.doc.source, "", "opening an empty file changed it");
    board.add("note");
    await Promise.all(scheduled);
    const saved = JSON.parse(getDisk());
    equal(saved.nodes.length, 1, "the first card did not reach the empty file");
  });

  await scenario("a selected card scrolls Markdown that runs past it without a scrollbar or a narrower text", async () => {
    const markdown = (text, el) => new Promise((resolve) => setTimeout(() => {
      el.createEl("p", { text: "Diagram" });
      const art = el.ownerDocument.createElementNS("http://www.w3.org/2000/svg", "svg");
      art.setAttribute("viewBox", "0 0 400 300");
      art.setAttribute("width", "100%");
      art.style.display = "block";
      el.append(art);
      resolve();
    }, 5));
    // Obsidian's scrollbars take room; so do these.
    const style = document.head.appendChild(document.createElement("style"));
    style.textContent = "#fixture ::-webkit-scrollbar { width: 12px; } #fixture ::-webkit-scrollbar-thumb { background: #999; }";
    try {
      const { board } = mount({ nodes: [
        note("m", 0, 0, "```mermaid\ngraph\n```", { width: 300, height: 160 }),
        note("edge", 400, 0, "```mermaid\ngraph\n```", { width: 300, height: 227 }),
      ], edges: [] }, { markdown });
      await new Promise((resolve) => setTimeout(resolve, 80));
      for (const id of ["m", "edge"]) {
        const body = frame(id).querySelector(".folio-card-body");
        const art = body.querySelector("svg");
        const size = () => [body.clientWidth, art.clientWidth, art.clientHeight];
        const before = size();
        equal(before[0], 300, "an unselected card kept room for a scrollbar");
        for (const ids of [[id], [], [id], []]) {
          board.select(ids);
          await new Promise((resolve) => setTimeout(resolve, 20));
          equal(size(), before, "selecting " + id + " changed the text's width or the diagram");
        }
        board.select([id]);
        equal(getComputedStyle(body).overflowY, "auto", "a selected card does not scroll its text");
        check(body.scrollHeight > body.clientHeight, "the text of " + id + " does not run past the card");
        body.scrollTop = 20;
        check(body.scrollTop > 0, "the selected card's text did not scroll");
        // While it scrolls, a thumb floats over the right edge (no width taken) and can be dragged.
        // (This browser runs on virtual time and sends no scroll event of its own.)
        body.dispatchEvent(new Event("scroll"));
        const thumb = frame(id).querySelector(".folio-scroll-thumb");
        check(thumb && !thumb.hidden && thumb.classList.contains("is-visible"), "scrolling " + id + " showed no scroll thumb");
        equal(body.clientWidth, before[0], "the scroll thumb took width from the text");
        const card = frame(id).querySelector(".folio-card").getBoundingClientRect();
        const t = thumb.getBoundingClientRect();
        check(t.right <= card.right && t.right > card.right - 16 && t.height >= 24, "the scroll thumb is not along the card's right edge");
        const start = body.scrollTop;
        const p = { x: t.x + t.width / 2, y: t.y + t.height / 2 };
        const camera = { ...board.camera };
        thumb.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, pointerId: 7, clientX: p.x, clientY: p.y }));
        thumb.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, cancelable: true, pointerId: 7, clientX: p.x, clientY: p.y + 30 }));
        thumb.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, cancelable: true, pointerId: 7, clientX: p.x, clientY: p.y + 30 }));
        check(body.scrollTop > start, "dragging the scroll thumb did not scroll the text");
        equal([findNode(id).x, findNode(id).y, board.camera, selectedIds()], [id === "m" ? 0 : 400, 0, camera, [id]], "dragging the scroll thumb moved the card or the canvas");
        board.select([]);
        await new Promise((resolve) => setTimeout(resolve, 20));
        check(getComputedStyle(thumb).display === "none", "the scroll thumb stayed on an unselected card");
      }
    } finally {
      style.remove();
    }
  });

  await scenario("node edits on a canvas without nodes preserve the raw document until insertion", () => {
    const raw = '{ "thirdParty": { "n": 9007199254740993123 }, "folio": {"lines":[]} }';
    const { board, session, scheduled } = mount(raw);
    board.patch("missing", { text: "stale" });
    board.reorderCard("missing", true);
    board.nudge([1, 0], 1);
    equal([session.doc.source, session.doc.undoStack.length, scheduled.length], [raw, 0, 0], "stale edits wrote data");
    board.add("note", { x: 200, y: 100 });
    check(board.nodes.length === 1 && session.doc.source.includes('9007199254740993123'), "first insertion lost unknown data");
    board.history(false);
    equal(session.doc.source, raw, "undo did not restore the original bytes");
  });

  await scenario("a standalone free line can be removed and restored without creating nodes", () => {
    const raw = JSON.stringify({ folio: { lines: [{ id: "line", fromNode: "", toNode: "",
      folio: { from: { x: 10, y: 20 }, to: { x: 150, y: 90 } } }] }, other: "keep" });
    const { board, session } = mount(raw);
    board.select([], "line");
    board.remove();
    equal(session.doc.data, { folio: { lines: [], schemaVersion: 1 }, other: "keep" }, "deletion changed unrelated fields");
    board.history(false);
    equal(session.doc.source, raw, "undo lost a free endpoint");
  });

  await scenario("tool shortcuts consume one press, ignore repeat and preserve search and history", () => {
    const { board, session, stage, host } = mount({ nodes: [
      { id: "note", type: "text", text: "Needle", x: 10, y: 10, width: 200, height: 140 }
    ] });
    const raw = session.doc.source;
    stage.focus();
    check(key("t"), "text shortcut did not consume the key");
    const placement = board.placement;
    check(placement && placement.anchor.getAttribute("aria-pressed") === "true", "tool not armed");
    check(!key("t", { repeat: true }) && board.placement === placement, "repeat toggled placement");
    key("Escape");
    check(!board.placement && placement.anchor.getAttribute("aria-pressed") === "false", "Escape left a tool pressed");
    board.openSearch();
    const input = host.querySelector(".fc-search-panel input");
    input.value = "needle";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    key("Enter", {}, input);
    equal(board.searchActive, "note", "search lost the match");
    key("Escape", {}, input);
    check(document.activeElement === stage && !board.searchActive, "search lost canvas focus");
    equal([session.doc.source, session.doc.undoStack.length], [raw, 0], "toolbar navigation wrote the canvas");
  });

  await scenario("only a picked card scrolls its content, stops at its end, and canvas zoom still works over it", () => {
    const { board, stage } = mount({ nodes: [note("long", 0, 0, Array.from({ length: 42 }, (_, i) => "Line " + i).join("\n"))], edges: [] });
    board.select(["long"]);
    const content = frame("long").querySelector(".folio-card-markdown");
    check(content.scrollHeight > content.clientHeight, "fixture has no internal overflow");
    const wheel = (target, options) => {
      const p = point(target);
      const ev = new WheelEvent("wheel", { bubbles: true, cancelable: true, clientX: p.x, clientY: p.y, ...options });
      target.dispatchEvent(ev);
      return ev.defaultPrevented;
    };
    const camera = { ...board.camera };
    check(!wheel(content, { deltaY: 20 }), "board consumed scrolling inside a card");
    equal(board.camera, camera, "scrolling inside a card moved the canvas");
    check(!wheel(content, { deltaY: 20, deltaX: 3 }), "a mostly vertical turn with a little sideways drift left the card");
    content.scrollTop = content.scrollHeight;
    check(wheel(content, { deltaY: 20 }), "scrolling past the end reached the card's content");
    equal(board.camera, camera, "scrolling past the end of a picked card's content moved the canvas");
    // A trackpad stroke drifts sideways now and then: over a picked card whose text scrolls, the board stays.
    check(wheel(content, { deltaX: 20 }), "a sideways turn over a card that only scrolls up and down reached the page");
    check(wheel(content, { deltaX: 20, deltaY: 6 }), "a mostly sideways turn over a scrolling card reached the page");
    equal(board.camera, camera, "a sideways turn over a picked card whose text scrolls panned the canvas");
    content.scrollTop = 0;
    board.select([]);
    const top = board.camera.y;
    check(wheel(content, { deltaY: 20 }), "a card that is not picked took the turn");
    equal([content.scrollTop, board.camera.y], [0, top - 20], "scrolling over a card that is not picked scrolled it instead of the canvas");
    board.select(["long"]);
    const z = board.camera.z;
    check(wheel(content, { ctrlKey: true, deltaY: -20 }) && board.camera.z > z, "card stole the pinch gesture");
    const x = board.camera.x;
    check(wheel(stage, { shiftKey: true, deltaY: 12 }), "shift-scroll did not reach the canvas");
    equal(board.camera.x, x - 12, "shift-scroll did not move horizontally");
  });

  await scenario("blank left drag intersects ordinary cards, contains groups, and Space pans", () => {
    const { board, stage } = mount({ nodes: [
      group("g", 0, 0, 430, 310, "Group"), note("a", 90, 90, "A"), note("b", 440, 95, "B"),
    ], edges: [] });
    const before = { ...board.camera };
    const start = svgPoint(board.edgeLayer, -25, -15);
    const partial = svgPoint(board.edgeLayer, 105, 125);
    pointer("pointerdown", start);
    pointer("pointermove", partial);
    check(stage.querySelector(".fc-marquee"), "left drag did not show a marquee");
    equal([...stage.querySelectorAll(".fc-marquee-hit")].map((el) => el.dataset.id), ["a"], "the box did not light the cards it will pick");
    pointer("pointerup", partial);
    check(!stage.querySelector(".fc-marquee-hit"), "picked-card highlights outlived the box");
    equal(selectedIds(), ["a"], "marquee did not distinguish intersecting cards from partially covered groups");
    equal(board.camera, before, "left drag panned instead of selecting");
    const end = svgPoint(board.edgeLayer, 435, 315);
    pointer("pointerdown", start);
    pointer("pointermove", end);
    pointer("pointerup", end);
    equal(selectedIds(), ["a", "g"], "fully enclosed group was not selected");
    key(" ", { code: "Space" }, stage);
    const panStart = blankStage();
    const panEnd = { x: panStart.x - 16, y: panStart.y + 12 };
    pointer("pointerdown", panStart);
    pointer("pointermove", panEnd);
    pointer("pointerup", panEnd);
    stage.dispatchEvent(new KeyboardEvent("keyup", { code: "Space", key: " ", bubbles: true }));
    equal([board.camera.x, board.camera.y], [before.x - 16, before.y + 12], "holding Space did not pan");
    equal(selectedIds(), ["a", "g"], "panning changed the selection");
  });

  await scenario("placement previews and centers cards, Escape cancels, and blank menus act at the clicked point", async () => {
    const { board, host, stage } = mount({ nodes: [], edges: [] });
    const create = host.querySelector(`.fc-tools [aria-label="${ui("文本", "Note")}"]`);
    const clickTool = () => create.dispatchEvent(new MouseEvent("click", { detail: 1, bubbles: true, cancelable: true }));
    clickTool();
    equal(board.nodes.length, 0, "pointer activation inserted before placement");
    const at = point(stage, .46, .43);
    const world = board.point({ clientX: at.x, clientY: at.y });
    pointer("pointermove", at);
    check(!host.querySelector(".fc-place-preview").hidden, "placement preview did not follow the pointer");
    key("Escape");
    check(host.querySelector(".fc-place-preview").hidden, "Escape did not remove the preview");
    clickTool();
    selectAt(at);
    const [card] = board.nodes;
    check(Math.abs(card.x + card.width / 2 - world.x) <= .5 &&
      Math.abs(card.y + card.height / 2 - world.y) <= .5, "card was not centered at placement point");
    const dragData = new DataTransfer();
    create.dispatchEvent(new DragEvent("dragstart", { bubbles: true, cancelable: true, dataTransfer: dragData }));
    const dropAt = point(stage, .73, .33);
    document.elementFromPoint(dropAt.x, dropAt.y).dispatchEvent(new DragEvent("drop", {
      bubbles: true, cancelable: true, clientX: dropAt.x, clientY: dropAt.y, dataTransfer: dragData,
    }));
    equal(board.nodes.length, 2, "dragging a creation tool did not drop a card");
    const menuAt = blankStage();
    stage.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: menuAt.x, clientY: menuAt.y }));
    const menu = host.querySelector(`.fc-tool-popover[aria-label="${ui("画布菜单", "Canvas menu")}"]`);
    check(menu, "blank canvas has no context menu");
    menu.querySelector(`button[aria-label="${ui("新建文本", "Create Note")}"]`).click();
    equal(board.nodes.at(-1).folio.kind, "note", "blank menu did not create at the requested point");
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: {
      readText: async () => "Pasted on blank canvas",
    } });
    try {
      await board.pasteAt({ x: 80, y: 50 });
      const n = board.nodes.at(-1);
      equal([n.text, n.x + n.width / 2, n.y + n.height / 2],
        ["Pasted on blank canvas", 80, 50], "blank menu paste did not accept a plain clipboard at the target");
    } finally {
      delete navigator.clipboard;
    }
  });

  await scenario("keyboard movement, copy, grouping, redo and board search share canvas actions", () => {
    const { board, host, stage } = mount({
      nodes: [note("a", 0, 0, "Research note"), note("b", 280, 80, "Another Research")], edges: [],
    });
    board.select(["a", "b"]);
    stage.focus();
    key("ArrowRight");
    key("ArrowDown", { shiftKey: true });
    equal([findNode("a").x, findNode("a").y], [1, 10], "arrows did not move by 1 and 10 units");
    key("g", { metaKey: true });
    check(board.nodes.some(n => n.type === "group"), "group shortcut had no effect");
    key("g", { metaKey: true, shiftKey: true });
    equal(board.nodes.length, 2, "ungroup did not preserve the members");
    key("d", { metaKey: true });
    equal(board.nodes.length, 4, "duplicate shortcut did not copy the selection");
    key("z", { metaKey: true });
    key("y", { metaKey: true });
    equal(board.nodes.length, 4, "redo did not restore the copy");
    key("0", { metaKey: true });
    equal(board.camera.z, 1, "reset zoom shortcut did not act");
    key("f", { metaKey: true });
    const search = host.querySelector('.fc-search-panel input');
    check(document.activeElement === search, "search shortcut did not focus the input");
    search.value = "research";
    search.dispatchEvent(new Event("input", { bubbles: true }));
    equal(host.querySelectorAll(".is-search-match").length, 4, "search did not find and highlight matches");
    key("Enter");
    equal(host.querySelectorAll(".is-search-current").length, 1, "search navigation did not activate a match");
    key("Escape");
    equal(host.querySelectorAll(".is-search-match").length, 0, "closing search left highlights behind");
  });

  await scenario("resize handles anchor the opposite edge and Shift scales a multiple selection proportionally", () => {
    const { board, host } = mount({ nodes: [note("a", 0, 0, "A"), note("b", 300, 55, "B")], edges: [] });
    const dragTo = (handle, dx, dy, modifiers = {}) => {
      const from = point(handle);
      const to = { x: from.x + dx * board.camera.z, y: from.y + dy * board.camera.z };
      pointer("pointerdown", from, modifiers);
      pointer("pointermove", to, modifiers);
      pointer("pointerup", to, modifiers);
    };
    board.select(["a"]);
    equal([...frame("a").querySelectorAll(".fc-resize")].filter(el => el.offsetWidth).length, 8, "selected card does not expose all handles");
    dragTo(frame("a").querySelector('[data-side="w"]'), -30, 0);
    equal([findNode("a").x, findNode("a").width], [-30, 150], "resizing from the west moved the eastern anchor");
    board.select(["a", "b"]);
    const multi = host.querySelector(".fc-multi-resize");
    const width = multi.offsetWidth;
    dragTo(multi.querySelector('[data-side="se"]'), width / 2, 0, { shiftKey: true });
    equal([findNode("a").x, findNode("a").width, findNode("a").height, findNode("b").x],
      [-30, 225, 135, 465], "multi-resize did not scale from the fixed opposite corner");
    board.history(false);
    equal([frame("a").offsetWidth, frame("b").offsetWidth], [150, 120], "undo left multi-resize previews");
    board.history(true);
    equal([frame("a").offsetWidth, frame("b").offsetWidth], [225, 180], "redo lost multi-resize dimensions");
    board.select(["a", "b"]);
    hostBar("multiple").querySelector(`[aria-label="${ui("批量改色", "Change colors")}"]`).click();
    const batch = host.querySelector(".fc-tool-popover");
    const cloud = batch.querySelector(`.folio-ribbon-strip [aria-label="${ui("浅色 云灰", "Light colors Cloud gray")}"]`);
    const beforeColor = board.session.doc.source;
    cloud.dispatchEvent(new PointerEvent("pointerenter"));
    for (const id of ["a","b"]) equal(getComputedStyle(frame(id).querySelector(".folio-card")).backgroundColor,
      "rgb(241, 242, 244)", "multi-selection preview");
    equal(board.session.doc.source, beforeColor, "batch hover changed the file");
    key("Escape", {}, batch);
    check(!host.querySelector(".folio-card[data-recipe]"), "batch preview outlived menu");
    hostBar("multiple").querySelector(`[aria-label="${ui("批量改色", "Change colors")}"]`).click();
    host.querySelector(`.fc-tool-popover .folio-ribbon-strip [aria-label="${ui("浅色 云灰", "Light colors Cloud gray")}"]`).click();
    check(board.nodes.every(n => n.folio.palette==="folio-v1" && n.color==="#F1F2F4"),"batch recipe");
    board.history(false);
    equal(board.session.doc.source,beforeColor,"one batch undo");
    board.closePopover();
    board.select(["a","b"]);
    hostBar("multiple").querySelector(`[aria-label="${ui("批量改色", "Change colors")}"]`).click();
    [...host.querySelectorAll(".fc-tool-popover .folio-ribbon-tabs button")].at(-1).click();
    host.querySelector(`.fc-tool-popover [aria-label="${ui("经典 绿", "Classic Green")}"]`).click();
    equal(board.nodes.map(n => [n.color, n.folio.palette]), [["4", "classic"], ["4", "classic"]], "batch palette did not apply");
    key("Escape");
    board.select(["a", "b"]);
    hostBar("multiple").querySelector(`[aria-label="${ui("排列", "Arrange")}"]`).click();
    host.querySelector(`.fc-tool-popover button[aria-label="${ui("成列", "Column")}"]`).click();
    equal(findNode("a").x, findNode("b").x, "arranging cards in a column did not align them");
  });

  await scenario("an unavailable cut clipboard and a dangling pasted endpoint leave the canvas untouched", () => {
    const { board, session, scheduled, stage } = mount({ nodes: [note("kept", 50, 40, "Keep me")] });
    board.select(["kept"]);
    const raw = session.doc.source;
    const cut = new ClipboardEvent("cut", { bubbles: true, cancelable: true });
    stage.dispatchEvent(cut);
    check(!cut.defaultPrevented, "cut intercepted without clipboard access");
    const bundle = JSON.stringify({
      nodes: [note("incoming", 100, 80, "Incoming")],
      folio: { lines: [{ id: "broken", fromNode: "incoming", toNode: "missing", folio: { to: { x: 50, y: 40 } } }] },
    });
    check(clipboard("paste", { [clipboardType]: bundle }, stage).handled, "invalid paste fell through");
    equal(notices.splice(0), [ui("粘贴的画布包含失联端点", "The pasted canvas contains a broken connection.")], "missing endpoint was silently converted to a free end");
    equal([session.doc.source, session.doc.undoStack.length, scheduled.length, selectedIds()],
      [raw, 0, 0, ["kept"]], "clipboard failure changed data, history, save queue or selection");
  });

  await scenario("future format clipboard data cannot overwrite the selection or create undo entries", () => {
    const { board, session, scheduled, stage } = mount({ nodes: [note("kept", 50, 40, "Keep me")] });
    board.select(["kept"]);
    const source = session.doc.source;
    const future = JSON.stringify({ nodes: [note("incoming", 0, 0, "Future")], folio: { schemaVersion: 2 } });
    for (const type of [clipboardType, "text/plain"]) {
      check(clipboard("paste", { [type]: future }, stage).handled, "future paste fell through");
      check(notices.splice(0).some(message => message.includes(ui("升级", "Update"))), "missing upgrade notice");
      equal([session.doc.source, session.doc.undoStack.length, scheduled.length, selectedIds()],
        [source, 0, 0, ["kept"]], "future paste changed data, history, save queue or selection");
    }
    board.add("table", { x: 300, y: 230 });
    equal(session.doc.data.folio.schemaVersion, 1, "first private edit did not mark the document");
    board.history(false);
    equal(session.doc.source, source, "undo left version metadata on the plain canvas");
  });

  await scenario("nested group clipboard remaps nodes, internal edges and free endpoint coordinates", async () => {
    const initial = {
      nodes: [
        group("outer", 0, 0, 620, 352, "Outer"),
        group("inner", 42, 35, 354, 230, "Inner"),
        note("a", 70, 74, "Alpha"), note("b", 246, 74, "Beta"),
        note("c", 448, 112, "Gamma"), note("d", 770, 125, "Outside")
      ],
      edges: [
        { id: "ab", fromNode: "a", toNode: "b", label: "nested" },
        { id: "bc", fromNode: "b", toNode: "c", label: "internal" },
        { id: "ad", fromNode: "a", toNode: "d", label: "external" }
      ],
      folio: { lines: [{ id: "free", fromNode: "b", toNode: "", folio: { to: { x: 350, y: 220, mode: "free" } } }] }
    };
    const { session, scheduled, getDisk } = mount(initial);
    const click = point(frame("outer"), .023, .96);
    const hit = selectAt(click);
    equal(hit.closest(".fc-frame")?.dataset.id, "outer", "could not hit outer group through real DOM coordinates");
    equal(selectedIds(), ["outer"], "group click did not select the group");
    const copy = clipboard("copy");
    check(copy.handled, "group copy did not intercept the stage event");
    const payload = copy.data.getData(clipboardType);
    check(payload, "group copy did not write the canvas clipboard type");
    const bundle = JSON.parse(payload);
    equal(bundle.nodes.map(node => node.id), ["outer", "inner", "a", "b", "c"], "recursive copy omitted or leaked a node");
    equal(bundle.edges.map(edge => edge.id), ["ab", "bc"], "copy crossed the selected group boundary");
    equal(bundle.folio.lines.map(edge => edge.id), ["free"], "copy omitted an internal free line");
    selectAt(blankStage());
    check(clipboard("paste", { [clipboardType]: payload, "text/plain": payload }).handled, "bundle paste was not handled");
    const model = session.doc.data;
    const clones = model.nodes.slice(initial.nodes.length);
    equal(clones.length, 5, "bundle paste created an incorrect node count");
    const remapped = new Map(bundle.nodes.map((node, index) => [node.id, clones[index].id]));
    check(clones.every(node => !initial.nodes.some(original => original.id === node.id)), "bundle paste reused a node ID");
    const shift = { x: clones[0].x - bundle.nodes[0].x, y: clones[0].y - bundle.nodes[0].y };
    equal(clones.map(node => [node.x, node.y]), bundle.nodes.map(node => [node.x + shift.x, node.y + shift.y]),
      "bundle paste changed a member relative to its group");
    // A keyboard paste lands in the middle of the view, not beside the originals.
    const view = active.board.viewCenter();
    const pasted = { x: Math.min(...clones.map(n => n.x)), y: Math.min(...clones.map(n => n.y)),
      r: Math.max(...clones.map(n => n.x + n.width)), b: Math.max(...clones.map(n => n.y + n.height)) };
    check(Math.abs((pasted.x + pasted.r) / 2 - view.x) <= 1 && Math.abs((pasted.y + pasted.b) / 2 - view.y) <= 1,
      "bundle paste did not centre on the view: " + JSON.stringify({ pasted, view }));
    const copiedEdges = model.edges.slice(initial.edges.length);
    equal(copiedEdges.map(edge => [edge.fromNode, edge.toNode, edge.label]),
      bundle.edges.map(edge => [remapped.get(edge.fromNode), remapped.get(edge.toNode), edge.label]),
      "bundle paste did not remap internal edge endpoints");
    equal(new Set(model.edges.map(edge => edge.id)).size, model.edges.length, "bundle reused an edge ID");
    const copiedFree = model.folio.lines[1];
    equal([copiedFree.fromNode, copiedFree.toNode, copiedFree.folio.to.x, copiedFree.folio.to.y],
      [remapped.get("b"), "", 350 + shift.x, 220 + shift.y], "bundle paste left the free endpoint behind");
    equal(selectedIds(), clones.map(node => node.id).sort(), "paste did not select copied nodes");
    await Promise.all(scheduled);
    equal(getDisk(), session.doc.source, "bundle edits did not reach FileSession");
  });

  await scenario("dragging a nested group moves all descendants once; undo restores positions", () => {
    const initial = { nodes: [
      group("outer", 0, 0, 580, 300, "Outer"),
      group("inner", 22, 28, 310, 235, "Inner"),
      note("a", 50, 50, "A"), note("b", 192, 151, "B"),
      note("c", 410, 60, "C"), note("d", 720, 160, "D")
    ], edges: [] };
    const { board, session } = mount(initial);
    const start = point(frame("outer"), .02, .91);
    const end = { x: start.x + 68, y: start.y + 40 };
    const zoom = board.camera.z;
    pointer("pointerdown", start);
    pointer("pointermove", end);
    check(frame("a").style.translate && frame("b").style.translate, "group drag did not preview nested descendants");
    equal(session.doc.undoStack.length, 0, "drag preview polluted undo");
    pointer("pointerup", end);
    const dx = Math.round((end.x - start.x) / zoom);
    const dy = Math.round((end.y - start.y) / zoom);
    equal(session.doc.data.nodes.map(node => [node.id, node.x, node.y]),
      initial.nodes.map(node => [node.id, node.x + (node.id === "d" ? 0 : dx), node.y + (node.id === "d" ? 0 : dy)]),
      "group drag dropped, duplicated or accidentally moved a member");
    equal(session.doc.undoStack.length, 1, "group drag did not record one undo entry");
    check(key("z", { metaKey: true }), "stage did not handle undo shortcut");
    equal(session.doc.data.nodes, initial.nodes, "undo did not restore group geometry");
  });

  await scenario("moving a group wraps its protruding member and leaves the overlapping neighbour outside", () => {
    const { board, session } = mount({
      nodes: [
        group("group", 150, 175, 460, 215, "Group"),
        note("member", 110, 145, "Member", { width: 380, height: 185 }),
        note("neighbour", 60, 195, "Neighbour", { width: 160, height: 90 }),
      ], edges: [],
    });
    board.camera = { x: 0, y: 0, z: 1 };
    board.transform();
    const original = session.doc.source;
    const start = point(frame("group").querySelector(".folio-group-title"));
    const end = { x: start.x + 40, y: start.y };
    const move = () => {
      pointer("pointerdown", start);
      pointer("pointermove", end);
      equal(frame("group").getBoundingClientRect().width, 524, "group preview did not grow around the member");
      equal(session.doc.source, original, "preview wrote to the canvas");
    };
    move();
    document.dispatchEvent(new PointerEvent("pointercancel", { bubbles: true, pointerId: 1 }));
    equal(frame("group").getBoundingClientRect().width, 460, "cancel did not restore the old frame");
    move();
    pointer("pointerup", end);
    const g = findNode("group");
    equal([g.x, g.y, g.width, g.height], [126, 121, 524, 269], "saved group did not wrap its protruding member");
    equal([findNode("member").x, findNode("neighbour").x], [150, 60], "the drag moved the wrong cards");
    equal([...board.expanded(["group"])].sort(), ["group", "member"], "the enlarged group absorbed its neighbour");
    equal(session.doc.undoStack.length, 1, "group movement and growth used separate undo steps");
    board.history(false);
    equal(session.doc.source, original, "undo did not restore the original canvas");
    board.select(["group"]);
    board.nudge([1, 0], 10);
    equal([findNode("group").x, findNode("group").width, findNode("member").x], [96, 524, 120],
      "keyboard movement did not wrap the same members");
  });

  await scenario("dropping a group around its excluded neighbour joins it on the next drag", () => {
    const existing = group("group", 80, 80, 524, 269, "Group");
    existing.folio = { groupExclusions: ["near"] };
    const { board, session } = mount({
      nodes: [
        existing,
        note("member", 104, 104, "Member", { width: 380, height: 185 }),
        note("near", 565, 195, "Neighbour", { width: 300, height: 145 }),
      ], edges: [],
    });
    board.camera = { x: 0, y: 0, z: 1 };
    board.transform();
    const drag = (dx) => {
      const start = point(frame("group").querySelector(".folio-group-title"));
      const end = { x: start.x + dx, y: start.y };
      pointer("pointerdown", start);
      pointer("pointermove", end);
      pointer("pointerup", end);
    };
    const original = session.doc.source;
    drag(200);
    equal([...board.expanded(["group"])].sort(), ["group", "member"], "a partly covered neighbour was admitted");
    drag(100);
    equal(findNode("near").x, 565, "the neighbour moved before it was admitted");
    equal([...board.expanded(["group"])].sort(), ["group", "member", "near"], "a fully covered neighbour stayed excluded");
    drag(40);
    equal(findNode("near").x, 605, "the admitted neighbour did not move with its group");
    board.history(false);
    board.history(false);
    equal([...board.expanded(["group"])].sort(), ["group", "member"], "undo did not restore the exclusion");
    board.history(false);
    equal(session.doc.source, original, "undo did not restore the original group");
  });

  await scenario("empty stage spreadsheet paste creates an editable native text table", async () => {
    const { board, stage, session, scheduled, getDisk } = mount({ nodes: [], edges: [] });
    board.prefs.cardDefaults = {table:{initial:{rows:9,columns:5,columnWidth:160}}};
    selectAt(blankStage());
    equal(document.activeElement, stage, "blank stage did not take keyboard focus");
    check(clipboard("paste", { "text/plain": "Item\tStatus\r\nAlpha\tOpen" }).handled,
      "empty-stage spreadsheet paste did not enter normal handler");
    const [table] = session.doc.data.nodes;
    equal([table.type, table.folio.kind, selectedIds()], ["text", "table", [table.id]], "new table type or selection was incorrect");
    check(key("Enter"), "selected table Enter did not reach the Board");
    const input = frame(table.id).querySelector("textarea");
    check(input && document.activeElement === input, "Enter did not start editing the new table");
    input.value = "Revised";
    input.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText" }));
    key("Escape");
    equal(parseMarkdownTable(findNode(table.id).text).grid, [["Revised", "Status"], ["Alpha", "Open"]],
      "new table edit was not committed through the UI");
    await Promise.all(scheduled);
    equal(getDisk(), session.doc.source, "table edits did not reach FileSession");
  });

  await scenario("note selection, appearance controls, and Enter editing flow update existing content", async () => {
    const { session, scheduled, getDisk } = mount({
      nodes: [note("note", 0, 0, "Initial", { width: 285, height: 188,
        folio: { kind: "note", otherEditorField: { retained: true } } })], edges: []
    });
    const click = point(frame("note"));
    selectAt(click);
    equal(selectedIds(), ["note"], "pointer did not select note frame");
    equal(frame("note").querySelector(".folio-card").dataset.selected, "true", "note did not receive selected state");
    const bar = hostBar("single");
    const trigger = bar.querySelector(`button[aria-label="${ui("边框", "Border")}"]`);
    check(trigger, "selected note has no border tool");
    trigger.click();
    const popup = document.querySelector(".folio-card-popover");
    check(popup, "border popup did not open");
    const border = popup.querySelector('[data-appearance-field="border"]');
    check(border, "border style selector missing");
    border.querySelector('[data-value="dashed"]').click();
    equal(border.value, "dashed", "border strip did not mark the chosen style");
    equal(findNode("note").folio.border, "dashed", "appearance control did not save border setting");
    check(frame("note").querySelector(".folio-card-frame rect").hasAttribute("stroke-dasharray"),
      "saved dashed border did not reach the visible card");

    key("Escape");
    selectAt(point(frame("note")));
    check(key("Enter"), "selected note Enter did not reach Board");
    const input = frame("note").querySelector("textarea");
    check(input && document.activeElement === input, "selected note Enter did not focus the editor");
    input.value = "alpha\nbeta";
    input.setSelectionRange(0, 5);
    check(getComputedStyle(bar.querySelector(".fc-tool-label")).display === "none", "context bar shows labels");
    check(bar.hidden, "selection toolbar stayed open alongside the editor");
    active.host.querySelector(`.folio-author-tools button[aria-label="${ui("粗体", "Bold")}"]`).click();
    equal(input.value, "**alpha**\nbeta", "Markdown toolbar did not edit selected text");
    check(key("Enter", { metaKey: true }), "note did not consume editor commit shortcut");
    equal(findNode("note").text, "**alpha**\nbeta", "note edit was not committed");
    equal(findNode("note").folio.otherEditorField, { retained: true }, "note edit lost unrelated card metadata");
    selectAt(blankStage());
    check(!document.querySelector(".folio-card-popover") && !active.host.querySelector(".fc-context-tools")?.offsetWidth, "deselecting left visible context tools");
    await Promise.all(scheduled);
    equal(getDisk(), session.doc.source, "note edits did not reach FileSession");
  });

  await scenario("style ribbons preview without history, switch independently, and preserve legacy colours", async () => {
    const { board, session, scheduled, getDisk } = mount({ nodes: [
      note("p",0,0,"sample",{color:"3",folio:{kind:"note",palette:"classic",foreign:42}}),
      note("old",170,0,"legacy",{color:"#9D2933"})
    ],edges:[] });
    const raw = session.doc.source;
    const card = id => frame(id).querySelector(".folio-card");
    const fill = id => getComputedStyle(card(id)).backgroundColor;
    const old = fill("old"), base = fill("p");
    board.select(["p"]);
    const open = label => {
      hostBar("single").querySelector('[aria-label="'+label+'"]').click();
      return document.querySelector(".folio-card-popover");
    };
    const chip = (el,name) => el.querySelector('.folio-ribbon-strip [aria-label="'+name+'"]');
    let panel = open(ui("卡片颜色", "Card color"));
    equal(panel.querySelectorAll(".folio-ribbon-tabs button").length,8,"colour groups");
    equal(chip(panel,ui("经典 黄", "Classic Yellow")).getAttribute("aria-pressed"),"true","the stored classic colour is not marked");
    panel.querySelector(".folio-ribbon-tabs button").click();
    const blue = chip(panel,ui("浅色 雾蓝", "Light colors Mist blue"));
    blue.dispatchEvent(new PointerEvent("pointerenter"));
    equal(fill("p"),"rgb(233, 240, 247)","preview did not replace classic blend");
    equal([session.doc.source,session.doc.undoStack.length,scheduled.length],[raw,0,0],"preview reached disk or history");
    key("Escape",{},panel);
    equal(fill("p"),base,"Escape failed to restore legacy colour");
    panel = open(ui("卡片颜色", "Card color"));
    panel.querySelectorAll(".folio-ribbon-tabs button")[1].click();
    chip(panel,ui("传统 胭脂", "Traditional Rouge")).click();
    equal([findNode("p").color,findNode("p").folio.palette,fill("p")],["#9D2933","folio-v1","rgb(157, 41, 51)"],"new solid colour");
    equal(fill("old"),old,"legacy hex reinterpreted");
    check(old!==fill("p"),"identical hex needs explicit recipe");
    panel=open(ui("字体与文字颜色", "Font and text color"));
    panel.querySelector('[data-appearance-field="fontFamily"] [data-value="serif"]').click();
    chip(panel,ui("浅色 雾蓝", "Light colors Mist blue")).click();
    const ink=findNode("p").folio.fontColor;
    panel=open(ui("边框", "Border"));
    panel.querySelector('[data-appearance-field="border"] [data-value="dashed"]').click();
    chip(panel,ui("浅色 烟粉", "Light colors Dusty rose")).click();
    const edge=findNode("p").folio.borderColor;
    panel=open(ui("卡片颜色", "Card color"));
    check(panel.querySelector(".folio-ribbon-recent button"),"recent background absent");
    panel.querySelector(".folio-ribbon-reset").click();
    const n=findNode("p");
    equal([n.color,n.folio.palette,n.folio.border,n.folio.fontFamily,n.folio.fontColor,n.folio.borderColor,n.folio.foreign],
      [undefined,undefined,"dashed","serif",ink,edge,42],"cross-role reset");
    check(ink && edge,"style writes missing");
    await Promise.all(scheduled);
    equal(getDisk(),session.doc.source,"file session save");
    for (let i=session.doc.undoStack.length;i>0;i--) board.history(false);
    equal(session.doc.source,raw,"undo did not restore legacy source");
  });

  await scenario("one colour panel: classic and custom colours sit in the ribbon, and the size form keeps one line", () => {
    const { board, session } = mount({ nodes: [
      note("p",0,0,"sample",{color:"4"}), note("own",170,0,"own",{color:"#12AB34"}),
    ],edges:[] });
    const open = (id, label) => {
      board.select([id]);
      hostBar("single").querySelector('[aria-label="'+label+'"]').click();
      return host.querySelector(".folio-card-popover");
    };
    const classic = panel => [...panel.querySelectorAll(".folio-ribbon-tabs button")].at(-1).click();
    const chips = panel => [...panel.querySelectorAll(".folio-ribbon-strip button")].map(b => b.textContent);
    const status = panel => panel.querySelector(".folio-ribbon-status").textContent;
    const color = ui("卡片颜色", "Card color");
    const host = document.getElementById("fixture");
    const raw = session.doc.source;
    let panel = open("p", color);
    check(!panel.querySelector("details, .folio-card-palette"), "a second palette is still in the panel");
    equal(status(panel), ui("鼠尾草绿", "Sage green"), "an older number has no name");
    classic(panel);
    equal(chips(panel), ui("红 橙 黄 绿 青 紫 石墨灰 黑", "Red Orange Yellow Green Teal Violet Graphite_gray Black").split(" ").map(x => x.replace("_"," ")), "classic backgrounds");
    const teal = panel.querySelectorAll(".folio-ribbon-strip button")[4];
    teal.dispatchEvent(new PointerEvent("pointerenter"));
    equal(session.doc.source, raw, "a classic preview wrote to the file");
    teal.dispatchEvent(new PointerEvent("pointerleave"));
    teal.click();
    equal([findNode("p").color, findNode("p").folio.palette], ["5", "classic"], "a classic background lost its number");
    const well = () => panel.querySelector(".folio-ribbon-custom input");
    const before = session.doc.source;
    well().value = "#336699";
    well().dispatchEvent(new Event("input"));
    equal(session.doc.source, before, "picking wrote before it was confirmed");
    well().dispatchEvent(new Event("change"));
    equal([findNode("p").color, findNode("p").folio?.palette], ["#336699", undefined], "custom background");
    check(well().parentElement.hasAttribute("data-picked"), "the custom colour is not marked");
    equal(status(panel), "#336699", "custom colour name");
    panel = open("own", color);
    equal([status(panel), well().value, well().parentElement.hasAttribute("data-picked")], ["#12AB34", "#12ab34", true], "a stored custom colour is not shown");
    panel = open("p", ui("字体与文字颜色", "Font and text color"));
    panel.querySelector(".folio-ribbon-match").click();
    equal(findNode("p").folio.fontColor, "auto", "text cannot follow its card");
    equal(panel.querySelector(".folio-ribbon-match").getAttribute("aria-pressed"), "true", "match is not marked");
    classic(panel);
    panel.querySelector(".folio-ribbon-strip button").click();
    equal(findNode("p").folio.fontColor, "#E95854", "classic text colour");
    panel = open("p", ui("边框", "Border"));
    classic(panel);
    equal(chips(panel).length, 8, "classic border colours");
    panel.querySelector(".folio-ribbon-strip button").click();
    equal(findNode("p").folio.borderColor, "#E95854", "classic border colour");
    key("Escape", {}, panel);
    hostBar("single").querySelector(`[aria-label="${ui("图层与尺寸", "Layers and dimensions")}"]`).click();
    const form = host.querySelector(".fc-dimension-form");
    const [w, h] = form.querySelectorAll("input"), apply = form.querySelector("button");
    const middle = el => { const box = el.getBoundingClientRect(); return Math.round((box.top + box.bottom) / 2); };
    equal([middle(h), middle(apply)], [middle(w), middle(w)], "apply is not on the line of the sizes");
    check(apply.getBoundingClientRect().left > h.getBoundingClientRect().right, "apply covers a field");
    const panelBox = form.closest(".fc-tool-popover").getBoundingClientRect();
    check(panelBox.width <= 224, "the size panel is wider than a menu: " + panelBox.width);
    w.value = "1234.5";
    check(w.scrollWidth <= w.clientWidth, "a long size is clipped");
    w.value = "300"; apply.click();
    equal(findNode("p").width, 300, "the tick did not apply the size");
    hostBar("single").querySelector(`[aria-label="${ui("图层与尺寸", "Layers and dimensions")}"]`).click();
    const rows = [...host.querySelectorAll(".fc-tool-popover .fc-menu-choice")];
    rows.at(-2).click();
    equal(session.doc.data.nodes.at(-1).id, "p", "the card was not brought to the front");
  });

  await scenario("inline text colour and highlighting retain selection and do not change the card ink", () => {
    const {board,host}=mount({nodes:[note("p",0,0,"alpha bravo")],edges:[]});
    board.select(["p"]);board.items.get("p").ctrl.edit();
    const input=frame("p").querySelector("textarea");
    input.setSelectionRange(0,5);input.dispatchEvent(new Event("select"));
    const pick = label => {
      host.querySelector('.folio-author-tools [aria-label="'+label+'"]').click();
      return host.querySelector(`.folio-ribbon-strip [aria-label="${ui("浅色 雾蓝", "Light colors Mist blue")}"]`);
    };
    pick(ui("选区字色", "Selection text color")).dispatchEvent(new PointerEvent("pointerenter"));
    key("Escape",{},input);
    check(input.isConnected && !host.querySelector(".folio-ribbon"),"Escape closed editor");
    equal(input.value,"alpha bravo","preview wrote markup");
    pick(ui("选区字色", "Selection text color")).click();
    pick(ui("选区高亮", "Selection highlight")).click();
    equal(input.value.slice(input.selectionStart,input.selectionEnd),"alpha","selection lost");
    key("Enter",{metaKey:true},input);
    check(/^<span style="color:#[A-F0-9]{6};background-color:#[A-F0-9]{6};">alpha<\/span> bravo$/.test(findNode("p").text),"inline edits lost");
    check(!findNode("p").folio.fontColor && !host.querySelector(".folio-ribbon"),"inline style leaked");
  });

  await scenario("selection menus stay adjacent, and text editing offers a floating bar and slash commands", () => {
    const { host } = mount({ nodes: [note("text", 0, 0, "plain", { folio: { kind: "text" } })], edges: [] });
    selectAt(point(frame("text")));
    for (const label of [ui("文本类型", "Text type"), ui("字体与文字颜色", "Font and text color"), ui("边框", "Border"), ui("图层与尺寸", "Layers and dimensions")]) {
      const trigger = hostBar("single").querySelector('[aria-label="' + label + '"]');
      check(trigger, "missing command " + label);
      trigger.click();
      const panel = document.querySelector(".folio-card-popover,.fc-tool-popover");
      const a = trigger.getBoundingClientRect();
      const b = panel.getBoundingClientRect();
      const adjacent = Math.min(Math.abs(b.top - a.bottom), Math.abs(a.top - b.bottom)) <= 7;
      const card = frame("text").getBoundingClientRect();
      const outside = b.right <= card.left || b.left >= card.right || b.bottom <= card.top || b.top >= card.bottom;
      check(adjacent || outside, "panel opened away from " + label);
      key("Escape");
    }
    active.stage.focus();
    key("Enter");
    const input = frame("text").querySelector("textarea");
    const editorBar = host.querySelector(".folio-author-tools");
    check(editorBar && !frame("text").contains(editorBar), "format tools consumed card space");
    check(editorBar.hidden, "format toolbar appeared without a text selection");
    input.setSelectionRange(0, 3);
    input.dispatchEvent(new Event("select"));
    check(!editorBar.hidden, "format toolbar did not follow text selection");
    input.value = "plain\n/todo";
    input.setSelectionRange(input.value.length, input.value.length);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    const slash = host.querySelector(".folio-slash-menu");
    equal([...slash.querySelectorAll("button")].map(el => el.textContent), [ui("待办列表", "Task list")], "slash filter did not match action");
    const inputBox = input.getBoundingClientRect();
    const slashBox = slash.getBoundingClientRect();
    check(slashBox.top >= inputBox.top && slashBox.top < inputBox.top + 85, "slash menu was far from the clicked line");
    check(editorBar.hidden, "format toolbar stayed visible during slash completion");
    check(key("Enter"), "slash menu did not consume Enter");
    equal(input.value, "plain\n- [ ] ", "slash action left the command text or created the wrong block");
    key("Enter", { metaKey: true });
    equal([findNode("text").text, findNode("text").folio.markdown], ["plain\n- [ ] ", true], "text formatting did not save");
    check(!host.querySelector(".folio-author-tools,.folio-slash-menu"), "editor popovers leaked after commit");
    toolbar(ui("脑图", "Mind map"));
    const rail = [...host.querySelectorAll(".fc-tools button")].filter(el => !el.hidden).map(el => el.getAttribute("aria-label"));
    equal(rail.slice(rail.indexOf(ui("脑图", "Mind map")), rail.indexOf(ui("脑图", "Mind map")) + 4), [ui("脑图", "Mind map"), ui("看板", "Kanban"), ui("日历", "Calendar"), ui("容器", "Container")], "container order is wrong");
    check(!rail.includes(ui("色卡", "Color swatch")), "色卡 is still on the rail instead of in 更多");
    check(host.querySelector(`.fc-tools [aria-label="${ui("容器", "Container")}"] svg path`), "container is missing its divider icon");
    moreTool(ui("便签", "Sticky note"));
    const sticky = frame(selectedIds()[0]).querySelector(".folio-card-sticky");
    check(getComputedStyle(sticky).boxShadow !== "none", "sticky note has no paper shadow");
    key("Enter");
    const stickyInput = sticky.querySelector("textarea");
    stickyInput.value = "、h2";
    stickyInput.setSelectionRange(3, 3);
    stickyInput.dispatchEvent(new CompositionEvent("compositionend"));
    check(host.querySelector(`.folio-slash-menu [aria-label="${ui("二级标题", "Heading 2")}"]`), "sticky IME slash menu did not open");
    key("Enter");
    equal(stickyInput.value, "## ", "sticky slash action did not edit text");
    key("Enter", { metaKey: true });
  });

  await scenario("column typography previews, resets and undoes only the chosen field across its members", async () => {
    const { board, session } = mount({nodes:[
      {...group("col",0,0,264,320,"Title"),folio:{kind:"column",description:"Body",descriptionHeight:38}},
      note("first",12,94,"Alpha",{width:240,height:50,folio:{kind:"text",fontColor:"#123456",fontFamily:"mono"}}),
      note("last",12,156,"Bravo Charlie Delta",{width:240,height:50,folio:{kind:"note",foreign:8}}),
      note("outside",320,90,"Unaffected"),
    ],edges:[]});
    await Promise.resolve();
    const raw=session.doc.source;
    const inks=()=>["first","last","outside"].map(id=>getComputedStyle(frame(id).querySelector(".folio-card-body")).color);
    const before=inks();
    const open=()=>{
      board.select(["col"]);
      hostBar("single").querySelector(`[aria-label="${ui("字体与文字颜色", "Font and text color")}"]`).click();
      return document.querySelector(".folio-card-popover");
    };
    let panel=open();
    panel.querySelector(".folio-ribbon-tabs button").click();
    const chip=panel.querySelector(`.folio-ribbon-strip [aria-label="${ui("浅色 雾蓝", "Light colors Mist blue")}"]`);
    chip.dispatchEvent(new PointerEvent("pointerenter"));
    equal(inks(),["rgb(53, 86, 111)","rgb(53, 86, 111)",before[2]],"preview scope");
    equal(session.doc.source,raw,"preview wrote to the document");
    key("Escape",{},panel);
    equal(inks(),before,"child preview did not revert");
    panel=open();
    panel.querySelector(".folio-ribbon-reset").click();
    check(!findNode("first").folio.fontColor,"parent without colour could not reset a child");
    key("Escape",{},panel);
    board.history(false);
    equal(session.doc.source,raw,"undo lost the original child style");
    panel=open();
    panel.querySelector(`.folio-ribbon-strip [aria-label="${ui("浅色 雾蓝", "Light colors Mist blue")}"]`).click();
    equal(findNode("first").folio.fontFamily,"mono","ink overwrote family");
    panel.querySelector('[data-appearance-field="fontFamily"] [data-value="serif"]').click();
    panel.querySelector('[data-appearance-field="fontSize"] [data-value="32"]').click();
    await new Promise(resolve=>setTimeout(resolve,45));
    for (const id of ["col","first","last"]) {
      const folio=findNode(id).folio;
      equal([folio.fontColor,folio.fontFamily,folio.fontSize],["#35566F","serif",32],"missing field on "+id);
    }
    check(findNode("last").height>50 && findNode("last").folio.foreign===8,"content clipped or extension lost");
    equal(findNode("outside").folio,{kind:"note"},"outer card changed");
    equal(session.doc.undoStack.length,3,"expected one undo per field");
    for(let i=0;i<3;i++) board.history(false);
    equal(session.doc.source,raw,"undo did not restore column geometry and styles");
  });

  await scenario("an old container body shows as it was and becomes the first card on a double click", () => {
    const { host, session, board } = mount({ nodes: [
      { ...group("column", 0, 0, 220, 150, "Container"), folio: { kind: "column", foreign: 7, description: "容器说明", descriptionHeight: 38 } },
      { id: "inside", type: "text", text: "里面", x: 12, y: 94, width: 196, height: 34, folio: { kind: "text" } },
      note("member", 360, 40, "Move me"),
    ], edges: [] });
    const raw = session.doc.source;
    const content = frame("column").querySelector(".folio-column-description");
    check(content.textContent.includes("容器说明"), "an old container body was not shown");
    equal(session.doc.source, raw, "opening an old container body changed the file");
    content.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true }));
    const [card] = selectedIds();
    const made = findNode(card);
    equal(findNode("column").folio, { kind: "column", foreign: 7 }, "the body stayed on the container");
    equal([made.text, made.folio.kind, made.folio.markdown, made.x, made.y, made.width], ["容器说明", "text", true, 12, 56, 196],
      "the body did not become the container's first full-width card");
    check(findNode("inside").y >= made.y + made.height + 12, "the card below did not make room");
    check(frame(card).querySelector("textarea, .folio-live-editor"), "the new card did not start editing");
    key("Escape");
    board.history(false);
    equal(session.doc.source, raw, "undo did not give the body back in one step");
    // A dragged card goes in below the cards and shows where it lands.
    const source = point(frame("member"));
    const target = point(frame("column"), .55, .9);
    pointer("pointerdown", source);
    pointer("pointermove", target);
    check(!host.querySelector(".fc-column-drop").hidden, "container did not show an insertion line");
    pointer("pointerup", target);
    check(host.querySelector(".fc-column-drop").hidden, "container insertion line remained after release");
    check(findNode("member").y >= findNode("inside").y + findNode("inside").height, "member overlapped the cards");
  });

  await scenario("a double click on a card's edge fits the card to its content", () => {
    const { board } = mount({ nodes: [
      { id: "g", type: "group", x: 0, y: 0, width: 600, height: 500, label: "组" },
      note("m1", 40, 60, "一"),
      note("m2", 220, 180, "二"),
      { id: "t", type: "text", x: 700, y: 0, width: 400, height: 300, text: "| 列一 | 列二 |\n| --- | --- |\n| a | b |", folio: { kind: "table" } },
    ], edges: [] });
    const edge = (id, side) => (id === "g" ? board.resizeFrame : frame(id)).querySelector('.fc-resize[data-side="' + side + '"]')
      .dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true }));
    board.select(["g"]);
    edge("g", "se");
    equal(["x", "y", "width", "height"].map(k => findNode("g")[k]), [16, 36, 348, 258], "a group did not fit its members");
    board.select(["t"]);
    const before = findNode("t");
    edge("t", "s");
    check(findNode("t").height < before.height && findNode("t").x === before.x, "a table did not fit its cells: " + findNode("t").height);
    // The size panel and the shortcut fit a card too, all selected cards in one undo step.
    board.patch("t", { height: 400 });
    board.patch("g", { width: 700 });
    board.select(["t", "g"]);
    const depth = board.session.doc.undoStack.length;
    key("f", { metaKey: true, altKey: true, code: "KeyF" }, active.stage);
    check(findNode("t").height < 400 && findNode("g").width === 348, "the shortcut did not fit the selected cards: " + JSON.stringify([findNode("t").height, findNode("g").width, document.activeElement?.className]));
    equal(board.session.doc.undoStack.length, depth + 1, "fitting several cards took more than one undo step");
  });

  await scenario("right-click menus offer view, clipboard, layers, links and conversions for what was clicked", async () => {
    const tick = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms));
    const { host, session } = mount({ nodes: [
      { ...group("column", 0, 0, 260, 200, "Container"), folio: { kind: "column" } },
      { ...note("inner", 12, 56, "Inner"), height: 60 },
      { ...note("a", 400, 0, "Root\n  - one\n  - two"), height: 80 },
      { ...note("b", 400, 200, "x\ty\n1\t2"), height: 80 },
    ], edges: [{ id: "e", fromNode: "a", fromSide: "bottom", toNode: "b", toSide: "top", folio: { labelT: 0.25 } }] });
    const open = (id) => {
      const p = point(frame(id));
      frame(id).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: p.x, clientY: p.y, button: 2 }));
      return host.querySelector(".fc-tool-popover.fc-context-menu");
    };
    const labels = (menu) => [...menu.querySelectorAll("button.fc-context-choice")].map((b) => b.firstChild?.nextSibling?.textContent || b.textContent);
    const choose = (menu, label) => [...menu.querySelectorAll("button.fc-context-choice")].find((b) => b.textContent.startsWith(label)).click();

    let menu = open("a");
    check(menu?.getAttribute("aria-label") === ui("卡片菜单", "Card menu"), "a card's right click did not open the card menu");
    for (const label of [ui("缩放至此卡片", "Zoom to card"), ui("适应内容大小", "Fit to content"), ui("复制", "Copy"), ui("剪切", "Cut"), ui("粘贴", "Paste"), ui("建副本", "Duplicate"), ui("复制为纯文本", "Copy as plain text"), ui("置于顶层", "Bring to front"), ui("置于底层", "Send to back"), ui("新建相连卡片", "Create connected card"), ui("转换为表格", "Convert to table"), ui("转换为脑图", "Convert to mind map"), ui("删除卡片", "Delete card")])
      check(labels(menu).includes(label), "the card menu lacks " + label + ": " + labels(menu).join(","));
    check(!labels(menu).includes(ui("移出容器", "Remove from container")), "a free card offered to leave a container");
    check(menu.querySelector(".fc-menu-key")?.textContent, "menu items show no shortcuts");
    // Layers: to the back, then the front, one step each.
    let depth = session.doc.undoStack.length;
    choose(menu, ui("置于底层", "Send to back"));
    equal(session.doc.data.nodes.filter((n) => n.type !== "group").map((n) => n.id)[0], "a", "置于底层 did not send the card back");
    equal(session.doc.undoStack.length, depth + 1, "置于底层 took more than one step");
    // A connected card: one step, a new card on the right joined by a line.
    depth = session.doc.undoStack.length;
    choose(open("a"), ui("新建相连卡片", "Create connected card"));
    await tick();
    const made = selectedIds()[0];
    const card = findNode(made);
    check(card && card.x >= findNode("a").x + findNode("a").width + 40 && session.doc.data.edges.some((e) => e.fromNode === "a" && e.toNode === made), "新建相连卡片 did not add a joined card to the right: " + JSON.stringify({ made, card, edges: session.doc.data.edges, n: session.doc.data.nodes.map((n) => n.id) }));
    equal(session.doc.undoStack.length, depth + 1, "新建相连卡片 took more than one step");
    key("Escape");
    await tick();
    // Conversions: text to a mind map (outline), tab-separated text to a table.
    choose(open("a"), ui("转换为脑图", "Convert to mind map"));
    const map = findNode("a");
    equal([map.folio.kind, map.folio.mm.root.text, map.folio.mm.root.children.map((t) => t.text)], ["mindmap", "Root", ["one", "two"]], "转换为脑图 did not follow the outline");
    choose(open("b"), ui("转换为表格", "Convert to table"));
    equal([findNode("b").folio.kind, findNode("b").text.split("\n")[0].replace(/\s/g, "")], ["table", "|x|y|"], "转换为表格 did not split the tabs into cells");
    choose(open("b"), ui("转换为文本", "Convert to note"));
    equal(findNode("b").folio.kind, "note", "转换为文本 did not turn the table back into text");
    // In a container (picked through it), the card can leave it.
    active.board.select(["inner"]);
    menu = open("inner");
    choose(menu, ui("移出容器", "Remove from container"));
    await tick();
    check(findNode("inner").x >= 260, "移出容器 left the card inside");

    // Several cards: arrangement opens its panel in place.
    active.board.select(["a", "b"]);
    menu = open("a");
    equal(menu.getAttribute("aria-label"), ui("多选菜单", "Selection menu"), "a right click on a selection did not open the selection menu");
    choose(menu, ui("对齐与排列", "Align and arrange"));
    check(host.querySelector(`.fc-tool-popover[aria-label="${ui("排列", "Arrange")}"]`), "对齐与排列 did not open the arrange panel");
    active.board.closePopover();

    // A line: reverse swaps its ends and keeps where its label sits.
    active.board.select([], "e");
    active.board.rightMenu({ clientX: 300, clientY: 300 });
    menu = host.querySelector(".fc-tool-popover.fc-context-menu");
    equal(menu.getAttribute("aria-label"), ui("连线菜单", "Connection menu"), "a line's right click did not open the line menu");
    check(menu.querySelector('[aria-checked="true"]'), "the line menu does not mark the current path");
    choose(menu, ui("反向", "Reverse"));
    const edge = session.doc.data.edges.find((e) => e.id === "e");
    equal([edge.fromNode, edge.fromSide, edge.toNode, edge.toSide, edge.folio.labelT], ["b", "top", "a", "bottom", 0.75], "反向 did not swap the line's ends");
  });

  await scenario("a table inside a container answers its first press through the container", async () => {
    const { host } = mount({ nodes: [
      { ...group("column", 0, 0, 320, 260, "Container"), folio: { kind: "column" } },
      { id: "t", type: "text", x: 12, y: 56, width: 296, height: 180, text: "| 列一 | 列二 |\n| --- | --- |\n| a | b |", folio: { kind: "table" } },
    ], edges: [] });
    await new Promise((resolve) => setTimeout(resolve, 30));
    const cell = frame("t").querySelector("td, th");
    const shown = (axis) => getComputedStyle(frame("t").querySelector(".fc-table-add-" + axis)).display !== "none";
    check(!shown("row") && !shown("column"), "an unpicked table offered to add rows or columns");
    selectAt(point(cell));
    equal(selectedIds(), ["column"], "the first press on a table in a container did not pick the container");
    check(!shown("row"), "the table offered rows while its container was picked");
    selectAt(point(cell));
    equal(selectedIds(), ["t"], "a click on the table of a picked container did not pick the table");
    await new Promise((resolve) => setTimeout(resolve, 30));
    check(shown("row") && shown("column"), "a picked table did not offer to add rows and columns");
  });

  await scenario("a container stacks its body and full-width cards, and its + and end tab add text there", async () => {
    const tick = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms));
    const { host, session } = mount({ nodes: [
      { ...group("column", 0, 0, 260, 300, "Container"), folio: { kind: "column" } },
      { ...note("a", 12, 56, "A"), height: 60 },
      { ...note("b", 12, 128, "B"), height: 60 },
    ], edges: [] });
    const at = (p, type, init = {}) => document.elementFromPoint(p.x, p.y).dispatchEvent(type === "dblclick"
      ? new MouseEvent(type, { bubbles: true, cancelable: true, clientX: p.x, clientY: p.y, ...init })
      : new PointerEvent(type, { bubbles: true, cancelable: true, clientX: p.x, clientY: p.y, buttons: 0, ...init }));
    const hint = host.querySelector(".fc-column-hint");
    const plus = host.querySelector(".fc-column-plus");
    check(!host.querySelector(".fc-column-add-tab"), "a container still mounted an external add tab");
    // A container passed over offers nothing; picked, it shows no external controls.
    at(point(frame("column"), .8, .9), "pointermove");
    check(hint.hidden && plus.hidden, "an unselected container offered to add text");
    active.board.select(["column"]);
    check(hint.hidden && plus.hidden, "picking a container showed an insertion control before hover");

    // Above the first card: text as the first card (a container holds only cards, no body).
    const top = point(frame("column"), .8, 50 / 300);
    at(top, "pointermove");
    equal([hint.hidden, plus.hidden, plus.getAttribute("aria-label")], [false, false, ui("在此处添加文字", "Add text here")], "space above the cards does not offer text");
    plus.click();
    const first = selectedIds()[0];
    equal([findNode(first).y, findNode("column").folio.description], [56, undefined], "the + above the cards did not add a first card");
    key("Escape");
    await tick();
    check(!findNode(first), "the empty first card stayed");
    active.board.select(["column"]);
    // Below the last card: an in-container insertion line and +, which add text at the end.
    const below = point(frame("column"), .8, .9);
    at(below, "pointermove");
    equal([hint.hidden, plus.hidden], [false, false], "the end below the last card did not offer the insertion line and +");
    const colBox = frame("column").getBoundingClientRect();
    const hintBox = hint.getBoundingClientRect();
    const plusBox = plus.getBoundingClientRect();
    check(hintBox.left >= colBox.left && hintBox.right <= colBox.right && hintBox.top >= colBox.top && hintBox.bottom <= colBox.bottom,
      "the bottom insertion line extended outside the container");
    check(plusBox.left >= colBox.left && plusBox.right <= colBox.right && plusBox.top >= colBox.top && plusBox.bottom <= colBox.bottom,
      "the bottom + button extended outside the container");
    const depth = session.doc.undoStack.length;
    plus.click();
    const added = selectedIds()[0];
    const card = findNode(added);
    equal([card.folio.kind, card.x, card.y, card.width], ["text", 12, 200, 236], "the added text is not the container's next full-width item");
    check(frame(added).querySelector("textarea, .folio-live-editor"), "the added text is not being edited");
    key("Escape");
    await tick();
    check(!findNode(added) && session.doc.undoStack.length === depth && !session.doc.redoStack.length, "empty added text stayed or left an undo step");
    equal([findNode("column").height, findNode("b").y], [300, 128], "the container did not return to how it was");
    // A double click there still adds text at the end.
    active.board.select(["column"]);
    at(below, "dblclick");
    check(findNode(selectedIds()[0])?.y === 200, "a double click below the last card did not add text at the end");
    key("Escape");
    await tick();

    // Between the cards (or near a card's edge): a + on the line adds text in that slot.
    active.board.select(["column"]);
    at(point(frame("a"), .8, .95), "pointermove");
    check(!plus.hidden, "resting near the bottom edge of a card in the picked container showed no +");
    // Moving onto the + (its icon included) keeps it, and pressing it does not take it away.
    plus.querySelector("svg, path")?.dispatchEvent(new PointerEvent("pointermove", { bubbles: true }));
    check(!plus.hidden && !hint.hidden, "the + went away under the pointer");
    plus.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0 }));
    plus.click();
    const between = selectedIds()[0];
    const input = frame(between).querySelector("textarea");
    input.value = "插入的文字";
    key("Enter", { metaKey: true });
    await tick();
    const slot = findNode(between);
    equal([slot.y, slot.text], [128, "插入的文字"], "text did not land between the cards");
    check(slot.height < 48, "the added text kept blank space under its line: " + slot.height);
    check(findNode("b").y === 128 + slot.height + 12, "the next card did not move down");

    // Unselected, a press on a card inside the container picks the container; then the card.
    active.board.select([]);
    selectAt(point(frame("a")));
    equal(selectedIds(), ["column"], "the first press on a card inside the container did not pick the container");
    // Picked, a drag from one of its cards still moves the container, not the card.
    const grip = point(frame("a"));
    const was = [findNode("column").x, findNode("a").x];
    pointer("pointerdown", grip);
    document.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, buttons: 1, clientX: grip.x + 40, clientY: grip.y }));
    document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1, buttons: 0, clientX: grip.x + 40, clientY: grip.y }));
    const shift = findNode("column").x - was[0];
    equal([shift > 0, findNode("a").x - was[1], selectedIds().join()], [true, shift, "column"],
      "a drag from a card of the picked container did not move the container");
    // A click that does not move picks the card.
    selectAt(point(frame("a")));
    equal(selectedIds(), ["a"], "a press on a card of the selected container did not pick that card");
    check(host.querySelector(".fc-column-hint").hidden, "the insertion hint stayed during a press");

    // A narrower container narrows its cards.
    active.board.patch("column", { width: 200 });
    equal(["a", "b", between].map(id => findNode(id).width), [176, 176, 176], "cards did not follow the container's width");
  });

  await scenario("cards leave a container by a drag, and text brought in matches the body and added text", async () => {
    const tick = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms));
    const { board, host, session } = mount({ nodes: [
      { ...group("column", 0, 0, 260, 200, "Container"), folio: { kind: "column", description: "Body", descriptionHeight: 34 } },
      { id: "in", type: "text", text: "Inside", x: 12, y: 90, width: 236, height: 34, folio: { kind: "text" } },
      { id: "free", type: "text", text: "Free", x: 420, y: 40, width: 250, height: 140, folio: { kind: "text" } },
    ], edges: [] });
    const drag = (from, to) => {
      pointer("pointerdown", from);
      document.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, buttons: 1, clientX: to.x, clientY: to.y }));
      document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1, buttons: 0, clientX: to.x, clientY: to.y }));
    };
    // The body's text stands where the cards' text stands, and its band is as wide as they are.
    const body = frame("column").querySelector(".folio-column-description").getBoundingClientRect();
    const card = frame("in").getBoundingClientRect();
    check(Math.abs(body.left - card.left) < 1 && Math.abs(body.width - card.width) < 1,
      "the container body is not as wide as its cards: " + JSON.stringify([body.left, body.width, card.left, card.width]));
    const inset = (el) => parseFloat(getComputedStyle(el).paddingLeft);
    equal(inset(frame("column").querySelector(".folio-column-description")), inset(frame("in").querySelector(".folio-card-body")),
      "the container body's text does not line up with its cards' text");

    // A tall text card dragged in takes its lines' height, as text added there does.
    selectAt(point(frame("free"), .2, .2));
    drag(point(frame("free"), .2, .2), point(frame("column"), .5, .92));
    await tick();
    const brought = findNode("free");
    check(brought.width === 236 && brought.height < 48, "text dragged into the container kept its height: " + JSON.stringify(brought));
    const settled = session.doc.source;

    // Picked on its own, a card dragged out lands where it was let go, and the container closes up.
    board.select([]);
    selectAt(point(frame("in")));
    selectAt(point(frame("in")));
    equal(selectedIds(), ["in"], "a second press did not pick the card inside the container");
    const out = point(active.stage, .7, .8);
    drag(point(frame("in")), out);
    const left = findNode("in");
    check(left.x > 260 && !host.querySelector(".fc-column-drop:not([hidden])"), "the card dragged out went back into the container: " + JSON.stringify(left));
    equal(findNode("free").y, 90, "the container did not close up after the card left");
    board.history(false);
    equal(session.doc.source, settled, "undo did not put the card back in the container");
  });

  await scenario("drawing tool previews strokes, saves vectors, highlights, and erases with undo", () => {
    const { board, host, session } = mount({ nodes: [], edges: [] });
    toolbar(ui("画笔", "Pen"));
    const start = point(active.stage, .4, .4);
    const end = { x: start.x + 72, y: start.y + 29 };
    pointer("pointerdown", start);
    pointer("pointermove", end);
    check(host.querySelector(".fc-pen-live")?.getAttribute("d"), "pen had no live stroke");
    pointer("pointerup", end);
    const [drawing] = session.doc.data.nodes;
    equal(drawing.folio.kind, "drawing", "stroke did not save as a drawing");
    check(drawing.text.includes("<svg") && frame(drawing.id).querySelector(".folio-card-drawing svg path"), "stroke did not render or retain SVG projection");
    host.querySelector(`[aria-label="${ui("荧光笔", "Highlighter")}"]`).click();
    selectAt({ x: end.x, y: end.y + 50 });
    const highlight = session.doc.data.nodes.at(-1);
    check(highlight.folio.strokes[0].h, "highlighter did not persist its type");
    host.querySelector(`[aria-label="${ui("橡皮", "Eraser")}"]`).click();
    selectAt(start);
    check(!findNode(drawing.id) && findNode(highlight.id), "eraser affected the wrong stroke");
    key("Escape");
    board.history(false);
    check(findNode(drawing.id) && !host.querySelector(".fc-pen-live"), "undo or pen cleanup failed");
  });

  await scenario("the pen's options stand in a column beside the toolbar, level with the pen", () => {
    const { board, host } = mount({ nodes: [], edges: [] });
    toolbar(ui("画笔", "Pen"));
    const dock = host.querySelector(".fc-pen-dock");
    const d = dock.getBoundingClientRect(), rail = board.toolbar.getBoundingClientRect(), pen = board.penButton.getBoundingClientRect();
    check(!dock.hidden && d.height > d.width, "the pen dock is not a column");
    check(d.right <= rail.left && rail.left - d.right <= 12, "the pen dock does not stand beside the toolbar");
    const middle = (r) => r.top + r.height / 2;
    const stage = board.stage.getBoundingClientRect();
    check(Math.abs(middle(d) - middle(pen)) < 2 || d.top <= stage.top + 9 || d.bottom >= stage.bottom - 9, "the pen dock is not level with the pen button");
    check(dock.querySelector(".fc-pen-ink-dot"), "the ink colour shows no dot");
    dock.querySelector(".fc-pen-ink").click();
    const palette = host.querySelector(`.fc-tool-popover[aria-label="${ui("笔迹颜色", "Ink color")}"]`);
    check(palette && palette.getBoundingClientRect().right <= d.left + 1, "the ink palette did not open beside the dock: " + JSON.stringify({ p: palette?.getBoundingClientRect(), d, host: host.getBoundingClientRect() }));
    board.closePopover();
    board.setPreference("toolbarSide", "bottom");
    const row = dock.getBoundingClientRect();
    check(dock.dataset.axis === "row" && row.width > row.height && row.bottom <= board.toolbar.getBoundingClientRect().top, "with the toolbar at the bottom the dock is not a row above it");
    board.setPreference("toolbarSide", "right");
    toolbar(ui("画笔", "Pen"));
  });

  await scenario("pen strokes of one session join a nearby sketch", () => {
    const { session } = mount({ nodes: [], edges: [] });
    const drawings = () => session.doc.data.nodes.filter(node => node.folio?.kind === "drawing");
    const draw = (from, to) => {
      pointer("pointerdown", from);
      pointer("pointermove", to);
      pointer("pointerup", to);
    };
    toolbar(ui("画笔", "Pen"));
    const s = point(active.stage, .3, .3);
    draw(s, { x: s.x + 60, y: s.y + 10 });
    draw({ x: s.x + 10, y: s.y + 30 }, { x: s.x + 70, y: s.y + 40 });
    equal(drawings().length, 1, "a nearby stroke started a new card");
    equal(drawings()[0].folio.strokes.length, 2, "the nearby stroke did not join the sketch");
    equal([drawings()[0].width, drawings()[0].height], [drawings()[0].folio.vw, drawings()[0].folio.vh], "joined sketch was scaled");
    draw({ x: s.x + 420, y: s.y + 220 }, { x: s.x + 470, y: s.y + 230 });
    equal(drawings().length, 2, "a distant stroke joined the sketch");
    key("Escape");
    toolbar(ui("画笔", "Pen"));
    draw({ x: s.x + 20, y: s.y + 20 }, { x: s.x + 40, y: s.y + 25 });
    equal(drawings().length, 3, "a new pen session joined an older sketch");
    key("Escape");
  });

  await scenario("pen strokes are filled outlines and keep drawing adds to a resized sketch", () => {
    const { board, host, session } = mount({ nodes: [], edges: [] });
    const drawings = () => session.doc.data.nodes.filter(node => node.folio?.kind === "drawing");
    const draw = (from, to) => {
      pointer("pointerdown", from);
      pointer("pointermove", { x: (from.x + to.x) / 2, y: from.y + 6 });
      pointer("pointermove", to);
      pointer("pointerup", to);
    };
    toolbar(ui("画笔", "Pen"));
    const s = point(active.stage, .3, .3);
    draw(s, { x: s.x + 60, y: s.y + 10 });
    const path = frame(drawings()[0].id).querySelector(".folio-card-drawing svg path");
    check(path.getAttribute("fill") !== "none" && path.getAttribute("stroke") === "none", "pen stroke was not a filled outline");
    key("Escape");
    // Resize the sketch, then keep drawing into it from far away.
    const sketch = drawings()[0];
    board.commit(d => { const n = d.nodes.find(item => item.id === sketch.id); n.width *= 2; n.height *= 2; });
    board.select([sketch.id]);
    hostBar("single").querySelector(`[aria-label="${ui("继续画", "Continue drawing")}"]`).click();
    check(frame(sketch.id).classList.contains("is-pen-target"), "keep drawing did not mark its sketch");
    draw({ x: s.x + 400, y: s.y + 200 }, { x: s.x + 440, y: s.y + 210 });
    equal(drawings().length, 1, "keep drawing started a new card");
    const grown = drawings()[0];
    equal(grown.folio.strokes.length, 2, "keep drawing did not add the stroke");
    check(Math.abs(grown.width / grown.folio.vw - 2) < .02, "keep drawing lost the sketch's scale");
    key("Escape");
    check(!frame(sketch.id).classList.contains("is-pen-target"), "leaving the pen kept the mark");
  });

  await scenario("picture cards size from the picture, keep proportions, and take radius and shadow", async () => {
    const sheet = document.createElement("canvas");
    sheet.width = 200;
    sheet.height = 100;
    sheet.getContext("2d").fillRect(0, 0, 200, 100);
    window.testImages = { "Attachments/photo.png": sheet.toDataURL() };
    try {
      const { board, host } = mount({ nodes: [{ id: "p", type: "file", file: "Attachments/photo.png", x: 0, y: 0, width: 300, height: 200 }], edges: [] });
      const picture = () => frame("p").querySelector(".folio-file-preview");
      for (let i = 0; i < 100 && !picture()?.naturalWidth; i++) await new Promise(resolve => setTimeout(resolve, 10));
      check(picture()?.naturalWidth === 200, "picture did not load");
      board.select(["p"]);
      hostBar("single").querySelector(`[aria-label="${ui("图片", "Image")}"]`).click();
      const pick = (field, value) => {
        const option = host.querySelector(`.folio-card-popover [data-appearance-field="${field}"] [data-value="${value}"]`);
        check(option, "missing picture option " + field + "=" + value);
        option.click();
      };
      pick("imageSize", 1);
      equal([findNode("p").width, findNode("p").height], [226, 153], "original size did not fit the picture and its file name");
      pick("showName", false);
      equal([findNode("p").width, findNode("p").height, findNode("p").folio.showName], [200, 100, false], "hiding the name did not keep the picture size");
      check(frame("p").querySelector('.folio-card[data-image="bare"]') && !frame("p").querySelector(".folio-file-open"), "bare picture still shows its name");
      pick("imageSize", 0.5);
      equal([findNode("p").width, findNode("p").height], [100, 50], "half size did not apply");
      pick("radius", 14);
      pick("shadow", "soft");
      const card = frame("p").querySelector(".folio-card");
      equal([card.style.borderRadius, card.dataset.shadow], ["14px", "soft"], "radius or shadow did not render");
      check(host.querySelector('.folio-card-popover [data-appearance-field="radius"] [data-value="14"]').getAttribute("aria-pressed") === "true", "radius choice is not marked");
      key("Escape");
      board.select(["p"]);
      const drag = (side, dx) => {
        const from = point(frame("p").querySelector(`[data-side="${side}"]`));
        const to = { x: from.x + dx * board.camera.z, y: from.y };
        pointer("pointerdown", from);
        pointer("pointermove", to);
        pointer("pointerup", to);
      };
      drag("e", 100);
      equal([findNode("p").width, findNode("p").height], [200, 100], "picture did not keep its proportions");
      board.select(["p"]);
      hostBar("single").querySelector(`[aria-label="${ui("图片", "Image")}"]`).click();
      pick("lockRatio", false);
      key("Escape");
      board.select(["p"]);
      drag("e", 50);
      equal([findNode("p").width, findNode("p").height], [250, 100], "unlocked picture still kept its proportions");
      check(hostBar("single").querySelector(`[aria-label="${ui("打开图片", "Open image")}"]`), "bare picture has no open command");
    } finally {
      delete window.testImages;
    }
  });

  await scenario("picture captions are capsules, the file is replaced from a dialog, and the viewer opens over the board", async () => {
    const sheet = document.createElement("canvas");
    sheet.width = 200;
    sheet.height = 100;
    sheet.getContext("2d").fillRect(0, 0, 200, 100);
    const tall = document.createElement("canvas");
    tall.width = 100;
    tall.height = 200;
    tall.getContext("2d").fillRect(0, 0, 100, 200);
    window.testImages = { "Attachments/photo.png": sheet.toDataURL() };
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    try {
      const { board, host, stage, session } = mount({ nodes: [
        { id: "p", type: "file", file: "Attachments/photo.png", x: 0, y: 0, width: 200, height: 130,
          folio: { showName: false, caption: "黄昏的剪影", captionHeight: 30, crop: { x: 0, y: 0, w: 0.5, h: 1 } } },
      ], edges: [] });
      const picture = () => frame("p").querySelector("img.folio-file-preview");
      for (let i = 0; i < 100 && !picture()?.naturalWidth; i++) await wait(10);
      // The caption is a capsule under the picture, not a panel around it.
      const caption = frame("p").querySelector(".folio-media-desc");
      const look = getComputedStyle(caption), card = getComputedStyle(frame("p").querySelector(".folio-card"));
      check(parseFloat(look.borderTopLeftRadius) >= 10 &&
        Math.abs(caption.getBoundingClientRect().left - frame("p").querySelector("img.folio-file-preview").getBoundingClientRect().left) < 1.5,
        "caption is not a capsule at the picture's left");
      check(card.backgroundColor === "rgba(0, 0, 0, 0)" && card.boxShadow === "none", "the picture card still has a panel behind its caption");
      check(caption.getBoundingClientRect().width < frame("p").getBoundingClientRect().width - 20, "the caption capsule spans the card");
      // The magnifier sits on the picture's corner and opens the viewer over the board only.
      const zoom = frame("p").querySelector(".folio-media-zoom");
      frame("p").querySelector(".folio-card").dispatchEvent(new PointerEvent("pointerenter"));
      const pic = picture().getBoundingClientRect(), mark = zoom.getBoundingClientRect();
      check(mark.right <= pic.right + 1 && mark.bottom <= pic.bottom + 1 && mark.bottom > pic.bottom - 60, "the magnifier is not on the picture's corner");
      zoom.click();
      const viewer = host.querySelector(".fc-viewer");
      check(viewer && stage.contains(viewer), "the viewer did not open in the board");
      const outer = viewer.getBoundingClientRect(), board_ = stage.getBoundingClientRect();
      equal([outer.left, outer.top, outer.width, outer.height].map(Math.round), [board_.left, board_.top, board_.width, board_.height].map(Math.round), "the viewer is not the board's size");
      check(getComputedStyle(viewer.querySelector(".fc-viewer-picture")).objectViewBox?.startsWith("inset("), "the viewer does not show the crop");
      viewer.dispatchEvent(new WheelEvent("wheel", { deltaY: -200, bubbles: true, cancelable: true, clientX: outer.left + outer.width / 2, clientY: outer.top + outer.height / 2 }));
      const zoomed = viewer.querySelector(".fc-viewer-picture").style.transform;
      check(/scale\((?!1\))/.test(zoomed), "the wheel did not zoom the picture: " + zoomed);
      check(key("Escape", {}, viewer) && !host.querySelector(".fc-viewer"), "Escape did not close the viewer");
      // 更改文件 asks the system dialog; the new picture keeps the width and takes its proportions.
      const blob = await new Promise(resolve => tall.toBlob(resolve, "image/png"));
      board.pickFile = async (accept) => { equal(accept, "image/*", "the dialog was not limited to pictures"); return new File([blob], "tall.png", { type: "image/png" }); };
      board.select(["p"]);
      hostBar("single").querySelector(`[aria-label="${ui("更改文件", "Change file")}"]`).click();
      for (let i = 0; i < 100 && findNode("p").file === "Attachments/photo.png"; i++) await codecStep();
      const n = findNode("p");
      equal([n.file, n.width, n.height, n.folio.crop, n.folio.caption], ["Attachments/tall.png", 200, 430, undefined, "黄昏的剪影"], "the picture was not replaced in place");
      board.history(false);
      equal(findNode("p").file, "Attachments/photo.png", "replacing the file was not one undo step");
      check(session.doc.data.nodes.length === 1, "replacing the file added a card");
    } finally {
      delete window.testImages;
    }
  });

  await scenario("pictures crop, flip, take a link and a caption, show details, and GIFs pause and step", async () => {
    const sheet = document.createElement("canvas");
    sheet.width = 200;
    sheet.height = 100;
    sheet.getContext("2d").fillRect(0, 0, 200, 100);
    // A two-frame, 1×1 GIF (red, then blue), 100 ms a frame, looping.
    const gif = [0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0, 0x80, 0, 0, 255, 0, 0, 0, 0, 255,
      0x21, 0xFF, 0x0B, ...[..."NETSCAPE2.0"].map((c) => c.charCodeAt(0)), 3, 1, 0, 0, 0];
    for (const code of [[0x44, 0x01], [0x4C, 0x01]])
      gif.push(0x21, 0xF9, 4, 0, 10, 0, 0, 0, 0x2C, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, ...code, 0);
    gif.push(0x3B);
    window.testImages = {
      "Attachments/photo.png": sheet.toDataURL(),
      "Attachments/anim.gif": "data:image/gif;base64," + btoa(String.fromCharCode(...gif)),
    };
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    try {
      const { board, host, stage } = mount({ nodes: [
        { id: "p", type: "file", file: "Attachments/photo.png", x: 0, y: 0, width: 200, height: 100, folio: { showName: false } },
        { id: "g", type: "file", file: "Attachments/anim.gif", x: 400, y: 0, width: 120, height: 120, folio: { showName: false } },
      ], edges: [] });
      const picture = () => frame("p").querySelector("img.folio-file-preview");
      for (let i = 0; i < 100 && !picture()?.naturalWidth; i++) await wait(10);
      check(picture()?.naturalWidth === 200, "picture did not load");
      const z = board.camera.z;
      const crop = () => {
        board.select(["p"]);
        hostBar("single").querySelector(`[aria-label="${ui("裁剪", "Crop")}"]`).click();
        check(stage.classList.contains("is-cropping") && host.querySelector(".fc-crop"), "crop mode did not start");
      };
      const pull = (side, dx, dy) => {
        const from = point(host.querySelector(`.fc-crop-handle[data-side="${side}"]`));
        const to = { x: from.x + dx * z, y: from.y + dy * z };
        pointer("pointerdown", from);
        pointer("pointermove", to);
        pointer("pointerup", to);
      };
      const box = () => { const n = findNode("p"); return [n.x, n.y, n.width, n.height]; };
      crop();
      pull("nw", 50, 25);
      check(key("Enter"), "Enter did not apply the crop");
      check(!host.querySelector(".fc-crop") && !stage.classList.contains("is-cropping"), "crop mode stayed open");
      equal(box(), [50, 25, 150, 75], "the shown part did not stay in place");
      equal(findNode("p").folio.crop, { x: 0.25, y: 0.25, w: 0.75, h: 0.75 }, "crop not saved as fractions of the picture");
      check(picture().style.getPropertyValue("object-view-box").startsWith("inset(25%"), "the crop is not shown: " + picture().style.cssText);
      board.history(false);
      equal([...box(), findNode("p").folio.crop], [0, 0, 200, 100, undefined], "undo did not bring the whole picture back");
      crop();
      pull("e", -50, 0);
      key("Escape");
      equal([...box(), findNode("p").folio.crop], [0, 0, 200, 100, undefined], "Escape did not cancel the crop");
      // Flipped, the right half on screen is the picture's left half.
      board.select(["p"]);
      hostBar("single").querySelector(`[aria-label="${ui("图片", "Image")}"]`).click();
      const flipH = host.querySelector('.folio-card-popover [data-appearance-field="flip"] [data-value="h"]');
      flipH.click();
      equal([findNode("p").folio.flipH, flipH.getAttribute("aria-pressed"), picture().style.transform], [true, "true", "scale(-1, 1)"], "flip did not apply");
      key("Escape");
      crop();
      pull("w", 100, 0);
      host.querySelector('.fc-crop-bar .fc-crop-action.mod-cta').click();
      equal([...box(), findNode("p").folio.crop], [100, 0, 100, 100, { x: 0, y: 0, w: 0.5, h: 1 }], "a flipped crop is not in the picture's own coordinates");
      crop();
      [...host.querySelectorAll(".fc-crop-action")].find((b) => b.textContent === ui("还原", "Reset")).click();
      [...host.querySelectorAll(".fc-crop-action")].find((b) => b.textContent === ui("完成", "Finish")).click();
      equal([...box(), findNode("p").folio.crop], [0, 0, 200, 100, undefined], "reset did not show the whole picture in place");
      crop();
      host.querySelector('.fc-crop-bar [data-appearance-field="cropRatio"] [data-value="1:1"]').click();
      board.select([]);
      equal([...box(), findNode("p").folio.crop], [50, 0, 100, 100, { x: 0.25, y: 0, w: 0.5, h: 1 }], "a square preset or a press elsewhere did not apply");
      // A link strip and a caption become part of the card, in the same undo step as the edit.
      board.select(["p"]);
      hostBar("single").querySelector(`[aria-label="${ui("图片", "Image")}"]`).click();
      const link = host.querySelector(".folio-card-popover .folio-media-link-input");
      link.value = "example.com/a";
      link.dispatchEvent(new Event("change", { bubbles: true }));
      await wait(80);
      const strip = frame("p").querySelector(".folio-media-link");
      check(strip && strip.textContent === "example.com/a", "link strip missing");
      const stripStyle = getComputedStyle(strip);
      const stripOuter = Math.ceil(strip.offsetHeight + parseFloat(stripStyle.marginTop) + parseFloat(stripStyle.marginBottom));
      equal([findNode("p").folio.link, findNode("p").folio.captionHeight, findNode("p").height], ["https://example.com/a", stripOuter, 100 + stripOuter], "the card did not grow by the link strip");
      equal(picture().getBoundingClientRect().height / z, 100, "the picture changed size when the link came");
      board.history(false);
      equal([findNode("p").folio.link, findNode("p").folio.captionHeight, findNode("p").height], [undefined, undefined, 100], "undo needed two steps for the link");
      key("Escape");
      board.select(["p"]);
      hostBar("single").querySelector(`[aria-label="${ui("添加说明", "Add caption")}"]`).click();
      const editor = frame("p").querySelector(".folio-media-desc .folio-card-editor");
      check(editor, "caption editor did not open in the card");
      editor.value = "海边的傍晚";
      key("Enter", { metaKey: true }, editor);
      await wait(80);
      const desc = frame("p").querySelector(".folio-media-desc");
      check(!desc.hidden && desc.textContent.includes("海边的傍晚"), "caption not shown");
      const descStyle = getComputedStyle(desc);
      const descOuter = Math.ceil(desc.offsetHeight + parseFloat(descStyle.marginTop) + parseFloat(descStyle.marginBottom));
      equal([findNode("p").folio.caption, findNode("p").folio.captionHeight, findNode("p").height], ["海边的傍晚", descOuter, 100 + descOuter], "the card did not grow by the caption");
      // Details.
      board.select(["p"]);
      hostBar("single").querySelector(`[aria-label="${ui("信息", "Information")}"]`).click();
      const info = host.querySelector(".folio-card-popover .folio-info").textContent;
      for (const text of [ui("原始尺寸", "Original dimensions"), "200 × 100 px", "2:1", ui("裁剪后", "After cropping"), "100 × 100 px"]) check(info.includes(text), "details lack " + text + ": " + info);
      key("Escape");
      // GIF: a bar to pause, step and change speed; nothing is saved.
      const before = active.getDisk();
      let bar;
      for (let i = 0; i < 150 && !(bar = frame("g").querySelector(".folio-gif-bar")); i++) await codecStep();
      check(bar, "the GIF got no player bar");
      board.select(["g"]);
      check(bar.offsetWidth > 0, "the bar does not show on a selected GIF");
      check(bar.querySelector(".folio-gif-count").textContent === ui("2 帧", "2 frames"), "frame count: " + bar.textContent);
      bar.querySelector(`[aria-label="${ui("暂停", "Pause")}"]`).click();
      for (let i = 0; i < 100 && !/\d \/ 2/.test(bar.textContent); i++) await codecStep();
      equal(bar.dataset.state, "paused", "pause did not stop the GIF");
      const at = Number(bar.querySelector(".folio-gif-count").textContent.split(" / ")[0]);
      bar.querySelector(`[aria-label="${ui("下一帧", "Next frame")}"]`).click();
      for (let i = 0; i < 100 && bar.querySelector(".folio-gif-count").textContent === `${at} / 2`; i++) await codecStep();
      equal(bar.querySelector(".folio-gif-count").textContent, `${at % 2 + 1} / 2`, "stepping did not move one frame");
      check(!frame("g").querySelector("canvas.folio-file-preview").hidden && frame("g").querySelector("img.folio-file-preview").hidden, "the frame is not drawn in the picture's place");
      bar.querySelector(".folio-gif-rate").click();
      equal(bar.querySelector(".folio-gif-rate").textContent, "2×", "speed did not change");
      bar.querySelector(`[aria-label="${ui("播放", "Play")}"]`).click();
      equal(bar.dataset.state, "playing", "play did not resume");
      board.select(["g"]);
      hostBar("single").querySelector(`[aria-label="${ui("信息", "Information")}"]`).click();
      check(host.querySelector(".folio-card-popover .folio-info").textContent.includes(ui("2 帧", "2 frames")), "GIF details lack the frame count");
      key("Escape");
      equal(active.getDisk(), before, "GIF playback changed the file");
    } finally {
      delete window.testImages;
    }
  });

  await scenario("the settings use the canvas's hover tip: names for drawn choices, none for written ones or the preview", async () => {
    const pane = document.body.createDiv({cls:"fc-settings"});
    pane.style.cssText = "position:fixed;inset:0 auto auto 0;width:700px;height:640px;overflow:auto;background:white;z-index:200";
    const root = pane.createDiv();
    const life = new AbortController();
    const editor = window.folioModules.cardSettings.cardEditor(root,{settings:{cardDefaults:{},fontSize:16,canvasTheme:"system"}},()=>{});
    window.folioModules.tooltip.mountTooltips(pane, { signal: life.signal });
    const over = el => el.dispatchEvent(new PointerEvent("pointerover",{bubbles:true,pointerType:"mouse"}));
    const tip = el => { over(el); return pane.querySelector(".fc-tooltip")?.textContent ?? null; };
    try {
      equal(getComputedStyle(root.querySelector(".folio-bookmark")).getPropertyValue("--no-tooltip").trim(), "true", "a colour keeps the host's tip");
      const color = root.querySelector(".folio-bookmark");
      color.click();
      const recent = root.querySelector(".folio-ribbon-recent .folio-bookmark");
      over(recent);
      await new Promise(done => setTimeout(done,460));
      equal(pane.querySelector(".fc-tooltip")?.textContent, recent.getAttribute("aria-label"), "a recent colour, drawn without its name, has no tip");
      equal(tip(root.querySelector(".folio-ribbon-strip .folio-bookmark")), null, "a colour repeats the name written on it");
      const kind = root.querySelector('.fc-kind-row [data-value="table"]');
      equal(tip(kind), null, "a written choice repeats its words");
      kind.click();
      equal(tip(root.querySelector('.fc-matrix [data-row="4"][data-col="3"]')), "4 × 3", "a redrawn choice has no tip");
      // Obsidian draws the settings, then moves them to a window of their own.
      const frame = document.body.appendChild(document.createElement("iframe"));
      try {
        // Obsidian gives every window its element helpers.
        for (const name of ["createEl","createDiv","createSpan"]) frame.contentWindow.Node.prototype[name] = Node.prototype[name];
        frame.contentDocument.body.append(pane);
        const cell = root.querySelector('.fc-matrix [data-row="5"][data-col="2"]');
        over(cell);
        await new Promise(done => setTimeout(done,460));
        equal(pane.querySelector(".fc-tooltip")?.textContent, "5 × 2", "the settings lost their tips in another window");
        document.body.append(pane);
      } finally { frame.remove(); }
      check(!root.querySelector("[title]") && getComputedStyle(root).getPropertyValue("--no-tooltip").trim() === "true", "a native or host tip is left in the settings");
    } finally { life.abort(); editor.dispose(); pane.remove(); }
  });

  await scenario("settings rows wrap tiles and keep the background picker inside a narrow panel", () => {
    const { FolioSettingTab } = window.folioModules.settings;
    const { t } = window.folioModules.i18n;
    const tab = new FolioSettingTab({}, { manifest: { name: "Folio" }, settings: { language, canvasTheme: "system" } });
    const pane = tab.containerEl;
    pane.style.cssText = "width:316px;position:fixed;top:0;left:0";
    document.body.append(pane);
    try {
      const groups = tab.getSettingDefinitions();
      const render = (page, field) => {
        pane.dataset.page = page;
        const group = pane.createDiv({ cls: "fc-page-" + page });
        const settingEl = group.createDiv({ cls: "setting-item" });
        settingEl.style.display = "flex";
        settingEl.createDiv({ cls: "setting-item-info" });
        const controlEl = settingEl.createDiv({ cls: "setting-item-control" });
        const row = groups.flatMap(g => g.items).find(item => item.name === t(field));
        row.render({ settingEl, controlEl, addDropdown: () => controlEl.createEl("select") });
        return settingEl;
      };
      const languageRow = render("general", "settings.language.name");
      equal(getComputedStyle(languageRow).alignItems, "center", "language field lost its alignment");
      for (const [page, field] of [["cards", "settings.defaultFontSize"], ["canvas", "settings.grid"],
        ["canvas", "settings.canvasTheme"], ["canvas", "settings.backgroundColor"]]) {
        const row = render(page, field);
        equal(getComputedStyle(row).flexWrap, "wrap", field + " tiles do not wrap");
        equal(getComputedStyle(row.querySelector(".setting-item-control")).maxWidth, "100%", field + " control width");
      }
      const picker = pane.querySelector(".fc-ground-picker");
      check(picker.getBoundingClientRect().right <= pane.getBoundingClientRect().right, "background picker overflowed");
    } finally {
      pane.remove();
    }
  });

  await scenario("settings navigation covers the host inset and stays above scrolling choices", () => {
    const pane = document.body.createDiv({ cls: "vertical-tab-content fc-settings" });
    const fixture = document.head.appendChild(document.createElement("style"));
    fixture.textContent = ".vertical-tab-content { padding: 48px 32px; }";
    pane.style.cssText = "position:fixed;inset:0 auto auto 0;width:380px;height:300px;overflow:auto;background:white;z-index:200";
    try {
      pane.dataset.page = "cards";
      const nav = pane.createDiv({ cls: "setting-group fc-navigation" });
      const tabs = nav.createDiv({ cls: "fc-tabs" });
      const tab = tabs.createEl("button", { text: ui("卡片","Cards"), attr: { "aria-pressed":"true" } });
      const page = pane.createDiv({ cls: "setting-group fc-page-cards fc-card-editor-group" });
      const items = page.createDiv({ cls: "setting-items" });
      const row = items.createDiv({ cls: "setting-item fc-wide fc-card-defaults" });
      const content = row.createDiv({ cls:"setting-item-control" });
      content.style.cssText = "position:relative;z-index:100;height:1200px";
      const settings = { cardDefaults:{}, fontSize:16, canvasTheme:"system" };
      window.folioModules.cardSettings.cardEditor(content, { settings }, () => {});
      const select = content.createEl("select");
      select.createEl("option",{text:"English"});
      for (const mode of ["light","dark"]) {
        pane.parentElement.classList.add("theme-"+mode);
        for (const top of [0,100,270,450,860]) {
          pane.scrollTop = top;
          const r = nav.getBoundingClientRect();
          equal(r.top,pane.getBoundingClientRect().top,"gap above navigation");
          for (const y of [r.top+1,r.top+25,r.bottom-1])
            check(nav.contains(document.elementFromPoint(r.left+24,y)), "content crosses navigation");
        }
        check(parseFloat(getComputedStyle(tab).borderRadius)>0,"tab lost rounded corners");
        const regions = [...content.querySelectorAll(".fc-default-region")];
        equal(getComputedStyle(items).backgroundColor,"rgba(0, 0, 0, 0)","shared card settings background");
        for (const [i,region] of regions.entries()) {
          const heading = region.querySelector(".fc-region-head").getBoundingClientRect();
          const body = region.lastElementChild.getBoundingClientRect();
          check(body.top-heading.bottom >= 15,"heading joined to panel");
          if (i) check(heading.top-regions[i-1].getBoundingClientRect().bottom >= 23,"missing group whitespace");
        }
        const dropdown = getComputedStyle(select);
        check(parseFloat(dropdown.borderTopWidth)>=1 && dropdown.borderTopStyle==="solid" && parseFloat(dropdown.borderRadius)>0,"dropdown border missing");
        equal(pane.clientWidth,pane.scrollWidth,"narrow pane overflow");
        pane.parentElement.classList.remove("theme-"+mode);
      }
    } finally { pane.remove(); fixture.remove(); }
  });

  await scenario("live structure previews, file choices and fresh cards share creation defaults", () => {
    const { board, session } = mount({ nodes: [], edges: [] });
    const root = document.body.createDiv({cls:"fc-settings"});
    const settings = board.prefs;
    const editor = window.folioModules.cardSettings.cardEditor(root, {settings, setPreference(k,v){settings[k]=v;}}, () => {});
    const pick = (field,value) => root.querySelector(`[data-appearance-field="${field}"] [data-value="${value}"]`).click();
    const count = q => root.querySelectorAll(".fc-initial-host "+q).length;
    const before = session.doc.source;
    try {
      pick("kind","kanban");
      check(root.querySelector(".fc-initial-host").inert,"preview accepts edits");
      equal([count(".folio-kb-col"),count(".folio-kb-item")],[3,3],"kanban sample");
      pick("previewMode",false);
      equal(count(".folio-kb-item"),0,"sample tasks leaked");
      root.querySelector(".fc-lane-config > button").click();
      equal(count(".folio-kb-col"),4,"new lane missing");
      equal(board.cardFields("kanban").text.split("## ").length,5,"saved lanes");
      pick("kind","calendar");
      equal(count(".folio-cal-cell"),42,"month grid");
      pick("mode","week");
      equal([count(".folio-cal-cell"),board.cardFields("calendar").folio.mode],[7,"week"],"week grid");
      pick("kind","mindmap");
      pick("mapLayout","both");
      pick("section","theme");
      pick("mapTheme","vivid");
      equal(board.cardFields("mindmap").folio.mm.theme,"vivid","map theme");
      equal(board.cardFields("mindmap").folio.mm.layout,"both","map layout");
      pick("kind","table");
      root.querySelector('.fc-matrix [data-row="4"][data-col="3"]').click();
      equal([count("tr"),count("th")],[4,3],"table grid");
      pick("kind","image");
      pick("imageFrame","true");
      equal(count(".folio-file-open"),1,"file name");
      pick("kind","attachment");
      pick("embed",false);
      equal(count(".folio-file-markdown"),0,"hidden PDF");
      pick("kind","file");
      pick("noteView","body");
      equal(count(".fc-note-body-only"),1,"body only");
      pick("kind","link");
      pick("showTitle",false);
      pick("showDomain",false);
      check(root.querySelector(".folio-link-title").textContent.startsWith("https://"),"missing fallback link");
      equal(session.doc.source,before,"preview wrote to disk");
      pick("kind","table");
      const width = root.querySelector('[data-number="columnWidth"]');
      width.value = "150";
      width.dispatchEvent(new Event("change"));
      const id = board.add("table");
      const cells = frame(id).querySelectorAll("th");
      equal(cells.length,3,"new table ignored column count");
      check([...cells].every(c=>c.offsetWidth>=150),"initial column width ignored");
    } finally { editor.dispose(); root.remove(); }
  });

  await scenario("only newly inserted notes fit their first render and retain a usable open button", async () => {
    const {board,openLinks} = mount({nodes:[],edges:[]},{markdown:(_,el)=>{el.createDiv({text:"note"}).style.height="320px";}});
    board.prefs.cardDefaults = {file:{initial:{autoHeight:true,noteView:"body",newTab:true}}};
    const id = board.add({type:"file",file:reference.path});
    await new Promise(resolve=>setTimeout(resolve,40));
    const height = board.nodes.find(n=>n.id===id).height;
    check(height >= 320 && height < 400,"note height "+height);
    board.items.get(id).body.querySelector(".fc-note-open").click();
    equal(openLinks[0][2],true,"new tab");
    board.patch(id,{height:160},{redraw:true});
    await new Promise(resolve=>setTimeout(resolve,40));
    equal(board.nodes.find(n=>n.id===id).height,160,"manual resize overwritten");
  });

  await scenario("card settings share the palette, separate types and persist only deliberate choices", () => {
    const { board, session } = mount({ nodes: [], edges: [] });
    const root = document.body.createDiv({ cls: "fc-settings" });
    const settings = board.prefs;
    const plugin = { settings, setPreference(key, value) { settings[key] = value; board.applyPreferences(); } };
    const pick = (field, value) => root.querySelector(`[data-appearance-field="${field}"] [data-value="${value}"]`).click();
    const before = session.doc.source;
    try {
      window.folioModules.cardSettings.cardEditor(root, plugin, () => {});
      root.querySelector(".folio-ribbon-tabs button").click();
      const chip = root.querySelector(".folio-ribbon-strip .folio-bookmark");
      chip.dispatchEvent(new PointerEvent("pointerenter"));
      equal(settings.cardDefaults, {}, "hover changed defaults");
      chip.click();
      equal(settings.cardDefaults.note.palette, "folio-v1", "missing palette identity");
      pick("section","border");
      pick("border","none");
      check(!root.querySelector('[data-appearance-field="borderWidth"]'), "width visible without a border");
      pick("section","shape");
      pick("radius",14);
      pick("shadow","soft");
      pick("section","font");
      pick("fontSize",24);
      pick("kind","sticky");
      equal(settings.cardDefaults.sticky, undefined, "style bled into another kind");
      settings.canvasTheme = "dark";
      pick("section","shape");
      pick("shadow","none");
      equal(getComputedStyle(root.querySelector(".fc-default-preview .folio-card")).boxShadow, "none", "dark sticky shadow");
      root.querySelector(".fc-default-actions button").click();
      const kinds = [];
      const groups = [...root.querySelectorAll('.fc-kind-row')];
      equal(groups.length,4,"categories must all be visible");
      for (const group of groups) {
        const strip = group.querySelector('[data-appearance-field="kind"]');
        equal(strip.getAttribute("aria-label"),group.querySelector(".fc-kind-label").textContent,"unlabelled category");
        const values = [...strip.querySelectorAll("button")].map(b=>b.dataset.value);
        for (const id of values) {
          pick("kind",id);
          const selected = root.querySelectorAll('.fc-kind-row [aria-pressed="true"]');
          equal([selected.length,selected[0].dataset.value],[1,id],"single active card");
          equal(root.querySelector(".fc-style-bar strong").textContent,selected[0].textContent,"wrong editing context");
          check(root.querySelector(".fc-default-preview .folio-card"), "no preview " + id);
          const regions = [...root.querySelectorAll(".fc-default-region")];
          equal(regions.length,3,"card settings regions");
          [".fc-kind-row",".fc-default-preview",".fc-default-panel"].forEach((selector,i)=>{
            check(regions[i].querySelector(selector) && regions[i].getAttribute("aria-label"),"missing labelled group "+selector);
          });
          kinds.push(id);
        }
      }
      equal(new Set(kinds).size,17,"missing card types");
      equal(session.doc.source,before,"settings wrote to canvas");
      const fields = board.cardFields("note");
      equal([fields.folio.radius,fields.folio.shadow,fields.folio.fontSize,fields.folio.border],[14,"soft",24,"none"],"wrong style");
      equal(fields.color,settings.cardDefaults.note.color,"wrong background");
      pick("kind","note");
      root.querySelector(".fc-default-actions button").click();
      equal(settings.cardDefaults, {}, "reset failed");
      settings.fontSize = 24;
      pick("section","shape");
      pick("radius",14);
      root.querySelector(".fc-default-actions button:last-child").click();
      check(settings.cardDefaults.note, "reset before confirmation");
      root.querySelector(".fc-default-actions .mod-warning").click();
      equal([settings.cardDefaults,settings.fontSize],[{},16],"reset all failed");
      check(root.querySelector(".fc-default-preview"),"no preview after reset");
    } finally { root.remove(); }
  });

  await scenario("toolbar settings move tools between lists, order them and reset the open board", () => {
    const { board } = mount({ nodes: [], edges: [] });
    const root = document.body.createDiv();
    const settings = board.prefs;
    try {
      window.folioModules.toolSettings.renderTools(root, { settings, setPreference(key, value) { settings[key] = value; board.applyPreferences(); } });
      const calendar = () => root.querySelector('[data-kind="calendar"]');
      calendar().click();
      check(board.creationButtons.get("calendar").hidden, "tool still visible");
      root.querySelector(".fc-tool-preview button").click();
      check(!root.querySelectorAll(".fc-tool-preview")[1].hidden, "preview did not expand");
      calendar().click();
      calendar().dispatchEvent(new KeyboardEvent("keydown", { bubbles:true, altKey:true, key:"ArrowUp" }));
      equal(board.orderedTools().map(([id]) => id).slice(4,6), ["calendar","column"], "wrong keyboard order");
      const entry = calendar().closest(".fc-tool-entry");
      const lane = root.querySelectorAll(".fc-tool-list")[1];
      entry.dispatchEvent(new DragEvent("dragstart", {dataTransfer:new DataTransfer()}));
      lane.dispatchEvent(new DragEvent("dragover",{clientY:0}));
      lane.dispatchEvent(new DragEvent("drop"));
      equal(settings.hiddenTools[0],"calendar","drag order not saved");
      root.lastElementChild.click();
      equal([settings.hiddenTools,settings.toolOrder],[null,[]],"toolbar reset failed");
      check(!board.creationButtons.get("calendar").hidden,"reset did not refresh the board");
    } finally { root.remove(); }
  });

  await scenario("new card styles apply once and never restyle originals or duplicates", () => {
    const { board, session } = mount({ nodes: [note("old", 0, 0, "Alpha")], edges: [] });
    const before = session.doc.source;
    board.prefs.cardDefaults = { note: { border: "dashed", radius: 14, color: "3", fontSize: 20, shadow: "soft" },
      group: { borderWidth: 4 }, image: { radius: 24 }, drawing: { ink: "#123456" } };
    board.applyPreferences();
    equal(session.doc.source, before, "preference update wrote to the canvas");
    equal(board.pen.color, "#123456", "default pen did not update");
    const id = board.add("note");
    const card = frame(id).querySelector(".folio-card");
    equal([card.dataset.border,card.dataset.shadow,card.style.borderRadius], ["dashed","soft","14px"], "new note style");
    equal(board.nodes.at(-1).folio.fontSize, 20, "per-kind size");
    board.prefs.cardDefaults.note = { border: "none" };
    board.select([id]);
    board.duplicate();
    equal(board.nodes.at(-1).folio.border, "dashed", "copy used current defaults");
    board.select(["old",id]);
    board.group();
    equal(board.nodes.find(n => n.type === "group").folio.borderWidth,4,"group style");
    equal(board.cardFields({type:"file",file:"photo.png"}).folio.radius,24,"picture style");
  });

  await scenario("settings choose the double-click card, blank-drag panning and toolbar tools", () => {
    const { board, session, host } = mount({ nodes: [note("a", 0, 0, "Alpha")], edges: [] });
    const stage = active.stage;
    const dbl = (p) => document.elementFromPoint(p.x, p.y).dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, clientX: p.x, clientY: p.y }));
    board.prefs.doubleClick = "sticky";
    dbl(blankStage());
    equal(session.doc.data.nodes.at(-1).folio?.kind, "sticky", "double-click did not create the chosen card kind");
    board.prefs.doubleClick = "none";
    const count = session.doc.data.nodes.length;
    dbl(blankStage());
    equal(session.doc.data.nodes.length, count, "double-click created a card while set to create nothing");

    board.prefs.blankDrag = "pan";
    board.applyPreferences();
    equal(stage.dataset.blankDrag, "pan", "blank-drag preference not shown on the stage");
    board.select([]);
    const from = blankStage(), to = { x: from.x - 60, y: from.y - 40 };
    const before = { ...board.camera };
    pointer("pointerdown", from);
    document.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, buttons: 1, clientX: to.x, clientY: to.y }));
    document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1, buttons: 0, clientX: to.x, clientY: to.y }));
    equal([board.camera.x - before.x, board.camera.y - before.y], [-60, -40], "blank drag did not pan in pan mode");
    check(!host.querySelector(".fc-marquee"), "pan mode drew a selection box");
    const frameRect = frame("a").getBoundingClientRect();
    const a = { x: frameRect.left - 12, y: frameRect.top - 12 }, b = { x: frameRect.right + 12, y: frameRect.bottom + 12 };
    check(document.elementFromPoint(a.x, a.y) === stage || document.elementFromPoint(a.x, a.y)?.classList.contains("fc-world"), "no blank point before the card");
    const panned = { ...board.camera };
    pointer("pointerdown", a, { shiftKey: true });
    document.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, buttons: 1, clientX: b.x, clientY: b.y, shiftKey: true }));
    document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1, buttons: 0, clientX: b.x, clientY: b.y, shiftKey: true }));
    equal(board.camera, panned, "Shift-drag panned in pan mode");
    equal(selectedIds(), ["a"], "Shift-drag did not box-select in pan mode");
    board.prefs.blankDrag = "select";

    const shownTools = () => Array.from(host.querySelectorAll(".fc-tools-create button"), (button) => button.hidden ? null : button.getAttribute("aria-label")).filter(Boolean);
    equal(shownTools(), [ui("文本", "Note"), ui("表格", "Table"), ui("脑图", "Mind map"), ui("看板", "Kanban"), ui("日历", "Calendar"), ui("容器", "Container")], "the default rail is not the six main tools");
    // Hidden tools go to 更多, in the chosen order.
    board.prefs.hiddenTools = ["table", "swatch", "kanban"];
    board.prefs.toolOrder = ["swatch", "note", "kanban"];
    board.applyPreferences();
    equal(shownTools(), [ui("文本", "Note"), ui("脑图", "Mind map"), ui("日历", "Calendar"), ui("容器", "Container"), ui("便签", "Sticky note"), ui("提示框", "Callout"), ui("待办清单", "Checklist"), ui("库内笔记", "Vault note"), ui("文件", "File"), ui("网页链接", "Web link")], "hidden creation tools still show");
    host.querySelector(`.fc-tools [aria-label="${ui("更多", "More")}"]`).click();
    equal([...document.querySelectorAll(".fc-tool-popover .fc-menu-choice")].map((el) => el.textContent), [ui("色卡", "Color swatch"), ui("看板", "Kanban"), ui("表格", "Table")], "更多 does not list the hidden tools in order");
    equal(getComputedStyle(document.querySelector(".fc-tool-popover")).getPropertyValue("--no-tooltip").trim(), "true", "the 更多 menu shows its name as a tooltip");
    key("Escape");
    board.prefs.hiddenTools = ["note", "table", "mindmap", "kanban", "calendar", "column", "sticky", "callout", "checklist", "swatch", "file", "link"];
    board.applyPreferences();
    check(host.querySelector(".fc-tools-create").hidden, "an emptied creation section left a gap");
    board.prefs.hiddenTools = [];
    board.applyPreferences();
    check(host.querySelector(`.fc-tools [aria-label="${ui("更多", "More")}"]`).hidden, "更多 stayed with nothing in it");
    // A layout saved while notes and files were one tool keeps the note tool where the file tool is.
    const beside = () => { const order = board.orderedTools().map(([kind]) => kind); return order.indexOf("file") - order.indexOf("vault-note"); };
    board.prefs.toolOrder = ["file", "note", "link"];
    board.prefs.hiddenTools = ["link"];
    equal([board.toolHidden("vault-note"), beside()], [false, 1], "a file tool on the rail lost its note half");
    board.prefs.hiddenTools = ["file", "link"];
    equal(board.toolHidden("vault-note"), true, "the note tool appeared on a saved rail");
    board.prefs.toolOrder = ["vault-note", "note", "file", "link"];
    equal([board.toolHidden("vault-note"), beside()], [false, 2], "a layout saved since the split was overruled");
    board.prefs.hiddenTools = null;
    board.prefs.toolOrder = [];
    board.prefs.doubleClick = "text";
    board.applyPreferences();
  });

  await scenario("grid follows the camera and snapping aligns moves, resizes and placement", () => {
    const { board, host, session } = mount({ nodes: [note("a", 3, 7, "Alpha"), note("b", 400, 0, "Beta")], edges: [] });
    const stage = active.stage;
    equal(stage.dataset.grid, "dots", "default grid is not dots");
    board.camera = { x: 37, y: -5, z: 1 };
    board.transform();
    // Dots are centred on grid points: offset by half a step from the camera origin.
    equal(stage.style.backgroundPosition.split(" ").map(parseFloat), [7, 5], "grid does not follow the camera");
    check(!stage.style.cssText.includes("--fc-grid"), "the grid set custom properties every card would inherit");
    board.camera = { x: 0, y: 0, z: 0.25 };
    board.transform();
    equal(stage.style.backgroundSize.split(" ").map(parseFloat), [20, 20, 5, 5], "zoomed-out grid did not thin out, with the points between drawn faint");
    check(stage.dataset.gridFine, "the points between those drawn in full are not marked faint");
    // Each pitch keeps its own look when zoomed out: 16 is not drawn as 32.
    const drawn = (size, z) => {
      board.setPreference("gridSize", size);
      board.camera = { x: 0, y: 0, z };
      board.transform();
      return parseFloat(stage.style.backgroundSize);
    };
    for (const z of [0.3, 0.4, 0.6, 1]) {
      const sizes = [16, 20, 24, 32].map((size) => drawn(size, z));
      check(sizes.every((v, i) => !i || v > sizes[i - 1]) && Math.abs(sizes[3] / sizes[0] - 2) < 0.01,
        "grid pitches lost their proportions at zoom " + z + ": " + sizes.join(","));
    }
    board.setPreference("gridSize", 20);
    board.camera = { x: 0, y: 0, z: 1 };
    board.transform();
    toolbar(ui("背景", "Background"));
    host.querySelector('.fc-tool-popover [data-appearance-field="grid"] [data-value="lines"]').click();
    host.querySelector('.fc-tool-popover [data-appearance-field="snap"] [data-value="true"]').click();
    equal([stage.dataset.grid, stage.dataset.snap], ["lines", "true"], "grid menu did not apply");
    // The ground: a preset, then a colour of one's own from the system picker.
    const ground = stage.style.backgroundColor;
    host.querySelector('.fc-tool-popover [data-appearance-field="background"] [data-value="blue"]').click();
    check(stage.dataset.background === "blue" && stage.style.backgroundColor !== ground, "a background preset did not tint the board");
    const picker = host.querySelector(".fc-tool-popover input.fc-ground-picker");
    picker.value = "#223344";
    picker.dispatchEvent(new Event("input", { bubbles: true }));
    equal([stage.dataset.background, stage.style.backgroundColor], ["custom", "rgb(34, 51, 68)"], "a custom background colour did not apply");
    check(host.querySelector('.fc-tool-popover [data-appearance-field="background"] [data-value="custom"]').getAttribute("aria-pressed") === "true", "the custom swatch is not marked");
    host.querySelector('.fc-tool-popover [data-appearance-field="background"] [data-value=""]').click();
    equal(stage.dataset.background, "theme", "the theme background did not come back");
    key("Escape");
    const before = session.doc.source;
    board.select(["a"]);
    const from = point(frame("a"), .5, .5);
    pointer("pointerdown", from);
    pointer("pointermove", { x: from.x + 31 * board.camera.z, y: from.y + 12 * board.camera.z });
    pointer("pointerup", { x: from.x + 31 * board.camera.z, y: from.y + 12 * board.camera.z });
    equal([findNode("a").x, findNode("a").y], [40, 20], "move did not snap the corner to the grid");
    board.select(["a"]);
    const edge = point(frame("a").querySelector('[data-side="e"]'));
    pointer("pointerdown", edge);
    pointer("pointermove", { x: edge.x + 27 * board.camera.z, y: edge.y });
    pointer("pointerup", { x: edge.x + 27 * board.camera.z, y: edge.y });
    equal(findNode("a").x + findNode("a").width, 180, "resize did not snap the dragged edge");
    board.add("note", { x: 307, y: 211 });
    const added = session.doc.data.nodes.at(-1);
    check(added.x % 20 === 0 && added.y % 20 === 0, "placement did not snap: " + added.x + "," + added.y);
    toolbar(ui("背景", "Background"));
    host.querySelector('.fc-tool-popover [data-appearance-field="snap"] [data-value="false"]').click();
    key("Escape");
    check(session.doc.source !== before, "snapped edits were not saved");
  });

  await scenario("border connection points, free ends, duplicate edges and tool keys", () => {
    const { board, host, session } = mount({ nodes: [note("a", 0, 0, "Alpha"), note("b", 400, 0, "Beta")], edges: [] });
    const dots = host.querySelector(".fc-connect-dots");
    // Off by default: a selected card shows no points, even with the pointer by its edge.
    selectAt(point(frame("a")));
    const edgeBand = (id, side) => {
      const r = frame(id).getBoundingClientRect(), off = 14;
      return { right: { x: r.right + off, y: r.top + r.height / 2 }, bottom: { x: r.left + r.width / 2 + 30, y: r.bottom + off },
        top: { x: r.left + r.width / 2, y: r.top - off } }[side];
    };
    pointer("pointermove", edgeBand("a", "right"), { buttons: 0 });
    check(dots.hidden, "connection points showed with the setting off");
    board.prefs.connectHover = true;
    // On the border itself the pointer is still for resizing; outside it, a point shows.
    const r = frame("a").getBoundingClientRect();
    pointer("pointermove", { x: r.right + 2, y: r.top + r.height / 2 }, { buttons: 0 });
    check(dots.hidden, "a point showed on the border, where resizing is");
    pointer("pointermove", { x: r.right + 14, y: r.top + 4 }, { buttons: 0 });
    check(dots.hidden, "a point showed by the corner");
    // Only a selected card offers points.
    pointer("pointermove", edgeBand("b", "bottom"), { buttons: 0 });
    check(dots.hidden, "an unselected card showed a connection point");
    pointer("pointermove", edgeBand("a", "right"), { buttons: 0 });
    check(!dots.hidden, "no connection point in the band outside the right edge");
    const dot = dots.querySelector(".fc-connect-dot").getBoundingClientRect();
    check(Math.abs(dot.left + dot.width / 2 - r.right) < 2 && Math.abs(dot.top + dot.height / 2 - (r.top + r.height / 2)) < 2,
      "the point is not on the middle of the edge");
    // Press in the band and drag onto the other card.
    pointer("pointerdown", edgeBand("a", "right"));
    check(board.connecting, "pressing by the edge did not start a connection");
    pointer("pointermove", point(frame("b")));
    pointer("pointerup", point(frame("b")));
    check(!board.connecting, "the connection did not finish on the card");
    let edges = session.doc.data.edges;
    equal(edges.length, 1, "dragging from the edge made no edge");
    equal([edges[0].fromNode, edges[0].fromSide, edges[0].toNode], ["a", "right", "b"], "the edge did not start from that side");
    equal(board.activeEdge, edges[0].id, "the new edge was not selected");
    // Another line between the two is made (F-55); one on the very same two points is refused, and the
    // existing one is selected.
    board.select(["a"]);
    pointer("pointermove", edgeBand("a", "right"), { buttons: 0 });
    pointer("pointerdown", edgeBand("a", "right"));
    pointer("pointermove", point(frame("b")));
    pointer("pointerup", point(frame("b")));
    equal(session.doc.data.edges.length, 2, "a second connection between two cards was refused");
    board.history(false);
    const fixed = [{ id: "a", side: "right", t: 0.5 }, { id: "b", side: "left", t: 0.5 }];
    board.makeEdge(...fixed);
    equal(session.doc.data.edges.length, 2, "a line between fixed points was refused");
    const pinned = board.activeEdge;
    board.makeEdge(...fixed);
    equal([session.doc.data.edges.length, board.activeEdge], [2, pinned], "a line on top of another was made");
    board.history(false);
    board.select([], edges[0].id);
    equal(notices.splice(0), [ui("这两张卡片已经这样连接了", "These cards are already connected this way.")], "the refusal was not explained");
    equal(board.activeEdge, edges[0].id, "the existing connection was not selected");
    // Released on empty canvas, the line keeps a free end there.
    board.select(["b"]);
    const start = edgeBand("b", "bottom");
    const empty = { x: start.x, y: start.y + 160 };
    pointer("pointermove", start, { buttons: 0 });
    pointer("pointerdown", start);
    pointer("pointermove", empty);
    pointer("pointerup", empty);
    const lines = session.doc.data.folio?.lines || [];
    equal(lines.length, 1, "a release on empty canvas made no free line");
    equal([lines[0].fromNode, lines[0].fromSide, lines[0].toNode], ["b", "bottom", ""], "the free line is not attached to its start card only");
    check(Number.isFinite(lines[0].folio.to.x) && Number.isFinite(lines[0].folio.to.y), "the free end has no position");
    board.prefs.connectHover = false;
    // Tool keys: T arms text placement, V drops it, L toggles connecting, P the pen.
    board.select([]);
    active.stage.focus();
    check(key("t"), "T was not handled");
    equal(board.placement?.kind, "note", "T did not arm the text tool");
    key("v");
    check(!board.placement, "V did not return to selection");
    key("l");
    check(board.connecting, "L did not start connecting");
    key("l");
    check(!board.connecting, "L did not stop connecting");
    key("p");
    check(board.penMode, "P did not start the pen");
    key("Escape");
    check(!board.penMode, "Escape did not stop the pen");
    check(!key("t", { metaKey: true }), "a modified letter was taken as a tool key");
    const textTool = [...host.querySelectorAll(".fc-tool-button")].find((b) => b.getAttribute("aria-label") === ui("文本", "Note"));
    equal([textTool.getAttribute("aria-label"), textTool.dataset.key], [ui("文本", "Note"), "T"], "the tooltip does not name the key");
  });

  await scenario("arranging sorts, stacks and pushes cards; settings shape new cards, edges, toolbar and keys", () => {
    const { board, host, session } = mount({
      nodes: [note("c", 600, 300, "Cherry"), note("a", 300, 0, "apple"), note("b", 0, 200, "Banana")], edges: [],
    });
    const pick = (label) => {
      board.select(["a", "b", "c"]);
      hostBar("multiple").querySelector(`[aria-label="${ui("排列", "Arrange")}"]`).click();
      const button = host.querySelector('.fc-tool-popover button[aria-label="' + label + '"]');
      check(button, "the arrange panel has no " + label);
      button.click();
    };
    const reading = () => [...session.doc.data.nodes].sort((p, q) => p.y - q.y || p.x - q.x).map((n) => n.id);
    pick(ui("按名称", "By name"));
    equal(reading(), ["a", "b", "c"], "cards were not packed by name");
    equal([Math.min(...session.doc.data.nodes.map((n) => n.x)), Math.min(...session.doc.data.nodes.map((n) => n.y))], [0, 0], "the pack moved off the selection's corner");
    pick(ui("按名称", "By name"));
    equal(reading(), ["c", "b", "a"], "the same sort again did not reverse");
    pick(ui("向左推齐", "Push left"));
    equal(Math.min(...session.doc.data.nodes.map((n) => n.x)), 0, "pushing left left the selection's edge");
    pick(ui("堆叠", "Stack"));
    const stacked = session.doc.data.nodes;
    equal(stacked.map((n) => n.id), ["c", "a", "b"], "a stack did not keep the layer order on top");
    equal(stacked.map((n) => [n.x - stacked[0].x, n.y - stacked[0].y]), [[0, 0], [24, 24], [48, 48]], "the stack is not fanned out");
    board.history(false);
    equal(session.doc.data.nodes.map((n) => n.id), ["c", "a", "b"], "undo of the stack lost the card order");
    // Settings: font size and edge route for new things, toolbar side, size and order.
    board.setPreference("fontSize", 20);
    board.setPreference("edgeRoute", "elbow");
    board.setPreference("toolbarSide", "bottom");
    board.setPreference("toolbarSize", "large");
    board.setPreference("toolOrder", ["calendar", "note"]);
    const id = board.add("note", { x: 900, y: 0 });
    equal(findNode(id).folio, { kind: "note", fontSize: 20 }, "a new note did not take the default font size");
    board.makeEdge({ id: "a" }, { id: "b" });
    equal(session.doc.data.edges.at(-1).folio.route, "elbow", "a new edge did not take the default route");
    const tools = host.querySelector(".fc-tools");
    equal([tools.dataset.side, tools.dataset.size], ["bottom", "large"], "the toolbar did not move or resize");
    check(tools.offsetWidth > tools.offsetHeight, "a bottom toolbar is not horizontal");
    const order = [...tools.querySelectorAll(".fc-tools-create button")].map((b) => b.getAttribute("aria-label"));
    equal(order.slice(0, 3), [ui("日历", "Calendar"), ui("文本", "Note"), ui("表格", "Table")], "the creation tools did not follow the chosen order");
    // A remapped key runs its command; the old key no longer does.
    board.setPreference("shortcuts", { "tool-note": "Y" });
    board.select([]);
    active.stage.focus();
    key("t");
    check(!board.placement, "the old key still armed the text tool");
    key("y");
    equal(board.placement?.kind, "note", "the new key did not arm the text tool");
    key("Escape");
    const textTool = [...tools.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === ui("文本", "Note"));
    equal(textTool.dataset.key, "Y", "the tooltip kept the old key");
    check(!textTool.title, "a toolbar button still has a native title beside its tooltip");
    board.select(["a", "b", "c"]);
    check(key("ArrowLeft", { metaKey: true }), "Cmd+Left did not push the cards");
  });

  await scenario("option-drag copies the selection and leaves the originals", () => {
    const { board, host, session } = mount({ nodes: [note("a", 0, 0, "Alpha"), note("b", 200, 0, "Beta")], edges: [{ id: "e", fromNode: "a", toNode: "b" }] });
    board.select(["a", "b"]);
    const from = point(frame("a"));
    const to = { x: from.x + 50 * board.camera.z, y: from.y + 220 * board.camera.z };
    pointer("pointerdown", from, { altKey: true });
    pointer("pointermove", to, { altKey: true });
    equal(host.querySelectorAll(".fc-copy-ghost").length, 2, "copy drag showed no ghosts");
    check(active.stage.classList.contains("is-copying"), "copy drag cursor missing");
    pointer("pointerup", to, { altKey: true });
    const { nodes, edges } = session.doc.data;
    equal(nodes.length, 4, "option-drag did not copy both cards");
    equal([findNode("a").x, findNode("a").y], [0, 0], "option-drag moved the original");
    const copies = nodes.slice(2);
    equal(copies.map(n => [n.x, n.y, n.text]), [[50, 220, "Alpha"], [250, 220, "Beta"]], "copies did not land at the drop");
    equal(edges.length, 2, "internal edge was not copied");
    equal([...board.selected].sort(), copies.map(n => n.id).sort(), "copies were not selected");
    check(!host.querySelector(".fc-copy-ghost"), "ghosts were left behind");
    board.history(false);
    equal(session.doc.data.nodes.length, 2, "option-drag copy was not one undo step");
  });

  await scenario("text cards scale their type by the corner and fit their text on double-click", () => {
    const long = "Folio canvas keeps every byte of an untouched board.";
    const { board, session } = mount({ nodes: [
      { id: "t", type: "text", text: "Title", x: 0, y: 0, width: 200, height: 60, folio: { kind: "text", fontSize: 20 } },
      note("n", 500, 0, long, { width: 160, height: 300 }),
    ], edges: [] });
    board.select(["t"]);
    const corner = point(frame("t").querySelector('[data-side="se"]'));
    pointer("pointerdown", corner);
    pointer("pointermove", { x: corner.x + 100 * board.camera.z, y: corner.y });
    check(frame("t").querySelector(".folio-card").style.getPropertyValue("--folio-card-font-size") === "30px", "type did not scale live");
    pointer("pointerup", { x: corner.x + 100 * board.camera.z, y: corner.y });
    equal([findNode("t").width, findNode("t").height], [300, 90], "corner drag did not keep proportions");
    equal(findNode("t").folio.fontSize, 30, "corner drag did not scale the type");
    board.select(["t"]);
    const side = point(frame("t").querySelector('[data-side="e"]'));
    pointer("pointerdown", side);
    pointer("pointermove", { x: side.x + 40 * board.camera.z, y: side.y });
    pointer("pointerup", { x: side.x + 40 * board.camera.z, y: side.y });
    equal(findNode("t").folio.fontSize, 30, "side drag changed the type size");
    board.select(["n"]);
    const fit = (side) => frame("n").querySelector(`[data-side="${side}"]`).dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true }));
    fit("s");
    const fitted = findNode("n");
    check(fitted.width === 160 && fitted.height < 300 && fitted.height >= 30, "bottom double-click did not fit the height: " + fitted.height);
    // Every handle fits the same way as 适应内容大小: the width stays.
    board.select(["n"]);
    fit("w");
    equal([findNode("n").x, findNode("n").width, findNode("n").height], [500, 160, fitted.height], "a left double-click did not fit like 适应内容大小");
    equal(session.doc.data.nodes.length, 2, "double-click created a card");
  });

  await scenario("palettes and borders apply across table card and cell surfaces", () => {
    const { host } = mount({ nodes: [], edges: [] });
    toolbar(ui("表格", "Table"));
    const [id] = selectedIds();
    const initial = getComputedStyle(frame(id).querySelector(".folio-card")).backgroundColor;
    hostBar("single").querySelector(`[aria-label="${ui("卡片颜色", "Card color")}"]`).click();
    [...host.querySelectorAll(".folio-card-popover .folio-ribbon-tabs button")].at(-1).click();
    host.querySelector(`.folio-card-popover [aria-label="${ui("经典 紫", "Classic Violet")}"]`).click();
    equal([findNode(id).color, findNode(id).folio.palette], ["6", "classic"], "table color did not save");
    check(getComputedStyle(frame(id).querySelector(".folio-card")).backgroundColor !== initial, "table card fill did not render");
    equal(getComputedStyle(frame(id).querySelector('td')).backgroundColor, "rgba(0, 0, 0, 0)",
      "untinted cells cover the chosen table fill");
    key("Escape");
    hostBar("single").querySelector(`[aria-label="${ui("边框", "Border")}"]`).click();
    const border = host.querySelector('[data-appearance-field="border"]');
    border.querySelector('[data-value="dashed"]').click();
    check(frame(id).querySelector(".folio-card-frame rect[stroke-dasharray]"), "table border did not render");
    key("Escape");
    selectAt(point(frame(id).querySelector('[data-row="1"][data-col="1"]')));
    rightClick(frame(id).querySelector('[data-row="1"][data-col="1"]'));
    document.querySelector(`.fc-table-menu [aria-label="${ui("经典 绿", "Classic Green")}"]`).click();
    equal(findNode(id).folio.cellBg[1][1], "#45A66A", "cell palette replaced the card color or chose the wrong cell");
    equal(findNode(id).color, "6", "cell palette disturbed the card fill");
  });

  await scenario("table contextual tools respect the active range and open independent panels", () => {
    const { session } = mount({ nodes: [], edges: [] });
    toolbar(ui("表格", "Table"));
    const table = session.doc.data.nodes[0];
    const bar = hostBar("single");
    bar.querySelector(`[aria-label="${ui("行列", "Rows and columns")}"]`).click();
    const rows = document.querySelector(`.fc-table-menu[aria-label="${ui("行列", "Rows and columns")}"]`);
    check(rows && !rows.querySelector('input[type="color"]'), "row tools opened an unrelated palette");
    const data = parseMarkdownTable(table.text).grid;
    rows.querySelector('[data-insert="rows"] .fc-table-menu-insert-run').click();
    equal(parseMarkdownTable(findNode(table.id).text).grid.length, data.length + 1, "context row command did not add a row");
    check(!hostBar("single").querySelector(`[aria-label="${ui("格式", "Format")}"]`), "card toolbar still duplicates cell formatting");
    selectAt(blankStage());
    check(!document.querySelector(".fc-table-menu"), "deselection leaked a table popup");
  });

  await scenario("swatch controls act only on a selected swatch and its name follows the colour", () => {
    mount({ nodes: [{ id: "s", type: "text", x: 0, y: 0, width: 168, height: 168,
      text: "### 🎨 #4C8DAE\n群青", folio: { kind: "swatch", color: "#4C8DAE" } }], edges: [] });
    const shuffle = () => frame("s").querySelector('.folio-swatch-shuffle');
    const press = (el) => {
      const p = point(el);
      selectAt(p);
      el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1, clientX: p.x, clientY: p.y }));
    };
    equal(frame("s").querySelector(".folio-swatch-name").textContent, "群青", "swatch name strip is missing");
    press(shuffle());
    equal(findNode("s").folio.color, "#4C8DAE", "the press that selected the swatch also shuffled it");
    check(active.board.selected.has("s"), "pressing a swatch control did not select the swatch");
    press(shuffle());
    const after = findNode("s");
    check(after.folio.color !== "#4C8DAE", "random colour did not change the swatch");
    check(!Object.hasOwn(after.folio, "name") && /^### 🎨 #[0-9A-F]{6}\n\S[^\r\n]*$/.test(after.text), "automatic name was stored or the header broke: " + after.text);
    equal(frame("s").querySelector(".folio-swatch-code").textContent, after.folio.color, "swatch code did not repaint");
  });

  await scenario("placement previews name the card type and draw its shape", () => {
    const { board } = mount({ nodes: [], edges: [] });
    board.startPlacement("sticky", ui("便签", "Sticky note"));
    const ghost = document.querySelector(".fc-place-preview");
    equal(ghost.dataset.kind, "sticky", "placement preview does not know its card type");
    equal(ghost.querySelector(".fc-place-label").textContent, ui("便签", "Sticky note"), "placement preview has no type label");
    board.startPlacement("table", ui("表格", "Table"));
    equal(ghost.querySelectorAll(".fc-place-cell").length, 6, "table placement preview has no cells");
    const stage = active.stage, r = stage.getBoundingClientRect();
    stage.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }));
    check(ghost.getBoundingClientRect().width > 0, "placement preview did not follow the pointer");
    key("Escape", {}, stage);
    check(!board.placement, "Escape did not cancel placement");
    equal(ghost.getBoundingClientRect().width, 0, "placement preview stayed on the canvas after Escape");
    check(document.querySelector(`.fc-view-tools [aria-label="${ui("背景", "Background")}"] svg circle`), "the background tool lost its icon");
  });

  await scenario("selected cells get a floating format bar and cells render inline Markdown", () => {
    mount({ nodes: [{ id: "t", type: "text", x: 0, y: 0, width: 280, height: 120,
      text: "| 列一 | 列二 |\n| --- | --- |\n| 甲 | `乙` |", folio: { kind: "table" } }], edges: [] });
    const cell = (row, col) => frame("t").querySelector(`[data-row="${row}"][data-col="${col}"]`);
    const grid = () => parseMarkdownTable(findNode("t").text);
    const barButton = label => document.querySelector(`.fc-cellbar [aria-label="${label}"]`);
    check(cell(1, 1).querySelector("code"), "inline code did not render in a cell");
    check(!document.querySelector(".fc-cellbar"), "cell bar showed before any cell was selected");
    selectAt(point(cell(1, 0)));
    if (!document.querySelector(".fc-cellbar")) selectAt(point(cell(1, 0)));
    const bar = document.querySelector(".fc-cellbar");
    check(bar && !bar.hidden, "selecting a cell did not show the cell bar");
    const box = bar.getBoundingClientRect(), target = cell(1, 0).getBoundingClientRect();
    check(box.bottom <= target.top + 1, "cell bar does not sit above the selected cell");
    barButton(ui("粗体", "Bold")).click();
    equal(grid().grid[1][0], "**甲**", "bold did not wrap the cell");
    check(cell(1, 0).querySelector("strong"), "bold cell did not render bold");
    equal(barButton(ui("粗体", "Bold")).getAttribute("aria-pressed"), "true", "bold state is not shown");
    barButton(ui("粗体", "Bold")).click();
    equal(grid().grid[1][0], "甲", "bold did not unwrap");
    barButton(ui("居中", "Center")).click();
    equal(grid().align[0], "center", "alignment did not apply to the column");
    equal(barButton(ui("居中", "Center")).getAttribute("aria-pressed"), "true", "alignment state is not shown");
    barButton(ui("放大字号", "Increase font size")).click();
    equal(findNode("t").folio.fontSize, 14, "font step did not apply");
    barButton(ui("单元格底色", "Cell background color")).click();
    const fill = document.querySelector(`.fc-table-menu[aria-label="${ui("单元格底色", "Cell background color")}"]`);
    check(fill && !fill.querySelector("[data-insert]"), "fill menu did not open on its own");
    fill.querySelector(`[aria-label="${ui("经典 绿", "Classic Green")}"]`).click();
    equal(findNode("t").folio.cellBg[1][0], "#45A66A", "fill did not reach the selected cell");
    check(document.querySelector(".fc-cellbar"), "cell bar did not return after choosing a fill");
    selectAt(blankStage());
    check(!document.querySelector(".fc-cellbar"), "deselection left the cell bar behind");
  });

  await scenario("new swatch edits keep native Markdown readable; contextual actions follow selection", async () => {
    const { session, scheduled, getDisk } = mount({ nodes: [], edges: [] });
    moreTool(ui("色卡", "Color swatch"));
    const swatch = session.doc.data.nodes[0];
    equal([swatch.type, swatch.folio.kind], ["text", "swatch"], "new swatch changed legacy storage type");
    hostBar("single").querySelector(`[aria-label="${ui("编辑色卡", "Edit color swatch")}"]`).click();
    const form = document.querySelector('.folio-card-popover[data-tool="swatch"] form');
    const name = form.querySelector(`input[aria-label="${ui("色卡名称", "Swatch name")}"]`);
    const color = form.querySelector(`input[aria-label="${ui("色卡颜色", "Swatch color")}"]`);
    name.value = "海蓝";
    color.value = "#316A8F";
    color.dispatchEvent(new Event("input", { bubbles: true }));
    form.requestSubmit();
    equal([findNode(swatch.id).folio.color, findNode(swatch.id).folio.name], ["#316A8F", "海蓝"], "swatch form did not save");
    check(findNode(swatch.id).text.includes("海蓝") && findNode(swatch.id).text.includes("#316A8F"), "native Markdown projection is stale");
    await Promise.all(scheduled);
    equal(getDisk(), session.doc.source, "swatch did not reach disk");
    hostBar("single").querySelector(`[aria-label="${ui("建副本", "Duplicate")}"]`).click();
    equal(session.doc.data.nodes.length, 2, "duplicate did not duplicate this card");
    key("a", { metaKey: true }, active.stage);
    const multi = hostBar("multiple");
    check(multi.querySelector(`[aria-label="${ui("对齐", "Align")}"]`) && multi.querySelector(`[aria-label="${ui("群组", "Group")}"]`), "multi-select lacks layout tools");
    check(!multi.querySelector(`[aria-label="${ui("编辑色卡", "Edit color swatch")}"]`) && !document.querySelector(".folio-card-popover"), "old single-card actions survived selection change");
    multi.querySelector(`[aria-label="${ui("群组", "Group")}"]`).click();
    check(session.doc.data.nodes.some(n => n.type === "group"), "context grouping did not create a group");
  });

  await scenario("edge in a group is selectable by hit-testing and endpoint moves to another card", () => {
    const { session, host } = mount({
      nodes: [group("g", 0, 0, 650, 321, "Group"),
        note("a", 42, 85, "A"), note("b", 315, 85, "B"), note("c", 479, 155, "C")],
      edges: [{ id: "e", fromNode: "a", toNode: "b", fromSide: "right", toSide: "left" }]
    });
    const line = host.querySelector(".fc-hit");
    check(line, "edge line has no hit path");
    const midpoint = line.getPointAtLength(line.getTotalLength() / 2);
    const reached = selectAt(svgPoint(line, midpoint.x, midpoint.y));
    check(reached.classList.contains("fc-hit"), "group or another layer obscured the edge hit target");
    const ports = host.querySelectorAll(".fc-port");
    equal(ports.length, 3, "selected edge did not expose ports");
    const port = ports[1];
    const p = point(port);
    // The visible cap just outside the target card avoids its higher stacking layer.
    const start = { x: p.x - 3, y: p.y };
    const from = pointer("pointerdown", start);
    check(from.classList.contains("fc-port"), "target port is visually covered by a card");
    const target = point(frame("c"));
    pointer("pointermove", target);
    pointer("pointerup", target);
    equal(session.doc.data.edges.map(edge => [edge.id, edge.fromNode, edge.toNode]), [["e", "a", "c"]],
      "dragging the selected edge endpoint did not attach to the new card");

  });

  await scenario("connection tool tracks arbitrary grouped card edges and saves exact fixed or floating bindings", () => {
    const { board, host, session } = mount({
      nodes: [group("g", 164, -48, 514, 200, "Group"),
        note("a", 0, 0, "A"), note("b", 245, 0, "B"), note("c", 495, 0, "C")], edges: [],
    });
    board.select(["a", "b"]);
    toolbar(ui("连线", "Connection"));
    const button = host.querySelector(`.fc-tools [aria-label="${ui("连线", "Connection")}"]`);
    equal(button.getAttribute("aria-pressed"), "true", "connection mode did not activate");
    equal(session.doc.data.edges.length, 0, "the old selection created an edge");
    const pin = () => host.querySelector(".fc-connection-port[r]");
    check(!pin(), "port showed before hover");
    const hover = (p) => pointer("pointermove", p, { buttons: 0 });
    const start = point(frame("b"), 0, .22);
    start.x -= 3;
    check(hover(start).closest(".fc-frame").dataset.id === "g", "test point was not outside child over group");
    check(pin(), "hovering the source's boundary did not show a port");
    const y = pin().getAttribute("cy");
    hover({ ...start, y: start.y + 18 });
    check(pin().getAttribute("cy") !== y, "port did not follow the pointer along the same side");
    selectAt(start);
    equal(session.doc.data.edges.length, 0, "picking the start created a partial edge");
    const end = point(frame("c"), 1, .74);
    end.x += 4;
    hover(end);
    check(pin(), "hovering the destination boundary did not show a port");
    check(host.querySelector(".fc-connection-preview").getAttribute("d"), "connection preview is missing");
    selectAt(end);
    const [edge] = session.doc.data.edges;
    equal([edge.fromNode, edge.fromSide, edge.toNode, edge.toSide], ["b", "left", "c", "right"],
      "selected attachment sides did not persist");
    equal([edge.folio.fromT, edge.folio.toT], [.22, .74], "off-centre endpoint fractions did not persist");
    const route = board.routes.get(edge.id);
    equal([route.fromSide, route.toSide], ["left", "right"], "routing overrode deliberately selected sides");
    equal(button.getAttribute("aria-pressed"), "false", "connection mode stayed active after completion");
    check(!pin(), "connection point stayed visible after completion");
    toolbar(ui("连线", "Connection"));
    selectAt(point(frame("a")));
    key("Escape");
    equal(session.doc.data.edges.length, 1, "cancelling the connection added an edge");
    toolbar(ui("连线", "Connection"));
    const from = point(frame("a"));
    const to = point(frame("b"));
    pointer("pointerdown", from);
    pointer("pointermove", to);
    pointer("pointerup", to);
    const floating = session.doc.data.edges.at(-1);
    equal([floating.fromNode, floating.toNode, floating.folio], ["a", "b", { fromFloat: true, toFloat: true }],
      "dragging from card body to card body lost floating routing");
  });

  await scenario("tables separate card and cell selection, with quick additions and a vertical menu", () => {
    const { board, session } = mount({ nodes: [], edges: [] });
    toolbar(ui("表格", "Table"));
    const [id] = selectedIds();
    const grid = () => parseMarkdownTable(findNode(id).text).grid;
    const table = frame(id);
    const cell = table.querySelector('[data-row="1"][data-col="1"]');
    board.select([]);
    selectAt(point(cell));
    equal(selectedIds(), [id], "first click did not select the table");
    check(!table.querySelector(".fc-table-cell.is-selected"), "first click selected a cell");
    selectAt(point(cell));
    check(cell.classList.contains("is-active"), "second click did not select the cell");
    board.select([]);
    cell.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true }));
    check(table.querySelector('[data-row="1"][data-col="1"] textarea'), "double-click on an unselected table did not edit that cell");
    key("Escape");
    const clickAdder = (axis) => {
      const target = table.querySelector(".fc-table-add-" + axis);
      check(!target.hidden && target.offsetWidth > 0, "unavailable edge add button " + axis);
      const p = point(target);
      check(document.elementFromPoint(p.x, p.y) === target, "edge add button cannot be hit " + axis);
      target.click();
    };
    clickAdder("row");
    clickAdder("column");
    equal([grid().length, grid()[0].length], [3, 3], "quick add did not append both axes");
    equal(session.doc.undoStack.length, 3, "edge additions were not individual edits");
    check(!table.querySelector(".fc-table-more"), "the table still has its own options button");
    rightClick(table.querySelector('[data-row="0"][data-col="0"]'));
    const [first, second] = [...document.querySelectorAll(".fc-table-menu > button")];
    const a = first.getBoundingClientRect(), b = second.getBoundingClientRect();
    check(a.left === b.left && b.top >= a.bottom, "table menu is not a vertical action list");
  });

  await scenario("resized table frames follow font changes, history and cancelled previews", () => {
    const { board, session } = mount({ nodes: [], edges: [] });
    toolbar(ui("表格", "Table"));
    const [id] = selectedIds();
    const size = () => [frame(id).offsetWidth, frame(id).offsetHeight];
    function checkFit(label) {
      const n = findNode(id);
      equal(size(), [n.width, n.height], label + " frame differs from the saved dimensions");
      const viewport = frame(id).querySelector(".fc-table-viewport");
      check(viewport.scrollHeight <= viewport.clientHeight + 1, label + " clipped rows");
    }
    function widen(end) {
      const start = point(frame(id).querySelector('.fc-resize[data-side="e"]'));
      const to = { x: start.x + 56 * board.camera.z, y: start.y };
      const width = frame(id).offsetWidth;
      pointer("pointerdown", start);
      pointer("pointermove", to);
      check(frame(id).offsetWidth > width, "missing resize preview");
      pointer(end, to);
    }
    const before = session.doc.source;
    const initial = size();
    widen("pointerup");
    const manual = size();
    check(manual[0] > initial[0], "table did not widen");
    for (const font of [24, 10, 64, 10]) {
      selectAt(point(frame(id).querySelector('[data-row="0"][data-col="0"]')));
      rightClick(frame(id).querySelector('[data-row="0"][data-col="0"]'));
      const field = document.querySelector('.fc-table-menu [data-field="fontSize"]');
      field.value = String(font);
      field.dispatchEvent(new Event("change", { bubbles: true }));
      key("Escape", {}, field);
      equal(findNode(id).folio.fontSize, font, "font change failed");
      checkFit("font " + font);
    }
    for (let i = 0; i < 5; i++) board.history(false);
    equal(session.doc.source, before, "undo did not restore the original table");
    equal(size(), initial, "undo left the preview size");
    board.history(true);
    equal(size(), manual, "redo did not restore the resized frame");
    board.select([id]);
    const saved = session.doc.source;
    widen("pointercancel");
    equal(session.doc.source, saved, "cancel committed the preview");
    equal(size(), manual, "cancel left the preview size");
  });

  await scenario("new and pasted tables immediately persist heights measured from rendered content", () => {
    const { board, session } = mount({ nodes: [], edges: [] });
    function fittedTable() {
      const [id] = selectedIds();
      const el = frame(id);
      const card = el.querySelector(".fc-table-card");
      const table = card.querySelector(".fc-table");
      const css = getComputedStyle(card);
      const padding = parseFloat(css.paddingTop) + parseFloat(css.paddingBottom);
      // The table's box to the fraction of a pixel, so the card neither scrolls nor keeps space.
      const scale = card.getBoundingClientRect().width / card.offsetWidth;
      equal(findNode(id).height, Math.max(48, Math.ceil(table.getBoundingClientRect().height / scale + padding)), "card kept excess vertical space");
      return findNode(id).height;
    }
    toolbar(ui("表格", "Table"));
    const height = fittedTable();
    equal(session.doc.undoStack.length, 1, "auto-fitting added a separate history entry");
    board.select([]);
    check(clipboard("paste", { "text/plain": 'One\tTwo\n1\t"a\nb\nc"\n3\t4' }).handled, "TSV did not paste");
    check(fittedTable() > height, "multiline pasted content used the default table height");
    board.history(false);
    equal(session.doc.data.nodes.length, 1, "pasted table did not undo in one step");
    board.history(true);
    board.select([session.doc.data.nodes.at(-1).id]);
    check(fittedTable() > height, "redo lost the fitted table height");
  });

  await scenario("pasted lines of text stay text, and a wide pasted table wraps inside the view without scrollbars (F-20, F-30, F-31)", async () => {
    const tick = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms));
    const { board, session } = mount({ nodes: [], edges: [] });
    board.prefs.pasteText = "text";
    active.stage.focus();
    const lines = ui("第一行\n第二行\n第三行", "First line\nSecond line\nThird line");
    check(clipboard("paste", { "text/plain": lines }, active.stage).handled, "lines of text did not paste");
    const [made] = session.doc.data.nodes;
    equal([made.type, made.folio?.kind, made.text], ["text", "text", lines], "lines of text without tabs did not become the chosen text card");
    // The view less the tool rail on its side.
    const view = board.openViewport();
    check(view.width < board.viewport().width, "the open view does not leave out the tool rail");
    const scrolls = (id) => {
      const port = frame(id).querySelector(".fc-table-viewport");
      return [port.scrollWidth - port.clientWidth, port.scrollHeight - port.clientHeight];
    };
    // Nine columns of long values: as wide as most of the view at most, centred in it, its cells wrapped.
    board.select([]);
    active.stage.focus();
    const long = ui("一段比较长的单元格内容，会撑开整列", "a longer cell value that widens its column");
    const grid = [Array.from({ length: 9 }, (_, i) => "C" + (i + 1)), ...[0, 1].map(() => Array(9).fill(long))];
    check(clipboard("paste", { "text/plain": grid.map((row) => row.join("\t")).join("\n") }, active.stage).handled, "TSV did not paste");
    await tick();
    const wide = session.doc.data.nodes.at(-1);
    const limit = Math.max(320, Math.min(900, Math.floor(view.width * .8)));
    check(wide.folio.kind === "table" && wide.width <= limit + 1 && wide.folio.tableWrap === true,
      "a wide pasted table was not held to the view: " + JSON.stringify([wide.width, limit, wide.folio.tableWrap]));
    check(wide.x >= view.x - 1 && wide.x + wide.width <= view.x + view.width + 1, "the pasted table runs out of the view");
    equal(scrolls(wide.id), [0, 0], "the wrapped table scrolls inside its card");
    // Nine short columns, three rows: as wide as its cells, no scrollbar either way.
    board.select([]);
    active.stage.focus();
    const short = [Array.from({ length: 9 }, (_, i) => "H" + (i + 1)), ...[1, 2].map((r) => Array.from({ length: 9 }, (_, i) => r + "." + i))];
    check(clipboard("paste", { "text/plain": short.map((row) => row.join("\t")).join("\n") }, active.stage).handled, "short TSV did not paste");
    await tick();
    const small = session.doc.data.nodes.at(-1);
    check(!small.folio.tableWrap, "a table that fits the view wrapped its cells");
    equal(scrolls(small.id), [0, 0], "a 9 by 3 table scrolls inside its card");
  });

  await scenario("fit to content gives a table its cells' size: narrower, shorter, or wrapped at the limit (F-23)", () => {
    const long = ui("很长的单元格内容。", "A long cell value. ").repeat(12);
    const { board, host } = mount({ nodes: [
      { id: "s", type: "text", x: 0, y: 0, width: 700, height: 400, text: "| a | b |\n| --- | --- |\n| 1 | 2 |", folio: { kind: "table" } },
      { id: "l", type: "text", x: 0, y: 500, width: 300, height: 100, text: "| a | b |\n| --- | --- |\n| " + long + " | " + long + " |", folio: { kind: "table" } },
    ], edges: [] });
    const scrolls = (id) => {
      const port = frame(id).querySelector(".fc-table-viewport");
      return [port.scrollWidth - port.clientWidth, port.scrollHeight - port.clientHeight];
    };
    board.select(["s"]);
    frame("s").querySelector('.fc-resize[data-side="e"]').dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true }));
    const s = findNode("s");
    check(s.width < 300 && s.height < 120 && s.x === 0 && s.y === 0, "a small table in a big card did not close round its cells: " + JSON.stringify(s));
    equal(scrolls("s"), [0, 0], "the fitted small table scrolls");
    board.fitSelectedToContent(["l"]);
    const l = findNode("l");
    check(l.width <= 900 && l.width > 300 && l.folio.tableWrap === true, "a long table did not wrap at the width limit: " + JSON.stringify([l.width, l.folio]));
    equal(scrolls("l"), [0, 0], "the fitted wrapped table scrolls");
    board.history(false);
    check(!findNode("l").folio?.tableWrap && findNode("l").width === 300, "undo did not restore the table's size and layout");
    // Near the right of the view: the card widens only as far as the view, clear of the tool rail.
    const view = board.openViewport();
    const x = Math.round(view.x + view.width - 424);
    board.patch("l", { x });
    board.fitSelectedToContent(["l"]);
    const near = findNode("l");
    check(near.x === x && near.x + near.width <= view.x + view.width && near.width >= 300 && near.folio.tableWrap === true,
      "a fitted table ran past the right of the view: " + JSON.stringify([near.x, near.width, view.x + view.width]));
    equal(scrolls("l"), [0, 0], "the table fitted to the view scrolls");
    const rail = host.querySelector(".fc-tools").getBoundingClientRect();
    check(frame("l").getBoundingClientRect().right <= rail.left, "the fitted table runs under the tool rail");
  });

  await scenario("a table's right click is the card's menu until a cell of the picked table is clicked (F-21, F-22)", () => {
    const { board, host } = mount({ nodes: [
      { id: "t", type: "text", x: 0, y: 0, width: 300, height: 160, text: "| a | b |\n| --- | --- |\n| 1 | 2 |", folio: { kind: "table" } },
      note("n", 400, 0, "Note"),
    ], edges: [] });
    const cardMenu = () => host.querySelector(".fc-tool-popover.fc-context-menu");
    const labels = (menu) => [...menu.querySelectorAll("button")].map((b) => b.textContent);
    const zoom = ui("缩放至此卡片", "Zoom to card"), fit = ui("适应内容大小", "Fit to content");
    const cell = () => frame("t").querySelector('[data-row="1"][data-col="1"]');
    rightClick(cell());
    equal(selectedIds(), ["t"], "a right click did not pick the table");
    check(cardMenu() && !document.querySelector(".fc-table-menu"), "a table not yet picked opened its cells' menu");
    check([zoom, fit].every((label) => labels(cardMenu()).some((text) => text.startsWith(label))), "the table's card menu lacks zoom or fit");
    key("Escape");
    // Picked, with no cell picked in it: still the card's menu, also by Ctrl+click on a Mac.
    rightClick(cell());
    check(cardMenu() && !document.querySelector(".fc-table-menu"), "a picked table with no cell picked opened its cells' menu");
    key("Escape");
    pointer("pointerdown", point(cell()), { ctrlKey: true });
    rightClick(cell());
    pointer("pointerup", point(cell()), { ctrlKey: true });
    check(cardMenu() && !board.items.get("t").ctrl.selectionState().cells, "Ctrl+click on the table picked a cell");
    key("Escape");
    // With a cell picked: the cells' menu, which ends with the card's view and size.
    selectAt(point(cell()));
    rightClick(cell());
    const cells = document.querySelector(".fc-table-menu");
    check(cells, "a cell of the picked table did not open its menu");
    check([zoom, fit].every((label) => labels(cells).includes(label)), "the cells' menu lacks zoom or fit: " + labels(cells));
    key("Escape", {}, cells.querySelector("button"));
    check(!document.querySelector(".fc-table-menu"), "Escape left the cells' menu open");
    // The card's padding, outside the cells: the card menu.
    const shell = frame("t").querySelector(".fc-table-card");
    const box = shell.getBoundingClientRect();
    rightClick(shell, { x: box.left + box.width / 2, y: box.bottom - 3 });
    check(cardMenu() && !document.querySelector(".fc-table-menu"), "the table's padding opened its cells' menu");
    key("Escape");
    // In a wider selection: the selection's menu, the selection kept.
    board.select(["t", "n"]);
    rightClick(cell());
    equal(selectedIds(), ["n", "t"], "a right click on the table broke up the selection");
    check(cardMenu() && !document.querySelector(".fc-table-menu"), "a table in a selection opened its cells' menu");
  });

  await scenario("a dragged container rises with its cards over other cards while it moves (F-24)", () => {
    mount({ nodes: [
      { ...group("c", 0, 0, 260, 200, "Container"), folio: { kind: "column" } },
      { id: "in", type: "text", text: "Inside", x: 12, y: 56, width: 236, height: 34, folio: { kind: "text" } },
      note("o", 400, 0, "Other"),
    ], edges: [] });
    const z = (id) => Number(getComputedStyle(frame(id)).zIndex);
    const from = point(frame("c"), .5, .1);
    pointer("pointerdown", from);
    document.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, buttons: 1, clientX: from.x + 60, clientY: from.y + 10 }));
    check(frame("c").classList.contains("is-drag-unit") && frame("in").classList.contains("is-drag-unit"), "the container and its card did not rise together");
    check(z("c") > z("o") && z("in") > z("c"), "the dragged container is not over the other card, under its own: " + [z("c"), z("in"), z("o")]);
    document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1, buttons: 0, clientX: from.x + 60, clientY: from.y + 10 }));
    check(!active.host.querySelector(".is-drag-unit"), "the lift stayed after the drag");
    check(findNode("c").x > 0 && findNode("in").x > 12, "the container did not move with its card");
  });

  await scenario("a press on a mind map topic moves the map, a click on its open space shows the card picked (F-25)", () => {
    const { host } = mount({ nodes: [{
      id: "map", type: "text", x: 0, y: 0, width: 470, height: 220, text: "Root",
      folio: { kind: "mindmap", ox: 70, oy: 105, mm: { layout: "right", root: { id: "root", text: "Root", children: [
        { id: "a", text: "Alpha", children: [] }, { id: "b", text: "Beta", children: [] },
      ] } } },
    }], edges: [] });
    const topic = (id) => host.querySelector('[data-topic-id="' + id + '"] .folio-map-topic-text');
    const before = findNode("map");
    const from = point(topic("a"));
    pointer("pointerdown", from);
    document.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, buttons: 1, clientX: from.x + 80, clientY: from.y + 40 }));
    check(!document.querySelector(".folio-topic-ghost"), "a press on a topic not picked dragged the branch");
    document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1, buttons: 0, clientX: from.x + 80, clientY: from.y + 40 }));
    const after = findNode("map");
    check(after.x > before.x && after.y > before.y && after.folio.mm.root.children.length === 2, "the map did not move whole: " + JSON.stringify([after.x, after.y]));
    equal(selectedIds(), ["map"], "the moved map is not picked");
    // A topic clicked, then open space: the card's own frame again.
    const at = point(topic("a"));
    selectAt(at);
    topic("a").dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: at.x, clientY: at.y }));
    const body = frame("map").querySelector(".fc-card");
    check(body.classList.contains("has-active-topic"), "clicking a topic did not pick it");
    const blank = point(frame("map"), .97, .06);
    check(!document.elementFromPoint(blank.x, blank.y).closest("[data-topic-id]"), "test point is on a topic");
    document.elementFromPoint(blank.x, blank.y).dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: blank.x, clientY: blank.y }));
    check(!body.classList.contains("has-active-topic") && !host.querySelector('[data-topic-id][data-active="true"]'), "a click on open space kept the topic picked");
    equal(selectedIds(), ["map"], "a click on open space dropped the card");
  });

  await scenario("a whole mind map dragged onto another map's topic joins it there; topics show no hover tip (F-25)", () => {
    const { board, host, session } = mount({ nodes: [
      { id: "map", type: "text", x: 0, y: 0, width: 470, height: 220, text: "Root",
        folio: { kind: "mindmap", ox: 70, oy: 105, mm: { layout: "right", root: { id: "root", text: "Root", children: [
          { id: "a", text: "Alpha", children: [] },
        ] } } } },
      { id: "part", type: "text", x: 0, y: 320, width: 300, height: 120, text: "Beta",
        folio: { kind: "mindmap", ox: 40, oy: 50, mm: { layout: "right", root: { id: "b", text: "Beta", children: [
          { id: "b1", text: "Leaf", children: [] },
        ] } } } },
      note("n", 600, 320, "Linked"),
    ], edges: [{ id: "e", fromNode: "n", toNode: "part", fromSide: "left", toSide: "right" }] });
    const topic = (id) => host.querySelector('[data-topic-id="' + id + '"]');
    equal(getComputedStyle(topic("a")).getPropertyValue("--no-tooltip").trim(), "true", "a topic still shows the host's hover tip");
    board.select(["part"]);
    const from = point(topic("b"));
    const to = point(topic("a"));
    pointer("pointerdown", from);
    document.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, buttons: 1, clientX: to.x, clientY: to.y }));
    check(topic("a").classList.contains("is-reparent-target"), "the topic under the dragged map was not marked");
    const depth = session.doc.undoStack.length;
    document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1, buttons: 0, clientX: to.x, clientY: to.y }));
    check(!findNode("part") && !host.querySelector(".is-reparent-target"), "the dragged map's card stayed");
    const alpha = findNode("map").folio.mm.root.children[0];
    equal([alpha.id, alpha.children.map((t) => t.id), alpha.children[0]?.children.map((t) => t.id)], ["a", ["b"], ["b1"]], "the map did not join the topic whole");
    equal(session.doc.data.edges.map((e) => [e.fromNode, e.toNode]), [["n", "map"]], "the line to the joined map was not kept");
    equal([selectedIds(), session.doc.undoStack.length], [["map"], depth + 1], "the join was not one step onto the picked map");
    board.history(false);
    check(findNode("part") && findNode("map").folio.mm.root.children[0].children.length === 0, "undo did not take the map back out");
  });

  await scenario("a container's body keeps its recorded height while hidden, shown again or restyled; only a resize refits it", async () => {
    const body = "A body long enough to wrap onto a second line when its container is made narrow";
    const Observer = window.ResizeObserver;
    const reports = new Set();
    window.ResizeObserver = class {
      constructor(report) { this.report = report; this.seen = new Map(); reports.add(this); }
      observe(el) { this.seen.set(el, null); }
      unobserve(el) { this.seen.delete(el); }
      disconnect() { reports.delete(this); }
      deliver() { // As the browser does: on the first look, then only when the size has changed.
        const news = [...this.seen].filter(([el, size]) => size !== el.offsetWidth + "x" + el.offsetHeight);
        for (const [el] of news) this.seen.set(el, el.offsetWidth + "x" + el.offsetHeight);
        if (news.length) this.report(news.map(([target]) => ({ target })), this);
      }
    };
    try {
    const { board, host, session } = mount({ nodes: [
      { ...group("col", 0, 0, 420, 226, "Container"), folio: { kind: "column", description: body, descriptionHeight: 52 } },
      { ...note("in", 12, 104, "Member"), width: 396, height: 60, folio: { kind: "text" } },
    ], edges: [] });
    const source = session.doc.source;
// Headless virtual time draws no frames by itself, so size reports are delivered by hand.
    const frames = async () => { await new Promise((done) => setTimeout(done, 20)); for (const observer of [...reports]) observer.deliver(); };
    const text = () => frame("col").querySelector(".folio-column-text");
    const kept = (when) => equal([findNode("col").folio.descriptionHeight, findNode("in").y, session.doc.source === source], [52, 104, true], when + " rewrote the container");
    await frames();
    check(text().offsetHeight > 0, "the body was not drawn");
    kept("opening");
    host.style.display = "none"; // Another tab is in front.
    await frames();
    kept("hiding the canvas");
    host.style.removeProperty("display");
    await frames();
    kept("showing the canvas again");
    const late = document.head.appendChild(document.createElement("style")); // The plugin's styles come and go in a reload.
    late.textContent = ".folio-column-text { margin-inline: 40px; }";
    await frames();
    late.remove();
    await frames();
    kept("a change of styles");
    // A drag paints the new width first; the container takes it when the pointer is let go.
    frame("col").style.width = "180px";
    await frames();
    kept("a drag under way");
    board.patch("col", { width: 180 });
    await frames();
    const { descriptionHeight } = findNode("col").folio;
    const style = getComputedStyle(text().parentElement);
    equal(descriptionHeight, Math.ceil(text().offsetHeight + parseFloat(style.paddingTop) + parseFloat(style.paddingBottom)), "a narrower container did not refit its body");
    check(descriptionHeight !== 52, "the resize changed nothing to check");
    } finally { window.ResizeObserver = Observer; document.getElementById("fixture").style.removeProperty("display"); }
  });

  await scenario("one hover tip, in the canvas colours, names icon buttons and stays quiet where the words are written", async () => {
    const { board, host } = mount({ nodes: [
      note("n", 0, 0, "Plain"),
      { id: "k", type: "text", x: 320, y: 0, width: 560, height: 260, text: "## A\n- [ ] x\n\n## B\n- [x] y", folio: { kind: "kanban" } },
      { id: "c", type: "text", x: 0, y: 320, width: 640, height: 500, text: "", folio: { kind: "calendar", title: "Cal", anchor: "2026-12-01",
        notes: [{ id: "s", date: "2026-12-08", text: "Hi" }, { id: "l", date: "2026-12-09", text: "A very long entry that cannot fit in one day cell" }] } },
      { id: "t", type: "text", x: 700, y: 320, width: 300, height: 120, text: "| a | b |\n| --- | --- |\n| 1 | 2 |", folio: { kind: "table" } },
      { id: "map", type: "text", x: 700, y: 500, width: 470, height: 220, text: "Root",
        folio: { kind: "mindmap", ox: 70, oy: 105, mm: { layout: "right", root: { id: "root", text: "Root", children: [{ id: "a", text: "Alpha", children: [] }] } } } },
    ], edges: [] });
    const wait = (ms) => new Promise((done) => setTimeout(done, ms));
    const tips = () => [...document.querySelectorAll(".fc-tooltip, .tooltip")];
    let last = null;
    const over = (el, init = {}) => {
      last?.dispatchEvent(new PointerEvent("pointerout", { bubbles: true, pointerType: "mouse", relatedTarget: el }));
      last = el;
      el.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse", ...init }));
    };
    const press = (el) => el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    // The suite shares one budget of virtual time: wait once, then the next tips follow at once.
    const warm = async () => { over(document.body); over(text); await wait(460); };
    // Moves on to a control while tips are warm; returns the words of its tip, or null.
    const rest = (el) => {
      over(text);
      over(el);
      check(tips().length <= 1, "more than one tip shows");
      return tips()[0] ? [...tips()[0].children].map((part) => part.textContent) : null;
    };
    const tool = (zh, en, scope = host) => scope.querySelector('[aria-label="' + ui(zh, en) + '"]');

    const text = tool("文本", "Note", host.querySelector(".fc-tools"));
    const waiting = warm();
    check(!tips().length, "the tip did not wait");
    await waiting;
    equal([...tips()[0].children].map((part) => part.textContent), [ui("文本", "Note"), "T"], "a tool's tip lacks its name or key");
    const tip = tips()[0];
    check(tip.matches(":popover-open") && host.contains(tip), "the tip is not in the top layer of its canvas");
    const box = tip.getBoundingClientRect(), rail = host.querySelector(".fc-tools").getBoundingClientRect();
    check(box.right <= rail.left && rail.left - box.right < 8, "the tip is not beside the toolbar");
    const look = getComputedStyle(tip);
    equal([look.backgroundColor, look.color], ["rgb(255, 255, 255)", "rgb(32, 32, 32)"], "the tip is not in the canvas colours");
    // Moving on shows the next at once; a press puts it away until the pointer leaves.
    const next = [...host.querySelectorAll(".fc-tools-create button")].find((el) => el !== text && el.offsetWidth);
    over(next);
    equal(tips().length, 1, "the next tip did not follow at once");
    check(tips()[0].textContent.includes(next.getAttribute("aria-label")), "the tip kept the old name");
    press(next);
    over(next.firstElementChild);
    await wait(460);
    check(!tips().length, "a tip came back over a pressed button");
    board.stopPlacement();
    over(document.body);
    over(text, { pointerType: "touch" });
    await wait(460);
    check(!tips().length, "a touch showed a tip");
    await warm();

    // Menus: drawn choices have names, written ones do not, and tools behind an open menu are quiet.
    tool("背景", "Background", host.querySelector(".fc-view-tools")).click();
    const panel = host.querySelector(".fc-tool-popover");
    const options = [...panel.querySelectorAll(".fc-option")];
    const written = options.find((el) => el.innerText.trim() === el.getAttribute("aria-label"));
    check(written, "no written choice to check");
    equal(rest(written), null, "a written choice repeats its words");
    over(document.body);
    over(text);
    check(!tips().length, "a tool behind an open menu shows a tip");
    key("Escape");
    await warm();

    // Cards follow the same rule: buttons without words, and text that is cut off.
    board.select(["k"]);
    equal(rest(frame("k").querySelector(".folio-kb-more")), [ui("列操作", "Column actions")], "a column's button has no tip");
    board.select(["map"]);
    equal(rest(frame("map").querySelector('[data-topic-id="a"]')), null, "a topic shows a tip");
    equal(rest(frame("map").querySelector('[data-topic-id="a"] .folio-map-topic-text')), null, "a topic's text shows a tip");
    const fold = frame("map").querySelector(".folio-map-toggle");
    equal(rest(fold), null, "a hidden button shows a tip");
    fold.style.display = "grid"; // As while its topic is hovered.
    equal(rest(fold), [ui("折叠分支", "Collapse branch")], "a fold button has no tip");
    equal(rest(host.querySelector(".fc-resize")), null, "a resize handle shows a tip");
    board.setConnectionMode(true);
    equal(rest(fold), null, "a card shows tips while connecting");
    board.setConnectionMode(false);
    const chips = [...frame("c").querySelectorAll(".folio-cal-chip")];
    equal(rest(chips.find((el) => el.textContent === "Hi")), null, "an entry shown whole has a tip");
    equal(rest(chips.find((el) => el.textContent.startsWith("A very"))), ["A very long entry that cannot fit in one day cell"], "a cut-off entry does not show its text");

    const adder = frame("t").querySelector(".fc-table-add-row");
    adder.hidden = false;
    adder.style.display = "grid"; // As while the table's edge is hovered.
    equal(rest(adder), [ui("在底部添加行", "Add row below")], "the table's add button has no tip");

    // The cell bar is mounted on the body; its tips belong to the canvas all the same.
    board.select(["t"]);
    const cell = frame("t").querySelector("td");
    const at = point(cell);
    for (const type of ["pointerdown", "pointerup"]) cell.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, button: 0, clientX: at.x, clientY: at.y }));
    const bar = document.querySelector(".fc-cellbar");
    check(bar, "the cell bar did not open");
    await warm();
    equal(rest(tool("粗体", "Bold", bar)), [ui("粗体", "Bold")], "a cell bar button has no tip");

    // A dark canvas on a light Obsidian has a dark tip.
    board.select([]);
    host.dataset.folioMode = "dark";
    host.style.setProperty("--background-primary", "#1e1e1e");
    try {
      rest(next);
      equal(getComputedStyle(tips()[0]).backgroundColor, "rgb(30, 30, 30)", "the tip did not take the canvas theme");
    } finally {
      host.style.removeProperty("--background-primary");
      host.dataset.folioMode = "light";
    }
    check(!host.querySelector("[title], svg title"), "a native tip is left on the canvas");
    const native = [...document.querySelectorAll(".fc-view [aria-label], .fc-cellbar [aria-label]")]
      .filter((el) => getComputedStyle(el).getPropertyValue("--no-tooltip").trim() !== "true");
    check(!native.length, "Obsidian's own tip is still on: " + native[0]?.getAttribute("aria-label"));
    board.destroy();
    check(!tips().length, "closing the canvas left its tip");
  });

  await scenario("Obsidian's black hover tip is off all over the canvas: cards, their controls, handles and lines", () => {
    const { board, host } = mount({ nodes: [
      { ...group("col", 0, 0, 260, 200, "Container"), folio: { kind: "column" } },
      { id: "in", type: "text", text: "Inside", x: 12, y: 56, width: 236, height: 34, folio: { kind: "text" } },
      { id: "map", type: "text", x: 320, y: 0, width: 470, height: 220, text: "Root",
        folio: { kind: "mindmap", ox: 70, oy: 105, mm: { layout: "right", root: { id: "root", text: "Root", children: [
          { id: "a", text: "Alpha", children: [{ id: "a1", text: "Leaf", children: [] }] },
        ] } } } },
      { id: "t", type: "text", x: 0, y: 300, width: 300, height: 120, text: "| a | b |\n| --- | --- |\n| 1 | 2 |", folio: { kind: "table" } },
      { id: "k", type: "text", x: 320, y: 300, width: 560, height: 260, text: "## A\n- [ ] x\n\n## B\n- [x] y", folio: { kind: "kanban" } },
      { id: "c", type: "text", x: 0, y: 600, width: 640, height: 500, text: "", folio: { kind: "calendar", title: "Cal", anchor: "2026-12-01" } },
      note("n", 700, 600, "- [ ] todo 📅 2026-12-22", { folio: { kind: "checklist" } }),
    ], edges: [{ id: "e", fromNode: "n", toNode: "c", fromSide: "left", toSide: "right", label: "line" }] });
    const world = host.querySelector(".fc-world");
    const shown = () => [...world.querySelectorAll("[aria-label]")]
      .filter((el) => getComputedStyle(el).getPropertyValue("--no-tooltip").trim() !== "true")
      .map((el) => el.className + "=" + el.getAttribute("aria-label"));
    for (const ids of [[], ["map"], ["t"], ["k"], ["c"], ["col"], ["n"]]) {
      board.select(ids);
      const left = shown();
      check(!left.length, "host tips remain with " + JSON.stringify(ids) + ": " + left.slice(0, 6).join(" | "));
    }
    check(world.querySelector(".folio-map-toggle[aria-label]") && world.querySelector(".fc-resize[aria-label]"), "the check found no labelled controls");
  });

  // Renders one element per blank-line block and real to-do boxes, like Obsidian's renderer.
  function blockMarkdown(text, element) {
    for (const part of text.split(/\n[ \t]*\n+/)) {
      if (!part.trim()) continue;
      if (/^(<br class="folio-blank-line">\n?)+$/.test(part)) {
        for (const line of part.trim().split("\n")) element.createEl("br", { cls: "folio-blank-line" });
        continue;
      }
      if (/^- \[[ x]\] /.test(part)) {
        const list = element.createEl("ul");
        for (const line of part.split("\n")) {
          const item = list.createEl("li");
          const box = item.createEl("input", { cls: "task-list-item-checkbox" });
          box.type = "checkbox";
          box.checked = /^- \[x\]/.test(line);
          item.append(line.replace(/^- \[[ x]\] /, ""));
        }
      } else element.createEl("p", { text: part });
    }
  }
  const tick = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms));
  const isoToday = () => {
    const d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  };

  await scenario("kanban, calendar and checklist cards edit their text and data in place", async () => {
    const today = isoToday();
    const { board, host } = mount({ nodes: [
      { id: "k", type: "text", x: 0, y: 0, width: 760, height: 300, text: "## 待办\n- [ ] 写提纲\n- [ ] 收集参考\n\n## 已完成\n- [x] 立项", folio: { kind: "kanban" } },
      { id: "c", type: "text", x: 0, y: 340, width: 640, height: 500, text: "", folio: { kind: "calendar", title: "排期" } },
      { id: "l", type: "text", x: 700, y: 340, width: 280, height: 200, text: "- [ ] 联系嘉宾\n- [ ] 交稿 📅 " + today, folio: { kind: "checklist" } },
    ], edges: [] }, { markdown: blockMarkdown });
    await tick();

    // Unselected, a press anywhere in a kanban or calendar picks the card and drags it.
    board.select([]);
    const firstItem = host.querySelector('.folio-kb-item[data-col="0"][data-item="0"]');
    const grab = point(firstItem);
    pointer("pointerdown", grab);
    document.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, buttons: 1, clientX: grab.x + 30, clientY: grab.y }));
    document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1, buttons: 0, clientX: grab.x + 30, clientY: grab.y }));
    check(selectedIds().join() === "k" && findNode("k").x > 0, "pressing an unselected kanban did not select and drag it");
    await tick();
    board.history(false);
    board.select([]);
    const add = frame("c").querySelector(".folio-cal-add");
    pointer("pointerdown", point(add));
    pointer("pointerup", point(add));
    add.click();
    check(selectedIds().join() === "c" && !host.querySelector(".folio-cal-panel, .folio-cal-editor, .folio-cal-note-text"), "an unselected calendar acted on its own button");
    await tick();

    // Kanban: toggle, drag across columns, add a card.
    board.select(["k"]);
    const item = (col, index) => host.querySelector('.folio-kb-item[data-col="' + col + '"][data-item="' + index + '"]');
    check(item(0, 0), "the kanban drew no cards: " + frame("k").textContent.slice(0, 200));
    item(0, 0).querySelector(".folio-kb-check").click();
    equal(findNode("k").text, "## 待办\n- [x] 写提纲\n- [ ] 收集参考\n\n## 已完成\n- [x] 立项", "kanban checkbox did not toggle its line");
    const from = point(item(0, 1));
    const to = point(item(1, 0), .5, .9);
    pointer("pointerdown", from);
    document.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, buttons: 1, clientX: from.x + 20, clientY: from.y }));
    document.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, buttons: 1, clientX: to.x, clientY: to.y }));
    document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1, buttons: 0, clientX: to.x, clientY: to.y }));
    equal(findNode("k").text, "## 待办\n- [x] 写提纲\n\n## 已完成\n- [x] 立项\n- [ ] 收集参考", "kanban drag did not move the line between columns");
    equal([findNode("k").x, findNode("k").y], [0, 0], "dragging a kanban card moved the whole board");
    host.querySelector('.folio-kb-col[data-col="0"] .folio-kb-add').click();
    const input = host.querySelector(".folio-kb-input");
    check(input, "adding a kanban card opened no editor");
    input.value = "新卡片";
    key("Enter", {}, input);
    equal(findNode("k").text, "## 待办\n- [x] 写提纲\n- [ ] 新卡片\n\n## 已完成\n- [x] 立项\n- [ ] 收集参考", "new kanban card was not written under its column");

    // Calendar: the to-do dated in the checklist shows on its day and toggles at its source.
    board.select(["c"]);
    const cell = host.querySelector('.folio-cal-cell[data-date="' + today + '"]');
    check(cell?.classList.contains("is-today"), "today's cell is missing or unmarked");
    const task = cell.querySelector(".folio-cal-chip.is-task");
    equal(task?.textContent, "交稿", "the dated to-do from the checklist is not on its day");
    task.querySelector(".folio-cal-check").click();
    equal(findNode("l").text, "- [ ] 联系嘉宾\n- [x] 交稿 📅 " + today, "ticking the dated to-do did not change its source card");
    // The tick redrew the calendar; a fresh click series starts on today's cell.
    const todayCell = host.querySelector('.folio-cal-cell[data-date="' + today + '"]');
    todayCell.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0, detail: 1 }));
    todayCell.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, button: 0, detail: 2 }));
    const note = host.querySelector(".folio-cal-note-text");
    check(note, "double-clicking a day opened no note editor");
    note.value = "选题会";
    Array.from(host.querySelectorAll(".folio-cal-action")).find((b) => b.textContent === ui("添加", "Add")).click();
    const notes = findNode("c").folio.notes;
    equal([notes.length, notes[0].date, notes[0].text], [1, today, "选题会"], "the note was not saved on its day");
    equal(findNode("c").text, "### 📅 排期\n- " + today + " 选题会", "the calendar's readable text mirror is wrong");
    const chip = host.querySelector('.folio-cal-cell[data-date="' + today + '"] .folio-cal-chip:not(.is-task)');
    const next = host.querySelector(".folio-cal-cell:not([data-date=\"" + today + "\"]):not(.is-out)");
    const a = point(chip), b = point(next);
    pointer("pointerdown", a);
    document.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, buttons: 1, clientX: a.x + 10, clientY: a.y + 10 }));
    document.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, buttons: 1, clientX: b.x, clientY: b.y }));
    document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1, buttons: 0, clientX: b.x, clientY: b.y }));
    equal(findNode("c").folio.notes[0].date, next.dataset.date, "dragging a note did not move it to the other day");
    const anchor = findNode("c").folio.anchor;
    host.querySelector(`.folio-cal-btn[aria-label="${ui("下个月", "Next month")}"]`).click();
    check(findNode("c").folio.anchor && findNode("c").folio.anchor !== anchor, "paging did not move the calendar");
    board.history(false);
    equal(findNode("c").folio.notes[0].date, today, "paging took an undo step, or undo missed the note move");

    // Checklist: a rendered box toggles its own line (Markdown renders after a tick).
    board.select(["l"]);
    await tick();
    host.querySelector('.fc-frame[data-id="l"] input.task-list-item-checkbox').click();
    equal(findNode("l").text.split("\n")[0], "- [x] 联系嘉宾", "a checklist box did not toggle its line");
  });

  await scenario("every card toolbar has its own tools, then the shared look, then layers, copy and delete", () => {
    const { board, host } = mount({ nodes: [
      note("n", 0, 0, "Alpha"),
      { id: "s", type: "text", text: "", x: 400, y: 0, width: 160, height: 120, folio: { kind: "swatch", color: "#C04851" } },
      { id: "g", type: "group", label: "组", x: 0, y: 300, width: 300, height: 200 },
    ], edges: [] });
    const labels = () => [...hostBar("single").querySelectorAll(".fc-tool-section")]
      .map((section) => [...section.querySelectorAll("button")].map((b) => b.getAttribute("aria-label")));
    const tail = [ui("图层与尺寸", "Layers and dimensions"), ui("建副本", "Duplicate"), ui("删除卡片", "Delete card")];
    for (const [id, look] of [["n", [ui("字体与文字颜色", "Font and text color"), ui("卡片颜色", "Card color"), ui("边框", "Border"), ui("连线", "Connection")]], ["s", [ui("卡片颜色", "Card color"), ui("边框", "Border"), ui("连线", "Connection")]], ["g", [ui("字体与文字颜色", "Font and text color"), ui("卡片颜色", "Card color"), ui("边框", "Border"), ui("连线", "Connection")]]]) {
      board.select([id]);
      const sections = labels();
      check([...hostBar("single").querySelectorAll("button")].every(button=>button.querySelector("svg.fc-icon")),
        "card toolbar fell back to a host glyph");
      check(hostBar("single").querySelectorAll(`[aria-label="${ui("卡片颜色", "Card color")}"] svg circle`).length===4,"missing palette wells");
      equal(sections.length, 3, "card " + id + " toolbar is not in three parts: " + JSON.stringify(sections));
      equal(sections[1], look, "card " + id + " shared look is out of order");
      equal(sections[2], tail, "card " + id + " ends differently");
      check(!sections[0].some((label) => look.includes(label) || tail.includes(label)), "card " + id + " repeats a shared tool among its own");
    }
    // 文本 has two looks, chosen in 边框: a card, or frameless text (always Markdown).
    board.select(["n"]);
    hostBar("single").querySelector(`[aria-label="${ui("边框", "Border")}"]`).click();
    document.querySelector(`.folio-card-popover button[aria-label="${ui("无框文字", "Text")}"]`).click();
    equal([findNode("n").folio.kind, findNode("n").folio.markdown], ["text", true], "the frameless look was not applied");
    board.select([]);
    board.select(["n"]);
    hostBar("single").querySelector(`[aria-label="${ui("边框", "Border")}"]`).click();
    document.querySelector(`.folio-card-popover button[aria-label="${ui("卡片", "Card")}"]`).click();
    equal(findNode("n").folio.kind, "note", "the card look was not applied");
    board.select([]);
    board.select(["n"]);
    hostBar("single").querySelector(`[aria-label="${ui("文本类型", "Text type")}"]`).click();
    const types = [...document.querySelectorAll(".folio-card-popover .folio-type-option")].map((b) => b.textContent);
    equal(types, [ui("文本", "Note"), ui("便签", "Sticky note"), ui("提示框", "Callout"), ui("待办清单", "Checklist")], "文本类型 still lists two kinds of text");
  });

  await scenario("edge ends and bends preview while dragged, labels centre and slide, arrowheads match the line", () => {
    const { board, host, session } = mount({
      nodes: [note("a", 0, 0, "Alpha"), note("b", 500, 0, "Beta")],
      edges: [{ id: "ab", fromNode: "a", fromSide: "right", toNode: "b", toSide: "left", label: "说明", folio: { width: 4 } }],
    });
    const group = () => board.edgeLayer.querySelector('[data-edge-id="ab"]');
    const head = group().querySelector(".fc-edge-head");
    check(head && head.getAttribute("stroke-width") === "4" && head.getAttribute("vector-effect") === "non-scaling-stroke",
      "the arrowhead is not drawn with the line's width");
    const normalCamera = { ...board.camera };
    board.camera.z = 0.2;
    board.transform();
    check(parseFloat(getComputedStyle(head).strokeWidth) < 2, "arrow stroke did not shrink live at low zoom");
    board.camera = normalCamera;
    board.transform();
    const text = group().querySelector("text");
    equal(text.getAttribute("text-anchor"), "middle", "the label is not centred on the line");
    board.select([], "ab");
    // Dragging the bend shows the new line before it is let go.
    const bend = host.querySelector('.fc-handles .fc-port[data-part="bend"]');
    const from = point(bend);
    pointer("pointerdown", from);
    pointer("pointermove", { x: from.x, y: from.y + 90 });
    check(board.connectionPreview.getAttribute("d") && board.connectionPreview.classList.contains("is-reshaping"),
      "no preview of the bent line while dragging");
    check(group().classList.contains("is-reshaping"), "the old line did not fade while dragging");
    document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1, buttons: 0, clientX: from.x, clientY: from.y + 90 }));
    check(Number.isFinite(findNode ? session.doc.data.edges[0].folio.bend : NaN) && session.doc.data.edges[0].folio.bend !== 0, "the bend was not kept");
    check(!board.connectionPreview.getAttribute("d"), "the preview stayed after the drag");
    // The label slides along the line.
    board.select([], "ab");
    const grab = host.querySelector(".fc-handles .fc-label-grab");
    check(grab, "a labelled edge has no label handle");
    const box = grab.getBoundingClientRect();
    // Pick the label beside the bend handle, which sits on its middle.
    const start = { x: box.left + 3, y: box.top + box.height / 2 }, target = point(frame("b"), 0, 0.5);
    pointer("pointerdown", start);
    pointer("pointermove", { x: start.x + (target.x - start.x) * 0.7, y: start.y + (target.y - start.y) * 0.7 });
    document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1, buttons: 0, clientX: target.x, clientY: target.y }));
    const t = session.doc.data.edges[0].folio.labelT;
    check(t > 0.6 && t <= 0.96, "the label did not move along the line: " + t);
    board.history(false);
    equal(session.doc.data.edges[0].folio.labelT, undefined, "moving the label was not one undo step");
  });

  await scenario("edges keep their paths and elements across unrelated redraws and zoom", async () => {
    const { board, session } = mount({
      nodes: [note("a", 0, 0, "Alpha"), note("b", 400, 0, "Beta"), note("c", 0, 300, "Gamma"), group("g", -40, 500, 300, 200, "Frame")],
      edges: [{ id: "ab", fromNode: "a", toNode: "b" }, { id: "ac", fromNode: "a", toNode: "c", label: "down" }],
    });
    const title = frame("g").querySelector(".folio-group-title");
    const edgeGroup = (id) => board.edgeLayer.querySelector('[data-edge-id="' + id + '"]');
    const ab = edgeGroup("ab"), ac = edgeGroup("ac");
    check(ab && ac, "each edge is not drawn in its own group");
    check(Number(getComputedStyle(board.edgeLayer).zIndex) > Number(getComputedStyle(frame("a")).zIndex), "edges sit under the cards and containers");
    board.select(["c"]);
    board.refresh();
    check(edgeGroup("ab") === ab && edgeGroup("ac") === ac, "selecting a card rebuilt unchanged edges");
    board.patch("b", { y: 120 });
    check(edgeGroup("ab") !== ab && edgeGroup("ac") === ac, "moving a card did not redraw only its edge");
    const moved = edgeGroup("ab");
    const before = board.routes;
    for (let i = 0; i < 4; i++) board.zoomBy(1.1);
    check(board.routes === before, "the zoom burst rerouted edges");
    check(title, "the group has no title to follow the zoom");
    equal(title.style.getPropertyValue("--fc-zoom"), String(board.camera.z), "the group title waited for the zoom to settle");
    await tick(400);
    equal(title.style.getPropertyValue("--fc-zoom"), "", "the group title kept its own zoom after settling");
    equal(board.world.style.getPropertyValue("--fc-zoom"), String(board.camera.z), "zoom style did not settle");
    check(board.routes === before && edgeGroup("ab") === moved && edgeGroup("ac") === ac,
      "settling zoom changed the routes or their SVG elements");
    // Events reach edges through the layer: a press on the hit path selects the edge.
    edgeGroup("ac").querySelector(".fc-hit").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 }));
    equal(board.activeEdge, "ac", "pressing an edge did not select it");
    check(session.doc.data.edges.length === 2, "edges were lost");
  });

  await scenario("L41 mixed routes keep their geometry from overview to close zoom", async () => {
    const targets = [0, 1, 2, 3];
    const { board } = mount({
      nodes: [note("target", 510, 50, "Target", { width: 220, height: 180 }),
        ...targets.map(i => note("source" + i, 40, 85 * i, "Source", { width: 180, height: 65 }))],
      edges: targets.map(i => ({ id: "line" + i, fromNode: "source" + i, toNode: "target",
        fromSide: "right", toSide: "left", folio: { route: i % 2 ? "elbow" : "curve" } })),
    });
    const paths = () => targets.map(i => board.routes.get("line" + i).d);
    const initial = paths();
    for (const zoom of [.25, .5, 1, 1.5]) {
      board.camera.z = zoom;
      board.transform();
      await tick(175);
      equal(paths(), initial, "zoom changed the geometry of a mixed route");
    }
  });

  for (const [kind, selector, ghost, text] of [
    ["kanban", ".folio-kb-item", ".folio-kb-ghost, .folio-kb-drop-line", "## 待办\n- [ ] 一"],
    ["calendar", ".folio-cal-chip", ".folio-cal-ghost", ""],
    ["note", ".folio-para-grip", ".folio-para-ghost, .folio-para-drop-line", "一\n\n二"],
  ]) {
    await scenario("closing during a " + kind + " drag removes overlays without a drop", async () => {
      const folio = kind === "calendar"
        ? { kind, anchor: "2026-12-01", notes: [{ id: "n", date: "2026-12-04", text: "会议" }] }
        : { kind };
      const { board, session, scheduled } = mount({
        nodes: [note("src", 0, 0, text, { width: 680, height: 520, folio })], edges: []
      }, { markdown: blockMarkdown });
      await tick();
      board.select(["src"]);
      if (kind === "note") {
        const block = frame("src").querySelector(".folio-card-rendered > *");
        const p = point(block);
        block.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: p.x, clientY: p.y }));
      }
      const handle = frame("src").querySelector(selector);
      check(handle && !handle.hidden, "missing drag handle");
      const p = point(handle);
      const source = session.doc.source;
      const saves = scheduled.length;
      handle.dispatchEvent(new PointerEvent("pointerdown", {
        bubbles: true, pointerId: 1, button: 0, buttons: 1, clientX: p.x, clientY: p.y,
      }));
      const move = () => document.dispatchEvent(new PointerEvent("pointermove", {
        bubbles: true, pointerId: 1, buttons: 1, clientX: p.x + 16, clientY: p.y + 16,
      }));
      try {
        move();
        check(document.querySelector(ghost), "drag did not start");
        board.destroy();
        active = null;
        check(!document.querySelector(ghost), "drag overlay survived teardown");
        move();
        check(!document.querySelector(ghost), "stale listener recreated the overlay");
      } finally {
        document.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1 }));
      }
      equal(session.doc.source, source, "closing committed a drop");
      equal(scheduled.length, saves, "closing scheduled a write");
    });
  }

  await scenario("paragraphs move within a card, out onto the canvas and into notes", async () => {
    const { board, host } = mount({ nodes: [
      { id: "src", type: "text", x: 0, y: 0, width: 300, height: 220, text: "第一段\n\n第二段\n\n\n第三段", folio: { kind: "note" } },
      { id: "dst", type: "text", x: 420, y: 0, width: 260, height: 60, text: "笔记开头", folio: { kind: "note" } },
      { id: "solo", type: "text", x: 0, y: 320, width: 200, height: 60, text: "并入的卡片", folio: { kind: "text" } },
    ], edges: [{ id: "e", fromNode: "solo", toNode: "src" }] }, { markdown: blockMarkdown });
    await tick();
    board.select(["src"]);
    const blocks = () => Array.from(frame("src").querySelectorAll(".folio-card-rendered > :not(.folio-blank-line)"));
    const grab = (index) => {
      const el = blocks()[index];
      el.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: point(el).x, clientY: point(el).y }));
      const grip = frame("src").querySelector(".folio-para-grip");
      check(grip && !grip.hidden, "no paragraph grip beside block " + index + " (" + blocks().length + " blocks, grip " + Boolean(grip) + ")");
      return grip;
    };
    const dragGrip = (grip, to) => {
      const p = point(grip);
      grip.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, pointerId: 1, button: 0, buttons: 1, clientX: p.x, clientY: p.y }));
      document.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, buttons: 1, clientX: p.x + 8, clientY: p.y + 8 }));
      document.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, buttons: 1, clientX: to.x, clientY: to.y }));
      document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1, buttons: 0, clientX: to.x, clientY: to.y }));
    };
    dragGrip(grab(0), point(blocks()[2], .5, .9));
    equal(findNode("src").text, "第二段\n\n\n第三段\n\n第一段", "reordering moved more than the paragraph or lost its spacing");
    await tick();
    dragGrip(grab(0), point(frame("dst"), .5, .5));
    equal(findNode("dst").text, "笔记开头\n\n第二段", "a paragraph dropped on a note was not appended");
    equal(findNode("src").text, "第三段\n\n第一段", "the paragraph stayed in its source card");
    equal(selectedIds(), ["dst"], "the note that took the paragraph is not selected");
    await tick();
    board.select(["src"]);
    const count = board.nodes.length;
    const stage = host.querySelector(".fc-stage").getBoundingClientRect();
    dragGrip(grab(1), { x: stage.right - 60, y: stage.bottom - 60 });
    equal(board.nodes.length, count + 1, "a paragraph dropped on the canvas made no card");
    const made = board.nodes.at(-1);
    equal([made.text, made.folio?.kind], ["第一段", "note"], "the new card has the wrong text or kind");
    equal(findNode("src").text, "第三段", "the dragged-out paragraph stayed behind");

    // A text card dragged onto a note merges into it; its line now ends at the note.
    board.select(["solo"]);
    const s = point(frame("solo")), d = point(frame("dst"));
    pointer("pointerdown", s);
    document.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, buttons: 1, clientX: d.x, clientY: d.y }));
    check(frame("dst").classList.contains("fc-merge-target"), "the note under a dragged text card is not marked");
    document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1, buttons: 0, clientX: d.x, clientY: d.y }));
    check(!findNode("solo"), "the merged text card is still on the canvas");
    equal(findNode("dst").text, "笔记开头\n\n第二段\n\n并入的卡片", "the text card was not appended to the note");
    equal(active.session.doc.data.edges.map((e) => [e.fromNode, e.toNode]), [["dst", "src"]], "the merged card's line was not moved to the note");
    check(findNode("dst").height > 60, "the note did not grow to fit the merged text");
    board.history(false);
    check(findNode("solo") && findNode("dst").text === "笔记开头\n\n第二段", "one undo did not restore the merge");

    // An emptied text card stays by default; with 自动删除 it goes, and undo brings it back.
    const empty = async () => {
      board.select(["solo"]);
      board.items.get("solo").ctrl.edit();
      const editor = frame("solo").querySelector("textarea");
      check(editor, "the text card opened no editor");
      editor.value = "  ";
      key("Enter", { metaKey: true }, editor);
      await tick();
    };
    await empty();
    check(findNode("solo"), "an emptied text card was removed though the setting keeps it");
    board.prefs.dropEmptyText = true;
    await empty();
    check(!findNode("solo"), "an emptied text card stayed after editing");
    board.history(false);
    check(findNode("solo"), "undo did not bring the emptied card back");
    board.prefs.dropEmptyText = false;
  });

  await scenario("mind-map settings stay where they were opened while choosing themes", async () => {
    const { board, host } = mount({
      nodes: [{
        id: "map", type: "text", x: 0, y: 0, width: 460, height: 230, text: "Root",
        folio: { kind: "mindmap", ox: 70, oy: 105, mm: {
          layout: "right", theme: "classic", size: "normal",
          root: { id: "root", text: "Root", children: [
            { id: "a", text: "Alpha", children: [{ id: "a1", text: "One", children: [] }, { id: "a2", text: "Two", children: [] }] },
            { id: "b", text: "Beta", children: [] },
          ] },
        } },
      }], edges: [],
    });
    board.select(["map"]);
    hostBar("single").querySelector(`[aria-label="${ui("脑图设置", "Mind map settings")}"]`).click();
    const panel = host.querySelector('.folio-card-popover[data-tool="mindmap"]');
    const frameOf = () => frame("map").getBoundingClientRect().height;
    let resized = false;
    for (const value of ["vivid", "business", "outline", "brace", "classic"]) {
      const option = panel.querySelector('[data-map-field="theme"] [data-value="' + value + '"]');
      check(option, "no theme choice " + value);
      option.scrollIntoView({ block: "nearest" });
      const before = { panel: panel.getBoundingClientRect().top, option: option.getBoundingClientRect().top, card: frameOf() };
      option.click();
      await new Promise((resolve) => setTimeout(resolve, 60));
      const after = { panel: panel.getBoundingClientRect().top, option: option.getBoundingClientRect().top, card: frameOf() };
      resized ||= after.card !== before.card;
      equal(after.panel, before.panel, "map settings moved after choosing the " + value + " theme");
      equal(after.option, before.option, "the " + value + " theme choice moved from under the pointer");
    }
    check(resized, "no theme changed the card size, so the panel was never tested against a moving anchor");
    check(panel.isConnected, "choosing themes closed the map settings");
    key("Escape");
  });

  await scenario("mind map shows controls only for the selected topic and omits a single map outline", () => {
    const { board, host } = mount({
      nodes: [{
        id: "map", type: "text", x: 0, y: 0, width: 460, height: 230, text: "Root", color: "3",
        folio: { kind: "mindmap", ox: 70, oy: 105, mm: {
          layout: "right", theme: "classic", size: "normal",
          root: { id: "root", text: "Root", children: [
            { id: "child", text: "Child", children: [{ id: "leaf", text: "Leaf", children: [] }] },
          ] },
        } },
      }], edges: [],
    });
    const visible = () => [...host.querySelectorAll(".folio-map-toggle")]
      .filter(toggle => toggle.offsetWidth).map(toggle => toggle.closest("[data-topic-id]").dataset.topicId);
    const choose = (id) => {
      const text = host.querySelector('[data-topic-id="' + id + '"] .folio-map-topic-text');
      const p = point(text);
      if (!board.selected.has("map")) selectAt(p);
      selectAt(p);
      text.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: p.x, clientY: p.y }));
    };
    equal(visible(), [], "unselected mind map exposes fold controls");
    document.body.classList.add("theme-dark");
    equal(getComputedStyle(frame("map").querySelector(".folio-card-mindmap")).backgroundColor,
      "rgba(0, 0, 0, 0)", "a legacy map color painted over its backdrop");
    document.body.classList.remove("theme-dark");
    choose("root");
    equal(visible(), ["root"], "selecting a topic revealed other topics' fold controls");
    equal(getComputedStyle(frame("map")).outlineStyle, "none", "single mind map still has an outer frame");
    choose("child");
    equal(visible(), ["child"], "fold control did not follow the selected topic");
    hostBar("single").querySelector(`[aria-label="${ui("脑图设置", "Mind map settings")}"]`).click();
    const visual = host.querySelector('.folio-card-popover [data-map-field="layout"] [data-value="down"]');
    check(visual?.querySelector("svg path"), "map layout has no example");
    key("Escape");
    hostBar("single").querySelector(`[aria-label="${ui("主题样式", "Topic style")}"]`).click();
    const styles = host.querySelector('.folio-card-popover[data-tool="topic-style"]');
    styles.querySelector(`fieldset:has(legend) [aria-label="${ui("经典 青", "Classic Teal")}"]`).click();
    equal(findNode("map").folio.mm.root.children[0].style.fill, "#36A9AE", "style did not reach the selected topic");
    check(!findNode("map").folio.mm.root.style, "style escaped its target topic");
    key("Escape");
    host.querySelector('[data-topic-id="child"] .folio-map-toggle').click();
    check(!host.querySelector('[data-topic-id="leaf"]'), "collapse left child topic visible");
    board.select([]);
    equal(visible(), [], "collapsed node exposes the control while unselected");
    choose("child");
    host.querySelector('[data-topic-id="child"] .folio-map-toggle').click();
    check(host.querySelector('[data-topic-id="leaf"]'), "expand did not restore the child topic");
  });

  await scenario("multi-map paste with incompatible extras preserves all existing bytes and undo history", () => {
    const root = { id: "r", text: "Root", children: [{ id: "c", text: "Child", children: [] }] };
    const map = (id, boundaries) => ({ id, type: "text", x: 0, y: 0, width: 300, height: 200, text: "Root",
      folio: { kind: "mindmap", mm: { root, boundaries } } });
    const { board, host, session } = mount({ nodes: [map("m", { future: true })] });
    const before = session.doc.source;
    board.select(["m"]);
    const topic = host.querySelector('[data-topic-id="c"]');
    topic.querySelector(".folio-map-topic-text").dispatchEvent(new MouseEvent("click", { bubbles: true }));
    const packet = { nodes: [map("first"), map("second", [{ id: "b", parent: "r", from: "c", to: "c" }])] };
    check(clipboard("paste", { [clipboardType]: JSON.stringify(packet) }, topic).handled, "paste escaped to the board");
    equal([session.doc.source, session.doc.undoStack.length], [before, 0], "a rejected paste committed a partial edit");
    check(clipboard("paste", { "text/plain": "new" }, topic).handled, "compatible text paste blocked");
    equal(findNode("m").folio.mm.root.children[0].children[0].text, "new", "lost topic selection");
    board.history(false);
    equal(session.doc.source, before, "undo changed opaque map fields");
  });

  await scenario("topic typing survives a synchronous focus transfer and keeps IME input untouched", () => {
    const { board, host, stage, session } = mount({ nodes: [{
      id: "m", type: "text", x: 0, y: 0, width: 300, height: 200, text: "Root",
      folio: { kind: "mindmap", mm: { root: { id: "r", text: "Root", children: [] } } },
    }] });
    board.select(["m"]);
    const topic = () => host.querySelector('[data-topic-id="r"]');
    topic().focus();
    check(!key("拼", { isComposing: true }, topic()), "composition intercepted");
    const before = session.doc.source;
    const errors = [];
    const record = event => errors.push(event.message);
    const redirect = event => {
      if (event.target.matches(".folio-card-editor")) stage.focus();
    };
    window.addEventListener("error", record);
    host.addEventListener("focus", redirect, true);
    try {
      key("字", {}, topic());
    } finally {
      host.removeEventListener("focus", redirect, true);
      window.removeEventListener("error", record);
    }
    equal(errors, [], "typing wrote into a closed editor");
    check(!board.hasEditor(), "the editor remained active after losing focus");
    equal(session.doc.source, before, "cancelled input changed the map");
  });

  await scenario("focused mind-map topics accept typed text and can be dragged to a new parent", () => {
    const { host } = mount({
      nodes: [{
        id: "map", type: "text", x: 0, y: 0, width: 470, height: 220, text: "Root",
        folio: { kind: "mindmap", ox: 70, oy: 105, mm: {
          layout: "right", root: { id: "root", text: "Root", children: [
            { id: "a", text: "Alpha", children: [] }, { id: "b", text: "Beta", children: [] },
          ] },
        } },
      }], edges: [],
    });
    const topic = id => host.querySelector('[data-topic-id="' + id + '"] .folio-map-topic-text');
    const loc = point(topic("a"));
    selectAt(loc);
    selectAt(loc);
    topic("a").dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: loc.x, clientY: loc.y }));
    check(key("字"), "focused topic ignored direct input");
    equal(host.querySelector(".folio-card-editor").value, "字", "typing did not replace the previous topic text");
    key("Enter", { metaKey: true });
    const start = point(topic("a"));
    // Pulled outwards: straight onto a sibling is sorting.
    const end = { x: point(topic("b")).x + 45, y: point(topic("b")).y };
    pointer("pointerdown", start);
    pointer("pointermove", end);
    check(topic("b").closest(".folio-map-topic").classList.contains("is-reparent-target"), "valid parent was not highlighted");
    pointer("pointerup", end);
    const [b] = findNode("map").folio.mm.root.children;
    equal([b.id, b.children[0].id, b.children[0].text], ["b", "a", "字"], "drag did not reparent the renamed topic");
  });

  await scenario("mind-map boundaries and summaries are added, edited and drawn from the topic panel", () => {
    const { board, host, session } = mount({
      nodes: [{
        id: "map", type: "text", x: 0, y: 0, width: 470, height: 260, text: "Root",
        folio: { kind: "mindmap", ox: 70, oy: 130, mm: {
          layout: "right", root: { id: "root", text: "Root", children: [
            { id: "a", text: "Alpha", children: [] }, { id: "b", text: "Beta", children: [] }, { id: "c", text: "Gamma", children: [] },
          ] },
          boundaries: [{ id: "legacy", parent: "root", from: "c", to: "c", label: "Legacy" }],
        } },
      }], edges: [],
    });
    const mm = () => findNode("map").folio.mm;
    check(frame("map").querySelector('rect.folio-map-boundary[data-boundary-id="legacy"]'), "legacy boundary was not drawn");
    equal(frame("map").querySelector(".folio-map-boundary-label").textContent, "Legacy", "boundary label missing");
    const topic = id => host.querySelector('[data-topic-id="' + id + '"] .folio-map-topic-text');
    const openPanel = (id) => {
      board.select(["map"]);
      topic(id).dispatchEvent(new MouseEvent("click", { bubbles: true }));
      hostBar("single").querySelector(`[aria-label="${ui("主题操作", "Topic actions")}"]`).click();
      const panel = host.querySelector('.folio-card-popover[data-tool="topic"]');
      check(panel, "topic panel did not open");
      return panel;
    };
    openPanel("a").querySelector('[data-appearance-field="mapExtra"] [data-value="boundary"]').click();
    const added = mm().boundaries.find(entry => entry.id !== "legacy");
    equal([added.parent, added.from, added.to], ["root", "a", "a"], "boundary was not added around the topic");
    let panel = openPanel("a");
    panel.querySelector('[data-appearance-field="boundarySpan"] [data-value="grow-end"]').click();
    equal(mm().boundaries.find(entry => entry.id === added.id).to, "b", "boundary did not grow to the next sibling");
    panel = openPanel("a");
    const title = panel.querySelector(".folio-map-extra-title");
    title.value = "阶段一";
    title.dispatchEvent(new Event("change", { bubbles: true }));
    panel = openPanel("a");
    panel.querySelector('[data-appearance-field="boundaryDash"] [data-value="solid"]').click();
    const edited = mm().boundaries.find(entry => entry.id === added.id);
    equal([edited.label, edited.dash], ["阶段一", "solid"], "boundary title or line did not save");
    check(!frame("map").querySelector('rect.folio-map-boundary[data-boundary-id="' + added.id + '"]').hasAttribute("stroke-dasharray"), "solid boundary still dashed");

    openPanel("b").querySelector('[data-appearance-field="mapExtra"] [data-value="summary"]').click();
    const editor = host.querySelector(".folio-card-editor");
    check(editor, "new summary did not open its editor");
    editor.value = "Wrap-up";
    key("Enter", { metaKey: true });
    const [summary] = mm().summaries;
    equal([summary.from, summary.topic.text], ["b", "Wrap-up"], "summary was not added and named");
    const summaryTopic = frame("map").querySelector('[data-topic-id="' + summary.topic.id + '"]');
    check(summaryTopic?.dataset.summary === "true" && frame("map").querySelector(".folio-map-summary-brace"), "summary was not drawn with a brace");
    const map = findNode("map");
    const box = summaryTopic.getBoundingClientRect(), card = frame("map").getBoundingClientRect();
    check(box.right <= card.right + 1, "map card does not include its summary");
    openPanel(summary.topic.id).querySelector('.folio-map-extra-remove').click();
    equal(mm().summaries, undefined, "summary was not removed");
    board.history(false);
    equal(mm().summaries.length, 1, "summary removal was not undoable");
    check(session.doc.source.includes('"legacy"'), "legacy boundary was lost");
  });

  await scenario("mind-map topics are picked together, framed, summed up with subtopics, copied and pasted", () => {
    const { board, host, session } = mount({
      nodes: [{
        id: "map", type: "text", x: 0, y: 0, width: 470, height: 260, text: "Root",
        folio: { kind: "mindmap", ox: 70, oy: 130, mm: {
          layout: "right", root: { id: "root", text: "Root", children: [
            { id: "a", text: "Alpha", children: [{ id: "a1", text: "Alpha one", children: [] }] },
            { id: "b", text: "Beta", children: [] }, { id: "c", text: "Gamma", children: [] },
          ] },
        } },
      }], edges: [],
    });
    const mm = () => findNode("map").folio.mm;
    const topicEl = id => host.querySelector('[data-topic-id="' + id + '"]');
    const text = id => topicEl(id).querySelector(".folio-map-topic-text");
    const click = (id, options = {}) => {
      const at = point(text(id));
      // A plain press would start a card drag; a picking press stops at the topic.
      if (options.shiftKey) text(id).dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, clientX: at.x, clientY: at.y, ...options }));
      text(id).dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: at.x, clientY: at.y, ...options }));
    };
    board.select(["map"]);
    click("a");
    click("c", { shiftKey: true });
    equal([board.selected.size, topicEl("a").dataset.active, topicEl("c").dataset.picked], [1, "true", "true"], "shift-click did not pick a second topic");
    hostBar("single").querySelector(`[aria-label="${ui("主题操作", "Topic actions")}"]`).click();
    host.querySelector('.folio-card-popover[data-tool="topic"] [data-appearance-field="mapExtra"] [data-value="boundary"]').click();
    const [frameEntry] = mm().boundaries;
    equal([frameEntry.parent, frameEntry.from, frameEntry.to], ["root", "a", "c"], "boundary did not span the picked topics");

    // A summary takes subtopics with Tab; they sit past its brace.
    click("b");
    hostBar("single").querySelector(`[aria-label="${ui("主题操作", "Topic actions")}"]`).click();
    host.querySelector('.folio-card-popover[data-tool="topic"] [data-appearance-field="mapExtra"] [data-value="summary"]').click();
    let editor = host.querySelector(".folio-card-editor");
    editor.value = "要点";
    key("Enter", { metaKey: true });
    const summaryId = mm().summaries[0].topic.id;
    topicEl(summaryId).focus();
    key("Tab", {}, topicEl(summaryId));
    editor = host.querySelector(".folio-card-editor");
    check(editor, "Tab on a summary did not start a subtopic");
    editor.value = "细节";
    key("Enter", { metaKey: true });
    const [sub] = mm().summaries[0].topic.children;
    equal(sub?.text, "细节", "summary subtopic was not saved");
    const subBox = topicEl(sub.id).getBoundingClientRect(), sumBox = topicEl(summaryId).getBoundingClientRect();
    check(subBox.left > sumBox.right && frame("map").getBoundingClientRect().right >= subBox.right - 1, "summary subtopic was not laid out past the summary inside the card");

    // ⌘C on a topic copies its branch as a map; ⌘V on another topic grafts it there.
    click("a");
    const copied = clipboard("copy", {}, topicEl("a"));
    check(copied.handled, "topic copy was not handled");
    const bundle = JSON.parse(copied.data.getData("application/x-folio-canvas"));
    equal([bundle.nodes.length, bundle.nodes[0].folio.mm.root.text], [1, "Alpha"], "copied topic was not a map of its branch");
    equal(copied.data.getData("text/plain"), "- Alpha\n  - Alpha one", "copied topic text was not an outline");
    click("b");
    check(clipboard("paste", { "application/x-folio-canvas": copied.data.getData("application/x-folio-canvas") }, topicEl("b")).handled, "topic paste was not handled");
    const pasted = mm().root.children.find(t => t.id === "b").children;
    equal([pasted.length, pasted[0].text, pasted[0].children[0].text], [1, "Alpha", "Alpha one"], "copied branch was not grafted under the topic");
    check(pasted[0].id !== "a" && pasted[0].children[0].id !== "a1", "grafted branch kept clashing ids");
    // Lines of text become subtopics in one step.
    click("c");
    clipboard("paste", { "text/plain": "- 一\n- 二\n\n三" }, topicEl("c"));
    equal(mm().root.children.find(t => t.id === "c").children.map(t => t.text), ["一", "二", "三"], "pasted lines did not become subtopics");
    board.history(false);
    equal(mm().root.children.find(t => t.id === "c").children.length, 0, "pasted lines were not one undo step");

    // Picked topics are deleted together; ⌘X takes a branch out.
    click("a");
    click("c", { shiftKey: true });
    key("Delete", {}, topicEl("a"));
    equal(mm().root.children.map(t => t.id), ["b"], "picked topics were not deleted together");
    board.history(false);
    click("c");
    const cut = clipboard("cut", {}, topicEl("c"));
    check(cut.handled && !mm().root.children.some(t => t.id === "c"), "cut did not take the topic out");
    equal(session.doc.data.nodes.length, 1, "cut removed the card instead of the topic");
    // The copied branch pasted onto the board is a new map card.
    board.select([]);
    active.stage.focus();
    clipboard("paste", { "application/x-folio-canvas": cut.data.getData("application/x-folio-canvas") }, active.stage);
    const maps = session.doc.data.nodes.filter(n => n.folio?.kind === "mindmap");
    equal([maps.length, maps[1]?.folio.mm.root.text], [2, "Gamma"], "copied branch did not paste as a new map");
  });

  await scenario("mind-map branches split onto the canvas and merge into another map", () => {
    const map = (id, x, y, children) => ({
      id, type: "text", x, y, width: 400, height: 200, text: id,
      folio: { kind: "mindmap", ox: 70, oy: 100, mm: { layout: "right", theme: "classic", root: { id: id + "-root", text: id, children } } },
    });
    const { board, host, session } = mount({ nodes: [
      map("one", 0, 0, [{ id: "a", text: "Alpha", children: [{ id: "a1", text: "Leaf", children: [] }] }, { id: "b", text: "Beta", children: [] }]),
      map("two", 0, 420, [{ id: "c", text: "Gamma", children: [] }]),
    ], edges: [] });
    const topic = id => host.querySelector('[data-topic-id="' + id + '"] .folio-map-topic-text');
    // A branch is dragged on its own once its topic is picked (a plain press moves the whole map).
    const drag = (from, to) => {
      const el = document.elementFromPoint(from.x, from.y);
      el.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: from.x, clientY: from.y }));
      pointer("pointerdown", from);
      pointer("pointermove", { x: from.x + 20, y: from.y + 20 });
      pointer("pointermove", to);
      check(document.querySelector(".folio-topic-ghost"), "dragged branch had no ghost");
      pointer("pointerup", to);
      check(!document.querySelector(".folio-topic-ghost"), "ghost was left behind");
    };
    board.select(["one"]);
    const blank = point(active.stage, .82, .45);
    check(!document.elementFromPoint(blank.x, blank.y).closest(".fc-frame"), "test drop point is not blank");
    drag(point(topic("a")), blank);
    const nodes = session.doc.data.nodes;
    equal(nodes.length, 3, "branch did not split into a new map");
    const split = nodes[2];
    equal([split.folio.kind, split.folio.mm.root.id, split.folio.mm.root.children[0].id, split.text], ["mindmap", "a", "a1", "Alpha"], "new map does not hold the branch");
    equal(findNode("one").folio.mm.root.children.map(t => t.id), ["b"], "branch stayed in its first map");
    check(board.selected.has(split.id), "new map was not selected");
    board.history(false);
    equal(session.doc.data.nodes.length, 2, "split was not one undo step");
    equal(findNode("one").folio.mm.root.children.map(t => t.id), ["a", "b"], "undo did not restore the branch");

    board.select(["one"]);
    drag(point(topic("b")), point(topic("c")));
    equal(findNode("one").folio.mm.root.children.map(t => t.id), ["a"], "merged branch stayed in its first map");
    equal(findNode("two").folio.mm.root.children[0].children.map(t => t.id), ["b"], "branch did not join the other map's topic");
    equal(session.doc.data.nodes.length, 2, "merge created a card");
    board.history(false);
    equal([findNode("one").folio.mm.root.children.length, findNode("two").folio.mm.root.children[0].children.length], [2, 0], "merge was not one undo step");
  });

  await scenario("legacy topic link renders at its actual topic and can be dragged to another topic", () => {
    const { session, host } = mount({
      nodes: [note("note", 0, 120, "Note"), {
        id: "map", type: "text", x: 410, y: 30, width: 365, height: 240, text: "Root",
        folio: { kind: "mindmap", ox: 40, oy: 80, mm: {
          layout: "right", theme: 0, size: "normal",
          root: { id: "root", text: "Root", children: [{ id: "child", text: "Child", children: [] }] }
        } }
      }],
      edges: [{ id: "topic-edge", fromNode: "note", toNode: "map", fromSide: "right", toSide: "left",
        folio: { route: "straight", toTopic: "child" } }]
    });
    const topic = id => frame("map").querySelector('[data-topic-id="' + id + '"]');
    const path = () => host.querySelector(".fc-hit");
    function endpointOn(id) {
      const line = path();
      const tip = line.getPointAtLength(line.getTotalLength());
      const screen = svgPoint(line, tip.x, tip.y);
      const rect = topic(id).getBoundingClientRect();
      return screen.x >= rect.left - 1 && screen.x <= rect.right + 1 &&
        screen.y >= rect.top - 1 && screen.y <= rect.bottom + 1 &&
        Math.min(Math.abs(screen.x - rect.left), Math.abs(screen.x - rect.right),
          Math.abs(screen.y - rect.top), Math.abs(screen.y - rect.bottom)) < 1;
    }
    check(endpointOn("child"), "legacy edge rendered at the card boundary instead of the child topic");
    const line = path();
    const approach = line.getPointAtLength(line.getTotalLength() / 4);
    check(selectAt(svgPoint(line, approach.x, approach.y)).classList.contains("fc-hit"),
      "edge to a real topic could not be selected");
    const port = host.querySelectorAll(".fc-port")[1];
    pointer("pointerdown", point(port));
    pointer("pointermove", point(topic("root")));
    pointer("pointerup", point(topic("root")));
    equal(session.doc.data.edges[0].folio.toTopic, "root", "endpoint drag did not update the stored topic ID");
    check(endpointOn("root"), "end point was not drawn on its newly selected topic");
  });

  const groupedLinks = {
    nodes: [group("g", 0, 0, 620, 352, "Group"),
      note("a", 65, 60, "A"), note("b", 255, 60, "B"), note("c", 435, 120, "C")],
    edges: [{
      id: "e", fromNode: "a", toNode: "b", fromSide: "right", toSide: "left"
    }],
    folio: { lines: [{
      id: "free", fromNode: "b", toNode: "",
      folio: { to: { x: 365, y: 240 } }
    }] }
  };

  await scenario("rewiring an edge end updates the visible route", () => {
    const { session, board, host } = mount(groupedLinks);
    const line = host.querySelector(".fc-hit");
    const mark = line.getPointAtLength(line.getTotalLength() / 2);
    selectAt(svgPoint(line, mark.x, mark.y));
    const port = host.querySelectorAll(".fc-port")[1];
    pointer("pointerdown", point(port));
    pointer("pointermove", point(frame("c")));
    pointer("pointerup", point(frame("c")));
    equal(session.doc.data.edges[0].toNode, "c", "endpoint drag failed to update the native node ID");
    equal(board.routes.get("e").toNodeId, "c", "the rewired node was not drawn");
  });

  await scenario("copying a group keeps remapped edge ends and moves free ends", () => {
    const { session, board } = mount(groupedLinks);
    selectAt(point(frame("g"), .02, .16));
    const payload = clipboard("copy").data.getData(clipboardType);
    check(payload, "group did not write a clipboard bundle");
    selectAt(blankStage());
    clipboard("paste", { [clipboardType]: payload });
    const copy = session.doc.data.edges[1];
    const route = board.routes.get(copy.id);
    const free = session.doc.data.folio.lines[1];
    const freeRoute = board.routes.get(free.id);
    const [original, pasted] = [session.doc.data.nodes[0], session.doc.data.nodes.at(-groupedLinks.nodes.length)];
    const shift = { x: pasted.x - original.x, y: pasted.y - original.y };
    check(shift.x || shift.y, "the paste covered the group it was copied from");
    const end = groupedLinks.folio.lines[0].folio.to;
    equal([route.fromNodeId, route.toNodeId, freeRoute.x2, freeRoute.y2], [copy.fromNode, copy.toNode, end.x + shift.x, end.y + shift.y],
      "copied edge ends fell out of sync with the copied group");
  });

  await scenario("dropping URI and vault links creates actionable reference cards", () => {
    const { session, openLinks } = mount({ nodes: [], edges: [] });
    check(drop({ "text/uri-list": "https://example.test/details#top" }), "URI drop did not use normal drop handler");
    const [link] = session.doc.data.nodes;
    const anchor = frame(link.id).querySelector(".folio-link-title");
    equal([link.type, anchor?.href, anchor?.getAttribute("target")],
      ["link", "https://example.test/details#top", "_blank"], "web link card did not render an actionable anchor");
    check(drop({ "text/plain": "[[Note#Section]]" }), "vault link drop did not use normal drop handler");
    const file = session.doc.data.nodes.at(-1);
    equal([file.type, file.file, file.subpath], ["file", reference.path, "#Section"],
      "vault reference card did not keep the heading scope");
    frame(file.id).querySelector(".folio-file-open").click();
    equal(openLinks, [[reference.path + "#Section", canvasFile.path, false]], "reference button did not open the intended section");
  });

  await scenario("the file and link tools ask first, from the rail's menu and the right-click grid alike (F-65, F-66)", async () => {
    const { board, session, saved, stage, host } = mount({ nodes: [], edges: [] });
    const nodes = () => session.doc.data.nodes;
    const middle = node => [node.x + node.width / 2, node.y + node.height / 2];
    const near = (node, at, label) => check(middle(node).every((v, i) => Math.abs(v - [at.x, at.y][i]) <= 1), label + ": " + middle(node));
    const spot = blankStage();
    const at = board.point({ clientX: spot.x, clientY: spot.y });
    const grid = label => {
      stage.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: spot.x, clientY: spot.y }));
      [...host.querySelectorAll(".fc-menu-create-tool")].find(b => b.getAttribute("aria-label").includes(label)).click();
    };
    const rows = () => [...host.querySelectorAll(".fc-tool-popover .fc-menu-choice")];
    const file = ui("文件", "File");
    // The system dialog is the real input element; only its opening is replaced.
    const open = HTMLInputElement.prototype.click;
    let dialog;
    HTMLInputElement.prototype.click = function () { if (this.type === "file") dialog = this; else open.call(this); };
    const run = async action => {
      const original = board.importFiles.bind(board);
      let settled = false;
      board.importFiles = (...args) => original(...args).finally(() => { settled = true; });
      action();
      // Timers keep the browser's virtual time yielding to the native file reads.
      const start = performance.now();
      while (!settled && performance.now() - start < 5000) await new Promise(resolve => setTimeout(resolve, 10));
      board.importFiles = original;
      check(settled, "the import did not finish");
    };
    try {
      grid(file);
      check(!rows().length && !nodes().length, "the file tool opened a second menu or placed a blank card");
      check(dialog?.multiple && !dialog.accept, "the dialog does not take several files of any kind");
      dialog.dispatchEvent(new Event("cancel"));
      await Promise.resolve();
      equal([nodes().length, dialog.isConnected], [0, false], "a cancelled dialog left something behind");
      const canvas = document.createElement("canvas");
      canvas.width = 120; canvas.height = 60;
      const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
      grid(file);
      const chosen = new DataTransfer();
      chosen.items.add(new File([blob], "local.png", { type: "image/png" }));
      dialog.files = chosen.files;
      await run(() => dialog.dispatchEvent(new Event("change")));
      equal([nodes().length, nodes()[0].file, nodes()[0].width, saved.length], [1, "Attachments/local.png", 120, 1], "a local picture did not become an attachment card");
      near(nodes()[0], at, "the local picture is not at the click");
      // A file already in the vault is shown from its place, not copied.
      board.vaultPathOf = () => reference.path;
      board.createFromTool("file");
      const inside = new DataTransfer();
      inside.items.add(new File(["# Note"], "Note.md", { type: "text/markdown" }));
      dialog.files = inside.files;
      await run(() => dialog.dispatchEvent(new Event("change")));
      equal([nodes().at(-1).file, saved.length], [reference.path, 1], "a vault file was copied");
    } finally { HTMLInputElement.prototype.click = open; }
    const asks = [];
    board.pickVaultFile = async (...args) => { asks.push(args); return reference.path; };
    grid(ui("库内笔记", "Vault note"));
    check(!rows().length, "the note tool asks where from");
    for (let i = 0; i < 50 && nodes().length < 3; i++) await new Promise(resolve => setTimeout(resolve, 5));
    equal([nodes().length, nodes().at(-1).file, asks], [3, reference.path, [["", true]]], "the note tool did not add a vault note");
    near(nodes().at(-1), at, "the vault note is not at the click");
    let asked;
    board.askLink = where => { asked = where; };
    grid(ui("网页链接", "Web link"));
    check(asked && Math.abs(asked.x - at.x) <= 1 && nodes().length === 3, "the link tool did not ask for an address");
    grid(ui("便签", "Sticky note"));
    equal(nodes().at(-1).folio.kind, "sticky", "other tools no longer place at once");
    near(nodes().at(-1), at, "the sticky note is not at the click");
  });

  await scenario("menu cut removes only the cards copied, preserving a later card or line selection", async () => {
    const { board, session } = mount({
      nodes: ["a", "b", "c", "d"].map((id, i) => note(id, 200 * i, 0, id)),
      edges: [{ id: "ab", fromNode: "a", toNode: "b" }, { id: "cd", fromNode: "c", toNode: "d" }]
    });
    let written, finish, fail;
    const original = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: {
      writeText: packet => new Promise((resolve, reject) => { written = JSON.parse(packet); finish = resolve; fail = reject; })
    } });
    const before = session.doc.source, count = notices.length;
    try {
      board.select(["a"]);
      let cut = board.menuCopy(true);
      board.select(["b"]);
      finish(); await cut;
      equal([written.nodes.map(n => n.id), board.nodes.map(n => n.id), selectedIds()], [["a"], ["b", "c", "d"], ["b"]], "cut followed the selection");
      board.history();
      equal(session.doc.source, before, "undo did not restore the cut with its line");
      board.select(["a", "b"]);
      cut = board.menuCopy(true);
      board.select([], "cd");
      finish(); await cut;
      equal([written.edges.map(e => e.id), board.nodes.map(n => n.id), [...board.pickedEdges]], [["ab"], ["c", "d"], ["cd"]], "multi-cut affected another line");
      board.history();
      board.select(["a"]);
      cut = board.menuCopy(true);
      fail(Error("clipboard busy")); await cut;
      equal(session.doc.source, before, "failed copy deleted a card");
      cut = board.menuCopy(true);
      board.patch("a", { text: "changed" });
      finish(); await cut;
      equal([findNode("a")?.text, notices.length - count], ["changed", 2], "a changed source was cut or silently skipped");
      cut = board.menuCopy(true);
      board.commit(d => { d.edges.push({ id: "ac", fromNode: "a", toNode: "c" }); });
      finish(); await cut;
      check(findNode("a") && board.data.edges.some(e => e.id === "ac"), "an intervening connection was deleted");
      cut = board.menuCopy(true);
      board.destroy();
      finish(); await cut;
      equal(findNode("a")?.text, "changed", "a closed board committed a cut");
    } finally {
      notices.splice(count);
      if (original) Object.defineProperty(navigator, "clipboard", original);
      else delete navigator.clipboard;
    }
  });

  for (const target of ["canvas", "table"]) await scenario("merged clipboard cells keep their columns in a " + target, async () => {
    const { board, stage, session, scheduled, getDisk } = mount({ nodes: [], edges: [] });
    if (target === "table") board.add("table");
    const before = session.doc.source;
    const html = "<table><tbody><tr><td>A</td><td>B</td><td>C</td></tr><tr><td rowspan=2 colspan=2>D</td><td>E</td></tr><tr><td>F</td></tr></tbody></table>";
    const grid = [["A", "B", "C"], ["D", "", "E"], ["", "", "F"]];
    equal(window.folioModules.sheetPaste.sheetMarkdown(html), "| A | B | C |\n| --- | --- | --- |\n| D |  | E |\n|  |  | F |", "note paste");
    check(clipboard("paste", { "text/html": html, "text/plain": "wrong\tdata" }, stage).handled, "paste missed");
    await Promise.all(scheduled);
    const { nodes } = JSON.parse(getDisk());
    equal(nodes.length, 1, "unexpected new table");
    equal(parseMarkdownTable(nodes[0].text).grid, grid, "a merged column shifted");
    board.history();
    equal(session.doc.source, before, "one undo did not restore the original table");
  });

  await scenario("row spans including zero stop at a table section boundary", () => {
    const html = "<table><tbody><tr><td rowspan=0>A</td><td rowspan=8>B</td><td>C</td></tr><tr><td>D</td></tr></tbody><tbody><tr><td>E</td><td>F</td><td>G</td></tr></tbody></table>";
    const expected = [["A", "B", "C"], ["", "", "D"], ["E", "F", "G"]];
    equal(window.folioRequire("./table").parseHtmlTable(html), expected, "table section shift");
    equal(parseMarkdownTable(window.folioModules.sheetPaste.sheetMarkdown(html)).grid, expected, "note section shift");
  });

  function delayedPages() {
    const { net } = window.obsidianShim, respond = net.respond;
    const pages = [];
    net.respond = () => new Promise(resolve => pages.push(title => resolve({
      status: 200, headers: { "content-type": "text/html" }, arrayBuffer: new TextEncoder().encode("<title>" + title + "</title>").buffer
    })));
    return { pages, restore: () => { net.respond = respond; } };
  }

  for (const save of [true, false]) await scenario("a pending link preview waits for URL " + (save ? "submission" : "cancellation"), async () => {
    const { board } = mount({ nodes: [], edges: [] });
    const { pages, restore } = delayedPages();
    const url = "https://example.test/book";
    try {
      const id = window.folioRequire("./links").addLink(board, url);
      board.items.get(id).ctrl.edit();
      const input = frame(id).querySelector("input.folio-card-editor");
      input.value = url + "/new";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      pages[0]("old"); await tick();
      check(document.activeElement === input && input.isConnected && input.value === url + "/new", "the page destroyed the draft");
      key(save ? "Enter" : "Escape", {}, input);
      await tick();
      if (save) {
        equal([findNode(id).url, findNode(id).folio?.preview], [url + "/new", undefined], "old result reached new URL");
        pages[1]("new"); await tick();
      }
      equal(findNode(id).folio?.preview?.title, save ? "new" : "old", "wrong preview after editing");
    } finally { restore(); }
  });

  await scenario("the last requested preview wins and respects a manual resize", async () => {
    const { board } = mount({ nodes: [], edges: [] });
    const { pages, restore } = delayedPages();
    const { addLink, loadPreview } = window.folioRequire("./links");
    try {
      const id = addLink(board, "https://example.test/page");
      const next = loadPreview(board, id, true);
      board.patch(id, { width: 190, height: 100, x: 125, y: 100 });
      pages[1]("new"); await next;
      pages[0]("old"); await tick();
      const n = findNode(id);
      equal([n.folio.preview.title, n.width, n.height, n.x, n.y], ["new", 190, 100, 125, 100], "a stale request or automatic sizing won");
      board.history();
      equal(findNode(id).folio?.preview, undefined, "manual refresh was not one step");
      const earlier = loadPreview(board, id, true), later = loadPreview(board, id, true);
      pages[2]("early"); await earlier;
      check(frame(id).classList.contains("is-link-loading"), "earlier request hid pending one");
      board.select([id]); board.remove(); board.history();
      pages[3]("late"); await later;
      equal(findNode(id).folio?.preview, undefined, "an obsolete request changed the restored card");
    } finally { restore(); }
  });

  for (const undoFirst of [true, false]) await scenario("a preview arriving " + (undoFirst ? "after" : "before") + " undo follows its link through history", async () => {
    const { board, session } = mount({ nodes: [], edges: [] });
    const { pages, restore } = delayedPages();
    try {
      const id = window.folioRequire("./links").addLink(board, "https://example.test/link");
      const other = board.add("sticky");
      if (undoFirst) board.history();
      pages[0]("kept"); await tick();
      if (!undoFirst) board.history();
      const state = () => [findNode(id)?.folio?.preview?.title, findNode(id)?.width, !!findNode(other), session.doc.redoStack.length];
      equal(state(), ["kept", 320, false, 1], "an independent step swallowed the preview or redo");
      board.history();
      equal(board.nodes.length, 0, "undo addition left the link");
      board.history(true); board.history(true);
      equal(state(), ["kept", 320, true, 0], "redo lost preview or other card");
      board.history(); board.add("note");
      equal(session.doc.redoStack.length, 0, "new content did not start a branch");
    } finally { restore(); }
  });

  await scenario("calendar navigation preserves redo without replaying calendar content", async () => {
    const { board, session, host } = mount({ nodes: [], edges: [] });
    const id = board.add("calendar");
    board.patch(id, { folio: { ...findNode(id).folio, title: "Revised" } }, { redraw: true });
    const other = board.add("sticky");
    board.history(); board.select([id]);
    host.querySelectorAll(".folio-cal-btn")[2].click();
    const anchor = findNode(id).folio.anchor;
    check(anchor && session.doc.redoStack.length === 1, "navigation cleared redo");
    board.history(true);
    check(findNode(other) && findNode(id).folio.anchor === anchor, "redo lost the current month");
    board.history(); board.history();
    check(findNode(id).folio.title !== "Revised" && findNode(id).folio.anchor === anchor, "undo mixed calendar content with navigation");
    board.select([id]);
    host.querySelectorAll(".folio-cal-btn")[1].click();
    board.history(true);
    equal([findNode(id).folio.title, findNode(id).folio.anchor], ["Revised", undefined], "today was not preserved");
  });

  await scenario("a new web link reads its page into a preview card", async () => {
    const { board, session, saved, host } = mount({ nodes: [], edges: [] });
    const { net, notices } = window.obsidianShim;
    const respond = net.respond, warn = console.warn;
    const canvas = document.createElement("canvas");
    canvas.width = 200; canvas.height = 100;
    const cover = await (await new Promise(resolve => canvas.toBlob(resolve, "image/png"))).arrayBuffer();
    const asked = [];
    net.respond = ({ url }) => {
      asked.push(url);
      if (url.endsWith("/cover")) return { status: 200, headers: { "Content-Type": "image/png" }, arrayBuffer: cover };
      if (url.includes("missing")) return { status: 404, headers: {}, arrayBuffer: new ArrayBuffer(0) };
      const picture = url.includes("plain") ? "" : '<meta property="og:image" content="/cover">';
      const html = `<html><head><title>Fallback</title><meta property="og:title" content="A &amp; B"><meta name="description" content="Words\n about it">${picture}</head></html>`;
      return { status: 200, headers: { "content-type": "text/html; charset=utf-8" }, arrayBuffer: new TextEncoder().encode(html).buffer };
    };
    console.warn = () => {};
    const images = window.testImages;
    window.testImages = { ...images, "Attachments/example.test preview.png": canvas.toDataURL() };
    const node = id => session.doc.data.nodes.find(n => n.id === id);
    const settled = async (id, done) => {
      for (let i = 0; i < 400 && !done(); i++) await new Promise(resolve => setTimeout(resolve, 10));
      check(done(), "the preview did not settle: " + JSON.stringify(node(id)));
    };
    const idle = id => !board.items.get(id).el.classList.contains("is-link-loading");
    try {
      const { addLink, loadPreview } = window.folioRequire("./links");
      const id = addLink(board, "https://example.test/page", { x: 200, y: 200 });
      check(!idle(id), "the card does not show that its page is being read");
      await settled(id, () => node(id).folio?.preview && idle(id));
      const { url, title, description, cover: path } = node(id).folio.preview;
      equal([url, title, description], ["https://example.test/page", "A & B", "Words about it"], "the page's own words were not kept");
      equal(asked, ["https://example.test/page", "https://example.test/cover"], "unexpected requests");
      equal([saved.length, /example\.test preview\.png$/.test(path)], [1, true], "the cover was not saved as an attachment");
      equal([node(id).width, node(id).height, node(id).x + node(id).width / 2], [320, 272, 200], "the card did not make room about its middle");
      const card = frame(id);
      equal([card.querySelector(".folio-link-title").textContent, card.querySelector(".folio-link-description").textContent, card.querySelector(".folio-link-source-text").textContent],
        ["A & B", "Words about it", "example.test/page"], "the preview card shows other words");
      check(card.querySelector(".folio-link-cover"), "the cover is not shown");
      // The preview belongs to the step that added the link.
      board.history();
      equal(session.doc.data.nodes.length, 0, "undo stopped at the link without its preview");
      board.history(true);
      equal(node(id).folio.preview.title, "A & B", "redo lost the preview");
      // Another address does not wear the old page's preview.
      board.patch(id, { url: "https://example.test/other" }, { redraw: true });
      check(!frame(id).querySelector(".folio-link-cover") && frame(id).querySelector(".folio-link-title").textContent === "example.test", "a new address kept the old preview");
      const plain = addLink(board, "https://example.test/plain", { x: 900, y: 200 });
      await settled(plain, () => node(plain).folio?.preview && idle(plain));
      equal([node(plain).folio.preview.cover, saved.length, !!frame(plain).querySelector(".folio-link-cover")], [undefined, 1, false], "a page without a picture");
      const before = notices.length;
      const missing = addLink(board, "https://example.test/missing", { x: 900, y: 600 });
      await settled(missing, () => idle(missing));
      equal([node(missing).url, node(missing).folio?.preview, notices.length - before], ["https://example.test/missing", undefined, 1], "an unreadable page");
      notices.splice(before);
      board.prefs.linkPreview = false;
      const count = asked.length;
      const off = addLink(board, "https://example.test/off", { x: 200, y: 700 });
      equal([asked.length, idle(off)], [count, true], "previews that are off still read the page");
      await loadPreview(board, off, true);
      equal(node(off).folio.preview.title, "A & B", "a preview cannot be asked for");
      board.history();
      equal([node(off).url, node(off).folio?.preview], ["https://example.test/off", undefined], "an asked-for preview is not a step of its own");
      check(host.isConnected, "the board closed");
    } finally { net.respond = respond; console.warn = warn; window.testImages = images; board.prefs.linkPreview = true; }
  });

  await scenario("pasted screenshots and dropped files become attachment cards", async () => {
    const { board, session, saved, stage } = mount({ nodes: [], edges: [] });
    // Paste and drop dispatch synchronously but the import includes media decoding and vault writes.
    const importFiles = board.importFiles.bind(board);
    let pending;
    board.importFiles = (...args) => {
      pending = importFiles(...args);
      return pending;
    };
    const imported = async (count, message) => {
      check(pending, "no attachment import started");
      // Keep virtual time yielding to native Blob reads while awaiting the actual import.
      const start = performance.now();
      let timer;
      const timeout = new Promise((_, reject) => {
        timer = setInterval(() => {
          if (performance.now() - start >= 5000) reject(new Error(message + " (import timed out)"));
        }, 10);
      });
      try {
        await Promise.race([pending, timeout]);
      } finally {
        clearInterval(timer);
        pending = undefined;
      }
      equal(session.doc.data.nodes.length, count, message);
    };
    const canvas = document.createElement("canvas");
    canvas.width = 200;
    canvas.height = 100;
    const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
    const clipboard = new DataTransfer();
    clipboard.items.add(new File([blob], "image.png", { type: "image/png" }));
    const paste = new ClipboardEvent("paste", { clipboardData: clipboard, bubbles: true, cancelable: true });
    stage.dispatchEvent(paste);
    check(paste.defaultPrevented, "image paste was not handled");
    await imported(1, "pasted image did not become a card");
    const [image] = session.doc.data.nodes;
    check(/^Attachments\/Pasted image \d{14}\.png$/.test(image.file), "pasted image was not named like Obsidian: " + image.file);
    equal([image.type, image.width, image.height], ["file", 200, 100], "pasted image card did not take the picture's shape");
    equal(saved[0], [image.file, blob.size], "pasted image bytes were not stored");

    // Simulate an attachment write slower than the former one-second polling limit.
    const vault = board.view.app.vault;
    const write = vault.createBinary.bind(vault);
    vault.createBinary = async (path, bytes) => {
      if (path.endsWith("chart.png")) await new Promise(resolve => setTimeout(resolve, 1200));
      return write(path, bytes);
    };
    const files = new DataTransfer();
    files.items.add(new File(["# Plan"], "Plan: v1.md", { type: "text/markdown" }));
    files.items.add(new File([blob], "chart.png", { type: "image/png" }));
    const p = blankStage();
    const dropped = new DragEvent("drop", { dataTransfer: files, bubbles: true, cancelable: true, clientX: p.x, clientY: p.y });
    document.elementFromPoint(p.x, p.y).dispatchEvent(dropped);
    check(dropped.defaultPrevented, "file drop was not handled");
    await imported(3, "dropped files did not become cards");
    const [plan, chart] = session.doc.data.nodes.slice(1);
    equal(saved.slice(1), [[plan.file, 6], [chart.file, blob.size]], "dropped file bytes were not stored");
    equal([plan.file, chart.file], ["Attachments/Plan v1.md", "Attachments/chart.png"], "dropped files were not stored under safe names");
    check(chart.x >= plan.x + plan.width, "dropped files were not laid out in a row");
    equal([...board.selected].sort(), [plan.id, chart.id].sort(), "dropped cards were not selected");
    board.history(false);
    equal(session.doc.data.nodes.length, 1, "dropped files were not one undo step");
  });

  await scenario("a press inside groups picks the outermost group first, then one level per press (F-13)", () => {
    const { board, host } = mount({ nodes: [
      group("outer", 0, 0, 520, 420, "Outer"), group("inner", 40, 40, 320, 280, "Inner"), note("n", 100, 120, "卡片"),
    ], edges: [] });
    const press = () => selectAt(point(frame("n")));
    press();
    equal(selectedIds(), ["outer"], "the first press did not pick the outer group");
    press();
    equal(selectedIds(), ["inner"], "the second press did not go one level in");
    press();
    equal(selectedIds(), ["n"], "the third press did not reach the card");
    press();
    equal(selectedIds(), ["n"], "a press on the picked card left it");
    board.select([]);
    selectAt(point(frame("n")), { shiftKey: true });
    equal(selectedIds(), ["n"], "Shift did not pick the card itself");
    // Border connection points belong to the selected card only: by an unpicked card in a group
    // the press picks the group; once the card is picked, its band over the group offers a point.
    const dots = host.querySelector(".fc-connect-dots");
    board.prefs.connectHover = true;
    board.select([]);
    const r = frame("n").getBoundingClientRect();
    const band = { x: r.right + 14, y: r.top + r.height / 2 };
    pointer("pointermove", band, { buttons: 0 });
    check(dots.hidden, "an unpicked card in a group showed a connection point");
    selectAt(band);
    check(!board.connecting, "a press by an unpicked card started a connection");
    equal(selectedIds(), ["outer"], "a press on the group body by the card did not pick the group");
    board.select(["n"]);
    pointer("pointermove", band, { buttons: 0 });
    check(!dots.hidden, "the picked card showed no point where its band lies over the group");
    pointer("pointermove", { x: Math.max(4, r.left - 200), y: Math.max(4, r.top - 200) }, { buttons: 0 });
    board.prefs.connectHover = false;
    // A picked group answers a drag that starts on its card by moving whole, and stays picked.
    board.select(["outer"]);
    const from = point(frame("n")), to = { x: from.x + 60, y: from.y };
    pointer("pointerdown", from);
    pointer("pointermove", { x: from.x + 30, y: from.y });
    pointer("pointermove", to);
    pointer("pointerup", to);
    equal(selectedIds(), ["outer"], "dragging the card of a picked group changed the selection");
    check(board.items.get("outer").node.x > 0 && board.items.get("n").node.x - board.items.get("outer").node.x === 100,
      "dragging the card of a picked group did not move the group whole");
  });

  await scenario("a to-do box shows a hand only while it answers, and Shift+click goes straight to the card on top", async () => {
    const markdown = (source, el) => {
      for (const line of source.split("\n")) {
        const item = el.createEl("li");
        const box = item.createEl("input", { cls: "task-list-item-checkbox" });
        box.type = "checkbox";
        item.append(line.slice(6));
        const link = item.createEl("a");
        link.textContent = "link";
      }
    };
    const todo = (id, x, y) => ({ id, type: "text", x, y, width: 236, height: 120, text: "- [ ] 甲\n- [ ] 乙", folio: { kind: "checklist" } });
    const { board } = mount({ nodes: [
      group("outer", 0, 0, 420, 420, "Outer"), group("inner", 40, 60, 320, 280, "Inner"), todo("n", 80, 120),
      { ...group("c", 500, 0, 260, 420, "Container"), folio: { kind: "column" } }, todo("t", 512, 56), todo("u", 512, 188),
      todo("free", 0, 500),
      { id: "k", type: "text", x: 300, y: 500, width: 400, height: 200, text: "## A\n- [ ] 条目", folio: { kind: "kanban" } },
    ], edges: [] }, { markdown });
    await tick();
    const box = (id) => frame(id).querySelector("input[type=checkbox]");
    // Each press ends with the click a real mouse sends.
    const click = (id, options, target = box(id)) => { selectAt(point(target), options); target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ...options })); };
    const hover = (id) => {
      const target = box(id);
      target.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
      return getComputedStyle(target).cursor;
    };
    const leave = (id) => frame(id).querySelector(".fc-card").dispatchEvent(new PointerEvent("pointerleave"));
    const text = (id) => findNode(id).text;
    board.select([]);
    const reached = (id) => { const p = point(box(id)); return document.elementFromPoint(p.x, p.y) === box(id); };
    for (const id of ["n", "t", "k"]) {
      check(hover(id) !== "pointer", "a box that does not answer shows a hand: " + id);
      check(!reached(id), "a box that does not answer takes the pointer and its hover look: " + id);
    }
    check(hover("free") && reached("free"), "a box that answers at once is out of reach");
    equal(hover("free"), "pointer", "a box that answers at once lost its hand");
    // While the pointer stays, picking the container keeps the box quiet; picking the card wakes it.
    board.select(["c"]);
    check(getComputedStyle(box("t")).cursor !== "pointer", "a picked container's box shows a hand");
    board.select(["t"]);
    equal(getComputedStyle(box("t")).cursor, "pointer", "a picked card's box shows no hand");
    check(reached("t"), "a picked card's box is out of reach");
    equal(hover("u"), "pointer", "a box in an entered container shows no hand");
    board.select(["k"]);
    equal(getComputedStyle(box("k")).cursor, "pointer", "a picked board's box shows no hand");
    for (const id of ["n", "t", "u", "k", "free"]) leave(id);

    // Shift goes to the card, also from its box or link, and does not tick or open.
    for (const id of ["n", "t", "k", "free"]) {
      board.select([]);
      const before = text(id);
      click(id, { shiftKey: true });
      equal(selectedIds(), [id], "Shift+click on a box did not pick its card: " + id);
      equal(text(id), before, "Shift+click ticked the box: " + id);
    }
    board.select([]);
    click("n", { shiftKey: true }, frame("n").querySelector("a"));
    equal(selectedIds(), ["n"], "Shift+click on a link did not pick its card");
    // A picked group or container around the card gives way to it.
    board.select(["outer"]);
    click("n", { shiftKey: true });
    equal(selectedIds(), ["n"], "the picked group stayed picked with its card");
    board.select(["c"]);
    click("t", { metaKey: true });
    equal(selectedIds(), ["t"], "the picked container stayed picked with its card");
    // More cards add up, and a selection that already holds the group with its cards keeps it.
    click("u", { shiftKey: true });
    equal(selectedIds().sort(), ["t", "u"], "Shift+click did not add a second card");
    board.select(["c", "t"]);
    click("u", { shiftKey: true });
    equal(selectedIds().sort(), ["c", "t", "u"], "adding a card dropped a container picked with its cards");
    // Once the card is picked, a plain click ticks the box.
    board.select(["n"]);
    click("n");
    equal(text("n"), "- [x] 甲\n- [ ] 乙", "a picked card's box did not tick");
  });

  await scenario("a right click inside groups or a container acts on the outermost one first, and offers its fit", () => {
    const { board, host, session } = mount({ nodes: [
      group("outer", 0, 0, 520, 420, "Outer"), group("inner", 40, 60, 320, 280, "Inner"), note("n", 100, 140, "卡片"),
      { ...group("c", 700, 0, 260, 600, "Container"), folio: { kind: "column" } },
      { ...note("t", 712, 56, "| a | b |\n| --- | --- |\n| 1 | 2 |"), width: 236, folio: { kind: "table" } },
    ], edges: [] });
    const menu = () => host.querySelector(".fc-tool-popover.fc-context-menu");
    const labels = () => [...menu().querySelectorAll("button.fc-context-choice")].map((b) => b.firstChild?.nextSibling?.textContent || b.textContent);
    const fitLabel = ui("适应内容大小", "Fit to content");
    rightClick(frame("n"));
    equal(selectedIds(), ["outer"], "the first right click did not pick the outer group");
    check(menu()?.getAttribute("aria-label") === ui("卡片菜单", "Card menu") && labels().includes(fitLabel), "a group's menu has no fit to content: " + labels());
    key("Escape");
    rightClick(frame("n"));
    equal(selectedIds(), ["outer"], "a second right click went in");
    board.select(["inner"]);
    rightClick(frame("n"));
    equal(selectedIds(), ["inner"], "a right click left the entered group");
    key("Escape");
    // A table in a container: the container's menu, not the table's own, until the table is picked.
    board.select([]);
    const cell = frame("t").querySelector('[data-row="1"][data-col="1"]');
    rightClick(cell);
    equal(selectedIds(), ["c"], "a right click in a container did not pick the container");
    check(!document.querySelector(".fc-table-menu") && labels().includes(fitLabel), "the container's menu did not open with fit to content");
    // Fit closes the stretched container round its card, one undo step.
    const depth = session.doc.undoStack.length;
    [...menu().querySelectorAll("button.fc-context-choice")].find((b) => b.textContent.startsWith(fitLabel)).click();
    equal(findNode("c").height, 44 + 12 + findNode("t").height + 12, "fit did not close the container round its card");
    equal(session.doc.undoStack.length, depth + 1, "fitting the container took more than one step");
    board.select(["t"]);
    selectAt(point(frame("t").querySelector('[data-row="1"][data-col="1"]')));
    rightClick(frame("t").querySelector('[data-row="1"][data-col="1"]'));
    check(document.querySelector(".fc-table-menu"), "a picked table did not open its own menu");
    key("Escape", {}, document.querySelector(".fc-table-menu button"));
  });

  await scenario("fit to content keeps a text card's width and takes its wrapped text's height", () => {
    const long = "这是一段很长的文字，".repeat(12);
    const { board } = mount({ nodes: [
      { id: "d", type: "text", text: long, x: 0, y: 0, width: 250, height: 60, folio: { kind: "text" } },
      { id: "m", type: "text", text: long, x: 0, y: 300, width: 420, height: 60, folio: { kind: "text" } },
      note("s", 600, 0, "短", { width: 250, height: 200 }),
    ], edges: [] });
    board.fitSelectedToContent(["d", "m", "s"]);
    const [d, m, s] = ["d", "m", "s"].map(findNode);
    equal([d.width, m.width, s.width], [250, 420, 250], "fit to content changed a text card's width");
    check(d.height > 60 && m.height > 60 && d.height > m.height, "fit did not take the wrapped text's height: " + JSON.stringify([d.height, m.height]));
    check(s.height < 80, "fit left blank under short text: " + s.height);
    const body = frame("d").querySelector(".folio-card-body");
    check(body.scrollHeight <= body.clientHeight + 1, "the fitted card still cuts off its text");
    // A double click on any resize handle is the same fit: the width stays.
    board.history(false);
    for (const side of ["e", "se", "w", "s"]) {
      board.select(["m"]);
      const handle = frame("m").querySelector(`.fc-resize[data-side="${side}"]`);
      check(handle, "no " + side + " handle on the selected card");
      handle.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true }));
      equal([findNode("m").x, findNode("m").width], [0, 420], "a double click on the " + side + " handle changed the width");
      check(findNode("m").height > 60, "a double click on the " + side + " handle did not fit the height");
      board.history(false);
    }
  });

  await scenario("a click followed by a drag, or a drag followed by one click, does not edit a grouped card", () => {
    const { board, session } = mount({ nodes: [
      group("g", 60, 60, 660, 440, "Group"),
      note("n", 220, 210, "Member", { width: 230, height: 150 }),
    ], edges: [] });
    board.camera = { x: 0, y: 0, z: 1 };
    board.transform();
    board.select(["n"]);
    const down = (p, detail) => {
      pointer("pointerdown", p).dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0, detail }));
    };
    const up = (p, detail) => {
      const target = pointer("pointerup", p);
      target.dispatchEvent(new MouseEvent("click", { bubbles: true, button: 0, detail }));
      if (detail === 2) target.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, button: 0, detail }));
    };
    const click = (p, detail) => {
      down(p, detail);
      up(p, detail);
    };
    const drag = (detail, back = false) => {
      const start = point(frame("n"));
      const end = { x: start.x + 12, y: start.y };
      down(start, detail);
      pointer("pointermove", end);
      if (back) pointer("pointermove", start);
      up(back ? start : end, detail);
    };
    click(point(frame("n")), 1);
    drag(2);
    check(!board.hasEditor(), "a drag counted as the second click and opened editing");
    check(findNode("n").x > 220 && selectedIds().join() === "n", "dragging no longer moves the selected group member");
    drag(1);
    click(point(frame("n")), 2);
    check(!board.hasEditor(), "a click after dragging completed a false double-click");
    board.select(["g"]);
    const undoDepth = session.doc.undoStack.length;
    drag(1, true);
    equal(selectedIds(), ["g"], "a drag returning to its starting point drilled into the group");
    equal(session.doc.undoStack.length, undoDepth, "a drag returning to its starting point changed the document");
    const p = point(frame("n"));
    click(p, 1);
    click(p, 2);
    check(board.hasEditor() && selectedIds().join() === "n", "a fresh double-click no longer edits the member");
  });

  await scenario("a double click picks the topmost card under the pointer however deep, and a text card goes on to edit", () => {
    const { board } = mount({ nodes: [
      group("g1", 0, 0, 700, 560, "一"), group("g2", 30, 60, 640, 470, "二"), group("g3", 60, 120, 580, 380, "三"),
      note("n", 100, 180, "卡片"), note("low", 400, 180, "下层"), note("top", 440, 220, "上层"),
    ], edges: [] });
    const doubleClick = (p, options = {}) => {
      selectAt(p, options);
      selectAt(p, options);
      const target = document.elementFromPoint(p.x, p.y);
      target.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, clientX: p.x, clientY: p.y, detail: 2, ...options }));
      return target;
    };
    const editing = (id) => frame(id).querySelector("textarea, [data-editing='true'], .folio-live-editor");
    doubleClick(point(frame("n")));
    equal(selectedIds(), ["n"], "a double click three groups deep did not pick the card");
    check(editing("n"), "the double-clicked text card did not start editing");
    key("Escape");
    board.select([]);
    // Two cards on top of each other: the one drawn on top.
    const r = frame("top").getBoundingClientRect(), under = frame("low").getBoundingClientRect();
    doubleClick({ x: (r.left + under.right) / 2, y: (r.top + under.bottom) / 2 });
    equal(selectedIds(), ["top"], "a double click where two cards overlap did not pick the top one");
    key("Escape");
    board.select([]);
    // On the body of the innermost group, away from its cards: that group.
    const g3 = frame("g3").getBoundingClientRect();
    doubleClick({ x: g3.left + 20, y: g3.bottom - 20 });
    equal(selectedIds(), ["g3"], "a double click on a nested group's body did not pick that group");
    // A modifier keeps the usual multiple selection rules.
    board.select(["g1"]);
    const p = point(frame("n"));
    document.elementFromPoint(p.x, p.y).dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, clientX: p.x, clientY: p.y, detail: 2, shiftKey: true }));
    check(selectedIds().includes("g1"), "Shift+double click replaced the selection: " + selectedIds());
    key("Escape");
  });

  await scenario("group titles leave room in the group round them and grow only into free space when zoomed out", () => {
    const { board } = mount({ nodes: [
      group("inner", 100, 120, 260, 160, "Inner"), note("n", 130, 160, "卡片"),
      note("above", 700, 0, "上方"), group("near", 650, 130, 300, 160, "Near"),
      note("side", 1360, 0, "右上"), group("free", 1100, 110, 400, 160, "F"),
    ], edges: [] });
    // Grouping a titled group leaves its title clear of the new group's edge.
    board.select(["inner"]);
    board.group();
    const [outerId] = selectedIds();
    const outer = findNode(outerId);
    equal([outer.x, outer.y], [100 - 24, 120 - 29 - 24], "the new group did not take in the inner title");
    // Fitting a group does the same.
    board.select([outerId]);
    board.fitSelectedToContent();
    equal(findNode(outerId).y, 120 - 29 - 24, "fit to content cut into the inner title");
    const rect = (id, sel = "") => (sel ? frame(id).querySelector(sel) : frame(id)).getBoundingClientRect();
    check(rect("inner", ".folio-group-label").top >= rect(outerId).top + 1, "the inner title touches the outer edge at 100%");
    board.select([]);
    board.camera = { x: 20, y: 300, z: 0.25 };
    board.transform();
    board.applyZoomStyles();
    const font = (id) => parseFloat(getComputedStyle(frame(id).querySelector(".folio-group-title")).fontSize);
    check(rect("inner", ".folio-group-title").top >= rect(outerId).top - 0.5, "zoomed out, the inner title crossed the outer edge");
    check(font(outerId) > 50, "a title with room did not grow: " + font(outerId));
    check(rect("near", ".folio-group-title").top >= rect("above").bottom - 0.5, "zoomed out, a title grew into the card above it");
    check(font("near") >= 18.3, "a title with little room shrank below its size: " + font("near"));
    check(font("free") > 50, "a card above and to the right of a short title stopped it growing: " + font("free"));
    board.camera = { x: 0, y: 0, z: 1 };
    board.transform();
    board.applyZoomStyles();
  });

  await scenario("the toolbar over a group, or a card near its top, keeps off the group's title", () => {
    const { board } = mount({ nodes: [group("g", 0, 200, 400, 300, "Group title"), note("n", 30, 230, "卡片")], edges: [] });
    const overlaps = (a, b) => a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom;
    for (const z of [1, 0.4]) {
      board.camera = { x: 40, y: 40, z };
      board.transform();
      board.applyZoomStyles();
      for (const id of ["g", "n"]) {
        board.select([id]);
        const bar = board.contextToolbar.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(frame("g").querySelector(".folio-group-label"));
        check(!board.contextToolbar.hidden && !overlaps(bar, range.getBoundingClientRect()),
          "the toolbar for " + id + " covers the group title at zoom " + z);
      }
    }
    board.camera = { x: 0, y: 0, z: 1 };
    board.transform();
    board.applyZoomStyles();
  });

  await scenario("a picture's magnifier opens the viewer without picking it, also inside a group", async () => {
    const sheet = document.createElement("canvas");
    sheet.width = 200;
    sheet.height = 100;
    sheet.getContext("2d").fillRect(0, 0, 200, 100);
    window.testImages = { "Attachments/photo.png": sheet.toDataURL() };
    try {
      const { board, host } = mount({ nodes: [
        group("g", 0, 0, 300, 220, "Group"),
        { id: "p", type: "file", file: "Attachments/photo.png", x: 40, y: 40, width: 200, height: 100 },
        { id: "q", type: "file", file: "Attachments/photo.png", x: 400, y: 40, width: 200, height: 100 },
      ], edges: [] });
      for (const id of ["p", "q"]) {
        board.select([]);
        const zoom = frame(id).querySelector(".folio-media-zoom");
        const at = point(zoom);
        const init = { bubbles: true, cancelable: true, pointerId: 1, button: 0, clientX: at.x, clientY: at.y };
        zoom.dispatchEvent(new PointerEvent("pointerdown", { ...init, buttons: 1 }));
        zoom.dispatchEvent(new PointerEvent("pointerup", { ...init, buttons: 0 }));
        zoom.dispatchEvent(new MouseEvent("click", { ...init, detail: 1 }));
        check(host.querySelector(".fc-viewer"), "the magnifier of " + id + " did not open the viewer");
        equal(selectedIds(), [], "the magnifier of " + id + " picked something");
        board.closeViewer();
      }
    } finally {
      delete window.testImages;
    }
  });

  await scenario("text settles on its rendered height after editing, and its group follows (F-06, F-19)", async () => {
    const tick = (ms = 4) => new Promise((resolve) => setTimeout(resolve, ms));
    const { board } = mount({ nodes: [
      group("g", -24, -24, 248, 238, "Group"), note("t", 0, 0, "一\n\n二\n\n三\n\n四", { width: 200, height: 190 }),
      note("u", 400, 0, "留白", { width: 200, height: 400 }),
    ], edges: [] }, { markdown: blockMarkdown });
    await tick();
    const edit = async (id, text) => {
      board.select([id]);
      board.items.get(id).ctrl.edit();
      const editor = frame(id).querySelector("textarea");
      check(editor, "no editor for " + id);
      editor.value = text;
      key("Enter", { metaKey: true }, editor);
      await tick();
    };
    board.fitToContent("t", "s");
    const four = findNode("t").height;
    equal(findNode("g").height, four + 48, "the group did not follow the fitted card");
    await edit("t", "一");
    const one = findNode("t").height;
    check(one < four, "the card kept the height of the deleted lines (" + one + " ≥ " + four + ")");
    equal([findNode("g").y, findNode("g").height], [-24, one + 48], "the group did not follow the shorter card");
    await edit("t", "一\n\n二\n\n三");
    check(findNode("t").height > one, "the card did not grow with its text");
    equal(findNode("g").height, findNode("t").height + 48, "the group did not follow the taller card");
    board.history(false);
    equal(findNode("t").text, "一", "undo did not restore the text");
    await edit("u", "留白\n\n第二段");
    equal(findNode("u").height, 400, "a card with blank kept under its text was shrunk");
  });

  await scenario("fitting a container fits its text cards and the container follows (F-07)", async () => {
    const { board } = mount({ nodes: [
      { ...group("column", 0, 0, 260, 160, "Container"), folio: { kind: "column" } },
      note("c", 12, 56, "一\n\n二\n\n三\n\n四", { width: 236, height: 40 }),
    ], edges: [] }, { markdown: blockMarkdown });
    await new Promise((resolve) => setTimeout(resolve, 4));
    const before = { card: findNode("c").height, column: findNode("column").height };
    const depth = active.session.doc.undoStack.length;
    check(board.fitSelectedToContent(["column"]), "fitting the container did nothing");
    check(findNode("c").height > before.card, "the card in the container was not fitted");
    check(findNode("column").height > before.column, "the container did not follow its card");
    equal(active.session.doc.undoStack.length, depth + 1, "fitting the container took more than one undo step");
  });

  await scenario("scaling a selection keeps a mind map its own size, its topics inside it (F-03)", () => {
    const { board, host } = mount({ nodes: [
      note("a", -400, 0, "A"),
      { id: "map", type: "text", x: 0, y: 0, width: 460, height: 230, text: "Root",
        folio: { kind: "mindmap", ox: 70, oy: 105, mm: { layout: "right", theme: "classic", size: "normal",
          root: { id: "root", text: "Root", children: [{ id: "child", text: "Child", children: [] }] } } } },
    ], edges: [] });
    const natural = board.items.get("map").ctrl.fitFields("se");
    board.select(["a", "map"]);
    board.zoomBy(.6);
    board.center(30, 115);
    const multi = host.querySelector(".fc-multi-resize");
    const from = point(multi.querySelector('[data-side="se"]'));
    const to = { x: from.x - multi.offsetWidth * .4, y: from.y - multi.offsetHeight * .4 };
    const hit = document.elementFromPoint(from.x, from.y);
    check(hit?.closest(".fc-multi-resize"), "the corner handle is not under the pointer: " + hit?.tagName + "/" + hit?.getAttribute("class") + "/" + hit?.parentElement?.getAttribute("class") + " " + JSON.stringify(from) + " " + JSON.stringify(active.stage.getBoundingClientRect()));
    pointer("pointerdown", from);
    pointer("pointermove", to);
    pointer("pointerup", to);
    check(findNode("a").width < 120, "the note was not scaled down");
    equal([findNode("map").width, findNode("map").height, findNode("map").folio.ox, findNode("map").folio.oy],
      [natural.width, natural.height, natural.folio.ox, natural.folio.oy], "the mind map did not keep its own size");
    const box = frame("map").getBoundingClientRect();
    for (const topic of frame("map").querySelectorAll(".folio-map-topic")) {
      const r = topic.getBoundingClientRect();
      check(r.left >= box.left - 1 && r.top >= box.top - 1 && r.right <= box.right + 1 && r.bottom <= box.bottom + 1,
        "a topic spilled out of its map");
    }
  });

  await scenario("fitting an undersized mind map redraws its topics inside it (F-02)", () => {
    const { board } = mount({ nodes: [
      { id: "map", type: "text", x: 0, y: 0, width: 200, height: 100, text: "Root",
        folio: { kind: "mindmap", ox: 40, oy: 50, mm: { layout: "right", theme: "classic", size: "normal",
          root: { id: "root", text: "Root", children: [{ id: "child", text: "Child", children: [] }] } } } },
    ], edges: [] });
    check(board.fitSelectedToContent(["map"]), "fitting the map did nothing");
    const box = frame("map").getBoundingClientRect();
    for (const topic of frame("map").querySelectorAll(".folio-map-topic")) {
      const r = topic.getBoundingClientRect();
      check(r.left >= box.left - 1 && r.top >= box.top - 1 && r.right <= box.right + 1 && r.bottom <= box.bottom + 1,
        "a topic stayed where the old anchor put it");
    }
    // Picked, the map shows an accent line round its box; with a topic chosen, only the topic's.
    const card = frame("map").querySelector(".fc-card");
    board.select([]);
    check(getComputedStyle(card).outlineStyle === "none", "an unpicked map has an outline");
    board.select(["map"]);
    check(getComputedStyle(card).outlineStyle === "solid", "a picked map shows no line round it");
    const topic = frame("map").querySelector(".folio-map-topic");
    topic.querySelector(".folio-map-topic-text").dispatchEvent(new MouseEvent("click", { bubbles: true }));
    equal(topic.dataset.active, "true", "topic click did not select the topic");
    check(getComputedStyle(card).outlineStyle === "none", "the map's line stayed while a topic was chosen");
    board.select([]);
    board.select(["map"]);
    equal(getComputedStyle(card).outlineStyle, "solid", "reselecting the map kept a stale topic highlight");
  });

  await scenario("a card changed by another card (a calendar moving its to-do) redraws", () => {
    const { board } = mount({ nodes: [note("todo", 0, 0, "- [ ] 走查 📅 2026-12-15")], edges: [] });
    check(frame("todo").textContent.includes("2026-12-15"), "the to-do did not render");
    board.patch("todo", { text: "- [ ] 走查 📅 2026-12-17" }, { redraw: true });
    check(frame("todo").textContent.includes("2026-12-17"), "the card kept its old rendering after another card changed it");
  });

  await scenario("a to-do card connected to a calendar shows on that calendar only", () => {
    const calendar = (id, x) => ({ id, type: "text", x, y: 0, width: 420, height: 380, text: "### 📅 " + id,
      folio: { kind: "calendar", anchor: "2026-12-01" } });
    const { board } = mount({ nodes: [calendar("one", 0), calendar("two", 460), note("todo", 0, 420, "- [ ] 验收 📅 2026-12-15")], edges: [] });
    const shows = (id) => Boolean(frame(id).querySelector('.folio-cal-cell[data-date="2026-12-15"] .folio-cal-chip.is-task'));
    equal([shows("one"), shows("two")], [true, true], "an unconnected to-do did not show on both calendars");
    board.commit((d) => { d.edges.push({ id: "bind", fromNode: "todo", toNode: "two" }); });
    equal([shows("one"), shows("two")], [false, true], "a to-do connected to one calendar still showed on the other");
    board.history(false);
    equal([shows("one"), shows("two")], [true, true], "undoing the line did not give the to-do back to both calendars");
  });

  await scenario("card borders run along the card's edge, not inside its fill (F-10)", () => {
    mount({ nodes: [note("a", 0, 0, "A", { folio: { kind: "note", border: "solid" } })], edges: [] });
    const rect = frame("a").querySelector(".folio-card-frame rect");
    check(rect, "the card drew no border");
    equal(["x", "y", "width", "height"].map(name => rect.getAttribute(name)), ["0", "0", "100%", "100%"], "the border is inset");
  });

  await scenario("minimap keyboard navigation moves a fitted viewport and clamps it to content", () => {
    const width = 2320;
    const { board, host, session } = mount({
      nodes: [note("left", 0, 0, "Left"), note("right", 2200, 310, "Right")], edges: []
    });
    const minimap = host.querySelector(".fc-minimap");
    const tools = host.querySelector(".fc-tools");
    const corner = host.querySelector(".fc-view-tools");
    const toggle = corner.querySelector(`[aria-label="${ui("缩略图", "Minimap")}"]`);
    equal(tools.getAttribute("aria-orientation"), "vertical", "board tools are not a vertical toolbar");
    check(tools.getBoundingClientRect().left > corner.getBoundingClientRect().right, "view and creation tools are in the wrong corners");
    check(!tools.querySelector(`[aria-label="${ui("适应", "Fit")}"]`) && corner.querySelector(`[aria-label="${ui("适应", "Fit")}"]`),
      "fit command did not move with the view controls");
    check(!minimap.getBoundingClientRect().width, "minimap is visible by default");
    toolbar(ui("缩略图", "Minimap"));
    equal(toggle.getAttribute("aria-expanded"), "true", "minimap toggle did not expand");
    minimap.focus();
    check(document.activeElement === minimap, "minimap is not keyboard-focusable");
    const mapMarks = () => Array.from(minimap.querySelectorAll(".fc-minimap-node"),
      mark => ["x", "y", "width", "height"].map(attr => mark.getAttribute(attr)));
    const originalMarks = mapMarks();
    const start = board.viewport();
    check(start.width > width, "fixture did not begin with a view larger than the content");
    check(key("ArrowRight"), "minimap keyboard handler did not consume ArrowRight");
    const moved = board.viewport();
    check(moved.x > start.x, "fitted minimap viewport was locked at the center");
    for (let i = 0; i < 12; i++) key("ArrowRight");
    const extreme = board.viewport();
    check(extreme.x <= 0.001 && extreme.x + extreme.width >= width - 0.001,
      "minimap keyboard move exceeded allowable content slack");
    equal(mapMarks(), originalMarks, "minimap rescaled node marks while panning");
    equal(session.doc.undoStack.length, 0, "minimap camera navigation changed board history");
    toolbar(ui("缩略图", "Minimap"));
    equal(toggle.getAttribute("aria-expanded"), "false", "minimap toggle did not collapse");
    check(!minimap.getBoundingClientRect().width, "minimap stayed visible after toggling");
    toolbar(ui("容器", "Container"));
    const container = session.doc.data.nodes.at(-1);
    equal([container.label, container.folio.kind], [ui("容器", "Container"), "column"], "container name or stored card type is wrong");
  });

  await scenario("colour scheme: official light and dark shades, and colours from the theme", () => {
    const { board, host } = mount({
      nodes: [
        note("n1", 0, 0, "1", { color: "1" }), note("n2", 130, 0, "2", { color: "2" }),
        note("n3", 260, 0, "3", { color: "3" }), note("n4", 390, 0, "4", { color: "4" }),
        note("c1", 0, 120, "c", { color: "1", folio: { kind: "note", palette: "classic" } }),
        note("graphite", 130, 120, "g", { color: "#595959" }),
        note("sticky", 260, 120, "s", { folio: { kind: "sticky" } }),
        note("status", 390, 120, "p", { color: "#CDE4FF", folio: { kind: "note", palette: "folio-v1" } }),
        { id: "grp", type: "group", x: 520, y: 0, width: 160, height: 120, label: "G" },
        { id: "kb", type: "text", x: 0, y: 260, width: 700, height: 160, text: "## A\n- [ ] x\n\n## B\n- [ ] y\n\n## C\n\n## D", folio: { kind: "kanban" } },
      ],
      edges: [
        { id: "e-classic", fromNode: "n1", toNode: "n2", color: "1" },
        { id: "e-soft", fromNode: "n2", toNode: "n3", color: "1", folio: { palette: "light" } },
        { id: "e-plain", fromNode: "n3", toNode: "n4" },
      ],
    });
    const card = (id) => frame(id).querySelector(".folio-card");
    const fill = (id) => getComputedStyle(card(id)).backgroundColor;
    const stroke = (id) => getComputedStyle(host.querySelector(`[data-edge-id="${id}"] path:not(.fc-hit)`)).stroke;
    const groupLine = () => getComputedStyle(card("grp").querySelector(".folio-card-frame rect")).stroke;
    const lane = (i) => getComputedStyle(card("kb").querySelectorAll(".folio-kb-col")[i]).getPropertyValue("--kb-tone").trim().toUpperCase();
    const mode = (dark) => {
      document.body.classList.toggle("theme-dark", dark);
      board.applyPreferences();
      board.refresh();
    };
    try {
      mode(false);
      equal(fill("n1"), "rgb(255, 255, 255)", "soft white changed in the light mode");
      equal(fill("n3"), "rgb(233, 240, 247)", "soft mist blue changed in the light mode");
      equal(fill("sticky"), "rgb(255, 230, 141)", "sticky paper changed in the light mode");
      equal(groupLine(), "rgb(89, 89, 89)", "group frame changed in the light mode");
      equal(stroke("e-classic"), "rgb(233, 88, 84)", "classic line 1 is not the classic card red");
      equal(stroke("e-soft"), "rgb(144, 148, 156)", "soft line 1 is not deep enough to read on white");
      equal(stroke("e-plain"), "rgb(89, 89, 89)", "default line changed in the light mode");
      equal(lane(3), "#D97706", "the fourth Kanban lane keeps the pale amber in the light mode");

      mode(true);
      equal(fill("n1"), "rgb(38, 40, 44)", "soft white stays a white card in the dark mode");
      equal(fill("n3"), "rgb(41, 54, 70)", "soft mist blue has no dark shade of its own");
      check(fill("n2") !== fill("n4"), "soft gray and sage look the same in the dark mode");
      equal(fill("graphite"), "rgb(46, 46, 46)", "graphite turned gray in the dark mode");
      equal(fill("sticky"), "rgb(79, 68, 34)", "sticky paper glares in the dark mode");
      equal(getComputedStyle(card("sticky")).color, "rgb(245, 230, 174)", "sticky ink is dark on dark paper");
      equal(fill("status"), "rgb(31, 53, 80)", "status colour has no dark shade");
      equal(groupLine(), "rgb(122, 122, 122)", "group frame too faint in the dark mode");
      equal(stroke("e-plain"), "rgb(138, 138, 138)", "default line too faint in the dark mode");
      equal(stroke("e-soft"), "rgb(214, 217, 223)", "soft line 1 lost its dark shade");
      equal(lane(1), "#60A5FA", "Kanban lanes have no dark shade");
      check(fill("c1") !== "rgb(255, 255, 255)" && !fill("c1").startsWith("rgb(233"), "classic card stopped mixing with the dark ground");

      host.style.setProperty("--color-red", "rgb(10, 20, 30)");
      host.style.setProperty("--color-blue", "rgb(1, 2, 3)");
      board.prefs.colorScheme = "theme";
      board.applyPreferences();
      equal(host.dataset.folioColors, "theme", "follow theme is not marked on the board");
      equal(stroke("e-classic"), "rgb(10, 20, 30)", "classic line does not follow the theme's red");
      equal(lane(1), "RGB(1, 2, 3)", "Kanban lane does not follow the theme's blue");
      equal(fill("n3"), "rgb(41, 54, 70)", "soft colours should keep the official shades when following the theme");
      board.prefs.colorScheme = "folio";
      board.applyPreferences();
      check(!("folioColors" in host.dataset), "official colours left the theme mark on the board");
      equal(stroke("e-classic"), "rgb(233, 88, 84)", "classic line kept the theme colour after switching back");
    } finally {
      host.style.removeProperty("--color-red");
      host.style.removeProperty("--color-blue");
      board.prefs.colorScheme = "folio";
      board.applyPreferences();
      mode(false);
    }
  });

  await scenario("no button in a toolbar, menu or panel keeps Obsidian's own look, and the menus can go neutral", async () => {
    const { board, host, stage } = mount({ nodes: [], edges: [] });
    // Obsidian's default button, at its own specificity; :hover stands as a class so it can be put on.
    const css = [...document.querySelectorAll("style")].map(el => el.textContent).join("\n").replaceAll(":hover", ".test-hover");
    const style = document.createElement("style");
    style.textContent = "button:not(.clickable-icon) { background-color: rgb(1, 2, 3); } button:not(.clickable-icon).test-hover { background-color: rgb(1, 2, 4); }\n" + css;
    document.head.prepend(style);
    let seen = 0;
    const scan = (name) => {
      for (const button of document.querySelectorAll("#fixture button, .fc-table-menu button, .fc-cellbar button")) {
        if (!button.offsetWidth) continue;
        seen++;
        button.style.transition = "none";
        for (const hover of [false, true]) {
          button.classList.toggle("test-hover", hover);
          const fill = getComputedStyle(button).backgroundColor;
          check(fill !== "rgb(1, 2, 3)" && fill !== "rgb(1, 2, 4)", name + ": " + (button.getAttribute("aria-label") || button.textContent) + " keeps the host's look" + (hover ? " under the pointer" : ""));
        }
        button.classList.remove("test-hover");
        button.style.transition = "";
      }
    };
    try {
      for (const kind of ["note", "checklist", "table", "mindmap", "kanban", "calendar", "column", "group", "swatch"]) {
        const id = board.add(kind, { x: board.nodes.length * 1100, y: 0 });
        board.select([id]);
        for (const button of [...board.contextToolbar.querySelectorAll("button[aria-haspopup]")]) {
          if (!button.isConnected || button.disabled) continue;
          button.click();
          scan(kind + " / " + button.getAttribute("aria-label"));
          board.closeToolMenus();
        }
      }
      stage.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      scan("canvas menu");
      board.closeToolMenus();
      check(seen > 200, "too few buttons were checked: " + seen);
      style.remove(); // The theme scope caches by the number of stylesheets: leave it as the next scenario finds it.

      const accent = () => getComputedStyle(host).getPropertyValue("--fc-ui-accent").trim();
      equal(accent(), "#6550b9", "menus are not violet by default");
      board.setPreference("menuColors", "neutral");
      equal(accent(), "#1c2024", "neutral menus keep a hue");
      board.prefs.colorScheme = "theme";
      board.applyPreferences();
      equal(accent(), "#1c2024", "following the theme's colours overrode the neutral menus");
      board.setPreference("canvasTheme", "dark");
      equal(accent(), "#edeef0", "neutral menus have no dark shades");
    } finally {
      style.remove();
      board.prefs.colorScheme = "folio";
      board.setPreference("canvasTheme", "system");
      board.setPreference("menuColors", "violet");
    }
  });

  await scenario("the canvas takes a light or dark theme of its own, and its floating panels stand off the dark canvas", async () => {
    const { board, host } = mount({
      nodes: [note("n3", 0, 0, "3", { color: "3" }), note("plain", 160, 0, "p")],
      edges: [],
    });
    // Obsidian's shape: base colours on the theme classes, the rest derived on body.
    const obsidian = document.head.appendChild(document.createElement("style"));
    obsidian.textContent = `.theme-light { --color-base-00: #ffffff; --color-base-20: #f6f6f6; }
      .theme-dark { --color-base-00: #1c1c1c; --color-base-20: #262626; }
      body { --background-primary: var(--color-base-00); --background-secondary: var(--color-base-20); }`;
    const body = document.body.classList;
    const card = (id) => frame(id).querySelector(".folio-card");
    const fill = (id) => getComputedStyle(card(id)).backgroundColor;
    const viewTools = () => getComputedStyle(host.querySelector(".fc-view-tools")).backgroundColor;
    const theme = (value) => {
      board.setPreference("canvasTheme", value);
      board.refresh();
    };
    try {
      body.add("theme-light");
      theme("system");
      equal(host.dataset.folioMode, "light", "the canvas does not show Obsidian's light mode");
      check(!host.classList.contains("theme-dark") && !host.style.getPropertyValue("--background-primary"),
        "following the system still scopes a theme on the canvas");

      theme("dark");
      equal([host.dataset.folioMode, host.classList.contains("theme-dark")], ["dark", true], "the canvas did not take the dark theme");
      equal(getComputedStyle(host).getPropertyValue("--background-primary").trim(), "#1c1c1c", "Obsidian's colours did not turn dark on the canvas");
      equal(getComputedStyle(document.body).getPropertyValue("--background-primary").trim(), "#ffffff", "the dark canvas darkened the rest of Obsidian");
      equal(fill("n3"), "rgb(41, 54, 70)", "a soft colour kept its light shade on a dark canvas");
      equal(viewTools(), "rgb(38, 38, 38)", "the view tools melt into the dark canvas");
      toolbar(ui("背景", "Background"));
      const strip = host.querySelector('.fc-tool-popover [data-appearance-field="canvasTheme"]');
      check(strip, "the background panel has no canvas theme");
      equal(getComputedStyle(host.querySelector(".fc-tool-popover")).backgroundColor, "rgb(38, 38, 38)", "the background panel melts into the dark canvas");
      strip.querySelector('[data-value="light"]').click();
      equal(board.prefs.canvasTheme, "light", "the panel did not set the canvas theme");
      key("Escape");
      // The cell menu is mounted outside the canvas and still takes its theme.
      theme("dark");
      const table = board.add("table", { x: 900, y: 900 });
      board.select([table]);
      board.fitSelection();
      const cell = frame(table).querySelector('[data-row="1"][data-col="1"]');
      selectAt(point(cell));
      rightClick(cell);
      const menu = document.querySelector(".fc-table-menu");
      equal([menu.dataset.folioMode, getComputedStyle(menu).backgroundColor], ["dark", "rgb(38, 38, 38)"], "the cell menu left the canvas theme");
      key("Escape", {}, menu.querySelector("button"));
      board.history(false);
      theme("light");

      body.remove("theme-light");
      body.add("theme-dark");
      await new Promise((resolve) => setTimeout(resolve));
      equal([host.dataset.folioMode, host.classList.contains("theme-light")], ["light", true], "a light canvas followed Obsidian into the dark");
      equal(getComputedStyle(host).getPropertyValue("--background-primary").trim(), "#ffffff", "Obsidian's colours did not turn light on the canvas");
      equal(fill("n3"), "rgb(233, 240, 247)", "a soft colour took its dark shade on a light canvas");

      theme("system");
      await new Promise((resolve) => setTimeout(resolve));
      equal(host.dataset.folioMode, "dark", "the canvas does not follow Obsidian's dark mode");
      check(!host.classList.contains("theme-light") && !host.style.getPropertyValue("--background-primary"),
        "returning to the system left the canvas's own theme behind");
      body.remove("theme-dark");
      await new Promise((resolve) => setTimeout(resolve));
      equal(host.dataset.folioMode, "light", "the canvas did not follow Obsidian back to light");
    } finally {
      board.setPreference("canvasTheme", "system");
      body.remove("theme-dark", "theme-light");
      obsidian.remove();
      board.applyPreferences();
    }
  });

  await scenario("narrow canvas selection toolbar is screen-sized, clamped and follows all zooms", () => {
    const { board, host, stage } = mount({
      nodes: [note("a", 0, 0, "A"), note("b", 330, 60, "B")],
      edges: [],
    });
    host.style.width = "600px";
    board.fit();
    board.select(["a"]);
    let bar = hostBar("single");
    check(!bar.hidden, "narrow panel has no toolbar");
    equal(getComputedStyle(bar.parentElement).transform, "none", "toolbar inherits camera scale");
    const height = bar.querySelector("button").getBoundingClientRect().height;
    toolbar(ui("放大", "Zoom in"));
    bar = hostBar("single");
    equal(bar.querySelector("button").getBoundingClientRect().height, height, "toolbar zoomed with world");
    const sr = stage.getBoundingClientRect();
    const br = bar.getBoundingClientRect();
    check(br.left >= sr.left && br.right <= sr.right && br.top >= sr.top && br.bottom <= sr.bottom,
      "toolbar escaped the visible stage at 600px");
    board.center(6000, 6000);
    check(bar.hidden, "panning away left a floating toolbar");
    host.style.width = "";
  });

  await scenario("toolbars apply edge style, dimensions, copy, alignment and distribution", () => {
    const { board, host, session } = mount({
      nodes: [note("a", 0, 60, "A"), note("b", 190, 130, "B"), note("c", 450, 210, "C")],
      edges: [{ id: "e", fromNode: "a", toNode: "c" }],
    });
    const trigger = (selection, label) => hostBar(selection).querySelector('button[aria-label="' + label + '"]').click();
    const popup = () => host.querySelector(".fc-tool-popover");
    const choose = (label) => [...popup().querySelectorAll("button")]
      .find(el => el.getAttribute("aria-label") === label || el.textContent === label).click();
    board.select([], "e");
    trigger("edge", ui("连线路径", "Connection path"));
    choose(ui("折线", "Elbow"));
    equal(session.doc.data.edges[0].folio.route, "elbow", "edge route not committed");
    trigger("edge", ui("线条样式", "Line style"));
    choose(ui("虚线", "Dashed"));
    check(session.doc.data.edges[0].folio.dash, "edge style not committed");
    trigger("edge", ui("编辑标签", "Edit label"));
    popup().querySelector("input").value = "进度";
    popup().querySelector("form").requestSubmit();
    equal(session.doc.data.edges[0].label, "进度", "edge label not committed");

    board.select(["a"]);
    trigger("single", ui("图层与尺寸", "Layers and dimensions"));
    popup().querySelector("input").value = 152;
    popup().querySelector("form").requestSubmit();
    equal(findNode("a").width, 152, "single dimension was not updated");
    check(!popup(), "submitting dimension left a popup");

    board.select(["a", "b", "c"]);
    trigger("multiple", ui("对齐", "Align"));
    choose(ui("顶端对齐", "Align top"));
    equal([findNode("a").y, findNode("b").y, findNode("c").y], [60, 60, 60], "top alignment failed");
    trigger("multiple", ui("统一尺寸", "Match dimensions"));
    popup().querySelector("input").value = 110;
    popup().querySelector("form").requestSubmit();
    equal([findNode("a").width, findNode("b").width, findNode("c").width], [110, 110, 110], "resize selected cards failed");
    trigger("multiple", ui("分布", "Distribute"));
    choose(ui("水平分布", "Distribute horizontally"));
    equal(findNode("b").x, 225, "horizontal distribution failed");
    trigger("multiple", ui("建副本", "Duplicate"));
    equal(board.nodes.length, 6, "duplicate did not use selected cards");
    equal(session.doc.data.edges.length, 2, "duplicate lost selected internal edge");
    moreTool(ui("色卡", "Color swatch"));
    equal(board.nodes.at(-1).folio.kind, "swatch", "swatch creation did not use compatible type");
  });

  await scenario("language changes preserve drafts, text selection, board selection and camera", async () => {
    const { CanvasView } = window.folioModules.view;
    const { board, session, host } = mount({ nodes: [note("draft", 0, 0, "Original")] });
    const view = Object.assign(Object.create(CanvasView.prototype), board.view, { contentEl: host, board, session });
    board.select(["draft"]);
    board.items.get("draft").ctrl.edit();
    const input = host.querySelector("textarea");
    input.value = "Pending draft";
    input.setSelectionRange(2, 7);
    const camera = { ...board.camera };
    const source = session.doc.source;
    try {
      window.folioModules.i18n.setLanguage(ui("en", "zh"));
      view.redrawLanguage();
      check(input.isConnected, "language change disposed the active editor");
      equal([input.value, input.selectionStart, input.selectionEnd], ["Pending draft", 2, 7], "lost draft or selection");
      equal(session.doc.source, source, "language change edited the file");
      key("Escape", {}, input);
      await new Promise(resolve => setTimeout(resolve, 200));
      check(view.board !== board, "did not redraw after editor closed");
      equal([...view.board.selected], ["draft"], "lost selection");
      equal(view.board.camera, camera, "lost camera");
      equal(view.board.toolbar.getAttribute("aria-label"), ui("Canvas tools", "画布工具"), "stale toolbar");
      equal(session.doc.source, source.replace("Original", "Pending draft"), "the redraw lost the draft or changed more than it");
    } finally {
      active.board = view.board;
      window.folioModules.i18n.setLanguage(language);
    }
  });

  await scenario("language changes keep a table cell range and picked mind map topic", () => {
    const { board, session, host } = mount({ nodes: [] });
    const view = Object.assign(Object.create(window.folioModules.view.CanvasView.prototype), board.view, { contentEl: host, board, session });
    try {
      const table = board.add("table");
      const cells = { anchor: { row: 1, col: 1 }, focus: { row: 0, col: 0 } };
      board.items.get(table).ctrl.restoreSelection({ cells, topics: [] });
      window.folioModules.i18n.setLanguage(ui("en", "zh"));
      view.redrawLanguage();
      equal(view.board.items.get(table).ctrl.selectionState().cells, cells, "lost cell selection");
      const map = view.board.add("mindmap");
      const topics = [findNode(map).folio.mm.root.id];
      view.board.items.get(map).ctrl.focusMarqueeTopic(topics);
      window.folioModules.i18n.setLanguage(language);
      view.redrawLanguage();
      equal(view.board.items.get(map).ctrl.selectionState().topics, topics, "lost topic selection");
    } finally {
      active.board = view.board;
      window.folioModules.i18n.setLanguage(language);
    }
  });

  await scenario("active mind-map topic displays accent outline and stays distinct from picked topics", () => {
    const { board, host } = mount({
      nodes: [{
        id: "map", type: "text", x: 0, y: 0, width: 460, height: 240, text: "Root",
        folio: { kind: "mindmap", ox: 70, oy: 110, mm: {
          layout: "right", theme: "classic", size: "normal",
          root: { id: "root", text: "Root", children: [
            { id: "a", text: "Alpha", style: { shape: "underline" }, children: [] },
            { id: "b", text: "Beta", children: [] },
          ] },
        } },
      }], edges: [],
    });
    const clickTopic = (id, opts = {}) => {
      const el = host.querySelector('[data-topic-id="' + id + '"] .folio-map-topic-text');
      const p = point(el);
      if (opts.realPress || opts.shiftKey) el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, clientX: p.x, clientY: p.y, ...opts }));
      el.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: p.x, clientY: p.y, ...opts }));
    };
    const topicEl = (id) => host.querySelector('[data-topic-id="' + id + '"]');
    // First click on a topic of an unselected mind map selects only the map card, not the topic.
    board.select([]);
    clickTopic("a", { realPress: true });
    equal(selectedIds(), ["map"], "first click on unselected map topic did not select the map card");
    equal(topicEl("a").dataset.active, "false", "first click on unselected map should not activate topic directly");
    check(!frame("map").querySelector(".fc-card").classList.contains("has-active-topic"), "first click should show outer map outline");
    // Second click on the topic activates it and shows the solid accent outline.
    clickTopic("a", { realPress: true });
    equal(topicEl("a").dataset.active, "true", "second click on topic did not activate it");
    const activeStyle = getComputedStyle(topicEl("a"));
    equal(activeStyle.outlineStyle, "solid", "active mind-map topic lacks solid outline");
    check(parseFloat(activeStyle.outlineWidth) > 0, "active mind-map topic outline has zero width");
    check(parseFloat(activeStyle.outlineOffset) > 0, "active mind-map topic outline has no offset");
    clickTopic("b", { shiftKey: true });
    equal(topicEl("b").dataset.picked, "true", "shift-clicked topic was not marked picked");
    const pickedStyle = getComputedStyle(topicEl("b"));
    equal(pickedStyle.outlineStyle, "solid", "picked topic lacks solid outline");
    check(activeStyle.outlineColor !== pickedStyle.outlineColor, "active and picked outlines should differ");
    clickTopic("root");
    equal(getComputedStyle(topicEl("root")).outlineStyle, "solid", "active root topic lacks solid outline");
    // Clicking blank area of the map clears the active topic and restores the card outline.
    const mapBox = frame("map").querySelector(".folio-mindmap");
    const rect = mapBox.getBoundingClientRect();
    mapBox.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: rect.right - 8, clientY: rect.bottom - 8 }));
    equal(topicEl("root").dataset.active, "false", "blank map click did not clear active topic");
    equal(getComputedStyle(topicEl("root")).outlineStyle, "none", "cleared topic kept an outline");
    check(!frame("map").querySelector(".fc-card").classList.contains("has-active-topic"), "map card did not restore outer outline");
  });

  await scenario("calendar cards enforce minimum dimensions on resize, multi-resize, fit and container resize", () => {
    const { board, host } = mount({
      nodes: [
        { id: "month", type: "text", x: 0, y: 0, width: 640, height: 520, text: "# Month", folio: { kind: "calendar", mode: "month", date: "2026-12-01" } },
        { id: "week", type: "text", x: 700, y: 0, width: 640, height: 270, text: "# Week", folio: { kind: "calendar", mode: "week", date: "2026-12-01" } },
        { id: "small", type: "text", x: 0, y: 600, width: 220, height: 180, text: "# Legacy", folio: { kind: "calendar", mode: "month", date: "2026-12-01" } },
        { id: "plain", type: "text", x: 300, y: 600, width: 200, height: 120, text: "Note", folio: { kind: "note" } },
        { id: "col", type: "group", x: 1400, y: 0, width: 640, height: 600, label: "Col", folio: { kind: "column" } },
        { id: "incal", type: "text", x: 1412, y: 52, width: 616, height: 536, text: "# InCol", folio: { kind: "calendar", mode: "month", date: "2026-12-01" } },
      ],
      edges: [],
    });
    const dragHandle = (handle, dx, dy) => {
      const from = point(handle);
      handle.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, pointerId: 1, button: 0, buttons: 1, clientX: from.x, clientY: from.y }));
      document.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, buttons: 1, clientX: from.x + dx, clientY: from.y + dy }));
      document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1, buttons: 0, clientX: from.x + dx, clientY: from.y + dy }));
    };
    board.select(["month"]);
    dragHandle(frame("month").querySelector('.fc-resize[data-side="se"]'), -500, -450);
    equal([findNode("month").width, findNode("month").height], [560, 400], "month calendar shrunk below 560x400");
    board.fitToContent("month", "se");
    check(findNode("month").width >= 560 && findNode("month").height >= 400, "fitToContent shrunk month calendar below 560x400");

    board.select(["week"]);
    dragHandle(frame("week").querySelector('.fc-resize[data-side="se"]'), -500, -240);
    equal([findNode("week").width, findNode("week").height], [560, 240], "week calendar shrunk below 560x240");

    // Existing undersized calendar stays as-is on load and does not jump larger when dragged smaller.
    equal([findNode("small").width, findNode("small").height], [220, 180], "legacy small calendar was modified on load");
    board.select(["small"]);
    dragHandle(frame("small").querySelector('.fc-resize[data-side="se"]'), -120, -100);
    equal([findNode("small").width, findNode("small").height], [220, 180], "legacy small calendar shrunk further or jumped larger");

    // Multi-selection scaling respects the calendar minimum.
    board.patch("month", { width: 620, height: 480 });
    board.select(["month", "plain"]);
    const multi = host.querySelector(".fc-multi-resize");
    dragHandle(multi.querySelector('[data-side="se"]'), -400, -350);
    check(findNode("month").width >= 560 && findNode("month").height >= 400, "multi-resize shrunk month calendar below 560x400");

    // Shrinking a container holding a calendar stops before squeezing width below 560px or height below its calendar.
    board.select(["col"]);
    dragHandle(frame("col").querySelector('.fc-resize[data-side="se"]'), -300, -350);
    check(findNode("incal").width >= 560, "container resize squeezed calendar width below 560px: " + findNode("incal").width);
    check(findNode("col").height >= 460, "container resize squeezed container height below its calendar: " + findNode("col").height);
  });

  await scenario("Folio task date picker replaces inline tokens and renders continuous Notion-style spans", async () => {
    const { board, host } = mount({
      nodes: [
        { id: "cal", type: "text", x: 0, y: 0, width: 640, height: 520, text: "### 📅 Cal", folio: { kind: "calendar", mode: "month", anchor: "2026-12-01" } },
        { id: "todo", type: "text", x: 700, y: 0, width: 320, height: 220, text: "- [ ] 规划任务\n- [ ] 旧任务 📅 2026-12-10", folio: { kind: "checklist" } },
      ],
      edges: [],
    }, {
      markdown: (source, el) => {
        const ul = document.createElement("ul");
        for (const line of source.split("\n")) {
          const m = /^- \[(.)\] (.*)$/.exec(line);
          if (!m) continue;
          const li = document.createElement("li");
          const box = document.createElement("input");
          box.type = "checkbox";
          box.className = "task-list-item-checkbox";
          box.checked = m[1] !== " ";
          li.append(box, " " + m[2]);
          ul.append(li);
        }
        el.append(ul);
      },
    });
    await tick();
    board.select(["todo"]);
    const buttons = [...frame("todo").querySelectorAll(".folio-task-date-btn")];
    equal(buttons.length, 2, "expected one date trigger button per task line");
    check(!buttons[0].classList.contains("has-date"), "undated task should not have has-date class");
    check(buttons[1].classList.contains("has-date"), "dated task should have has-date class");
    // Raw legacy token was replaced in-place rather than duplicated next to the pill.
    check(!frame("todo").textContent.includes("📅"), "raw legacy date token should be replaced in-place by the pill");

    // Set a multi-day range (Fri 2026-12-18 to Tue 2026-12-22) via the task date picker.
    buttons[0].click();
    const pop = host.querySelector(".folio-card-popover");
    check(pop, "clicking task date button did not open date picker");
    const inputs = [...pop.querySelectorAll('input[type="date"]')];
    equal(inputs.length, 2, "task date picker should show start and end date inputs");
    // Clicking a preset button fills start date and stays open rather than saving immediately.
    const nextWeekBtn = [...pop.querySelectorAll(".folio-task-quick button")].at(-1);
    nextWeekBtn.click();
    check(pop.isConnected, "clicking a date preset should keep the popover open for user confirmation");
    equal(inputs[0].value, nextWeekBtn.dataset.presetDate, "clicking next-week preset did not fill start date input");
    equal(nextWeekBtn.getAttribute("aria-pressed"), "true", "selected preset button should be highlighted");
    equal(findNode("todo").text.split("\n")[0], "- [ ] 规划任务", "clicking a date preset should not save immediately");
    inputs[0].value = "2026-12-18";
    inputs[1].value = "2026-12-22";
    pop.querySelector(".mod-cta").click();
    await tick();
    equal(findNode("todo").text.split("\n")[0], "- [ ] 规划任务 @2026-12-18~2026-12-22", "range was not written in Folio @ syntax");
    check(!frame("todo").textContent.includes("@2026-12-18"), "raw @ token should be replaced in-place by the pill");

    // Verify calendar renders two continuous Notion-style spanning bars across the two weeks.
    const bars = () => [...frame("cal").querySelectorAll('.folio-cal-chip.is-span-bar[data-key="todo:0"]')];
    equal(bars().length, 2, "expected 2 continuous weekly span bars for Fri..Tue range");
    equal([bars()[0].dataset.startCol, bars()[0].dataset.endCol, bars()[0].dataset.contRight], ["5", "7", "true"], "first week span bar columns wrong");
    equal([bars()[1].dataset.startCol, bars()[1].dataset.endCol, bars()[1].dataset.contLeft], ["1", "2", "true"], "second week span bar columns wrong");

    // Uncovered day in the same week (e.g. Wed 2026-12-23 while span ends Tue 2026-12-22) should not reserve top padding.
    equal(frame("cal").querySelector('.folio-cal-cell[data-date="2026-12-23"] .folio-cal-items').style.paddingTop, "", "uncovered day should not push single-day entries to row 2");

    // Drag the first span bar from its start (Fri 2026-12-18) to Sat 2026-12-19: shifts full span by +1 day.
    board.select(["cal"]);
    const barRect = bars()[0].getBoundingClientRect();
    const from = { x: barRect.left + 12, y: barRect.top + barRect.height / 2 };
    const to = point(frame("cal").querySelector('.folio-cal-cell[data-date="2026-12-19"]'));
    bars()[0].dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, pointerId: 1, button: 0, buttons: 1, clientX: from.x, clientY: from.y }));
    document.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, buttons: 1, clientX: to.x, clientY: to.y }));
    check(frame("cal").querySelectorAll(".folio-cal-chip.is-span-preview-bar").length === 2, "dragging span bar should preview the moved bar across weeks");
    document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1, buttons: 0, clientX: to.x, clientY: to.y }));
    equal(findNode("todo").text.split("\n")[0], "- [ ] 规划任务 @2026-12-19~2026-12-23", "dragging a span bar did not shift the full span");

    // Drag the right edge handle of the span bar to extend end date to 2026-12-25 and verify live bar-length preview.
    const rightEdge = bars()[1].querySelector('.folio-cal-span-edge[data-edge="end"]');
    check(rightEdge, "missing right edge resize handle on span bar end");
    equal(getComputedStyle(rightEdge).cursor, "ew-resize", "span edge handle should show ew-resize cursor");
    const rFrom = point(rightEdge);
    const rTo = point(frame("cal").querySelector('.folio-cal-cell[data-date="2026-12-25"]'));
    rightEdge.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, pointerId: 1, button: 0, buttons: 1, clientX: rFrom.x, clientY: rFrom.y }));
    document.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, buttons: 1, clientX: rTo.x, clientY: rTo.y }));
    const previewBars = [...frame("cal").querySelectorAll(".folio-cal-chip.is-span-preview-bar")];
    equal(previewBars.length, 2, "resizing span edge did not render live preview bars");
    equal(previewBars[1].dataset.endCol, "5", "resizing span edge preview bar did not extend to Friday (col 5)");
    document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1, buttons: 0, clientX: rTo.x, clientY: rTo.y }));
    equal(findNode("todo").text.split("\n")[0], "- [ ] 规划任务 @2026-12-19~2026-12-25", "dragging right edge did not extend span end date");

    // Adding a calendar entry offers start (default clicked day) + optional end date, rendering multi-day entries as span bars.
    const addBtn = frame("cal").querySelector('.folio-cal-cell[data-date="2026-12-02"] .folio-cal-add');
    addBtn.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0 }));
    addBtn.click();
    const notePop = host.querySelector(".folio-card-popover");
    check(notePop, "clicking day add button did not open note editor");
    const noteDates = [...notePop.querySelectorAll('input[type="date"]')];
    equal([noteDates.length, noteDates[0].value, noteDates[1].value], [2, "2026-12-02", ""], "note editor should default start to clicked day with optional empty end");
    notePop.querySelector("textarea").value = "出差";
    noteDates[1].value = "2026-12-04";
    notePop.querySelector(".mod-cta").click();
    check(frame("cal").querySelector('.folio-cal-chip.is-span-bar[data-start-col="3"][data-end-col="5"]'), "multi-day calendar note did not render as a continuous span bar");

    // Single-day legacy task also opens the date picker on click and preserves 📅 when dragged.
    const legacy = () => frame("cal").querySelector('.folio-cal-cell[data-date="2026-12-10"] .folio-cal-chip[data-key="todo:1"]');
    const lClick = point(legacy());
    legacy().dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, pointerId: 1, button: 0, buttons: 1, clientX: lClick.x, clientY: lClick.y }));
    document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1, buttons: 0, clientX: lClick.x, clientY: lClick.y }));
    check(host.querySelector(".folio-card-popover"), "clicking single-day task chip did not open date picker");
    key("Escape");
    const lTo = point(frame("cal").querySelector('.folio-cal-cell[data-date="2026-12-11"]'));
    legacy().dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, pointerId: 1, button: 0, buttons: 1, clientX: lClick.x, clientY: lClick.y }));
    document.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, buttons: 1, clientX: lTo.x, clientY: lTo.y }));
    document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1, buttons: 0, clientX: lTo.x, clientY: lTo.y }));
    equal(findNode("todo").text.split("\n")[1], "- [ ] 旧任务 📅 2026-12-11", "dragging a legacy emoji task did not preserve 📅 format");

    // Clicking a span bar opens the range editor and supports clearing the date.
    const movedBar = point(bars()[0]);
    bars()[0].dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, pointerId: 1, button: 0, buttons: 1, clientX: movedBar.x, clientY: movedBar.y }));
    document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1, buttons: 0, clientX: movedBar.x, clientY: movedBar.y }));
    const rangePop = host.querySelector(".folio-card-popover");
    check(rangePop, "clicking span bar did not open date editor");
    rangePop.querySelector(".is-danger").click();
    equal(findNode("todo").text.split("\n")[0], "- [ ] 规划任务", "clearing task date from calendar popover failed");
  });

  await scenario("calendar singles share height, click options and can extend by either edge", async () => {
    const { board, host } = mount({ nodes: [
      note("cal", 0, 0, "", { width: 680, height: 540, folio: {
        kind: "calendar", anchor: "2026-12-01",
        notes: [{ id: "entry", date: "2026-12-30", text: "Review" }],
      } }),
      note("todo", 710, 0, "- [x] Legacy 📅 2026-12-31", { color: "2", folio: { kind: "checklist" } }),
    ], edges: [] }, {
      markdown: (text, element) => {
        const list = element.createEl("ul");
        const item = list.createEl("li", { cls: "task-list-item", text: text.slice(6) });
        item.prepend(item.createEl("input", { cls: "task-list-item-checkbox", type: "checkbox" }));
      },
    });
    await tick();
    board.select(["cal"]);
    const chip = id => frame("cal").querySelector(`.folio-cal-chip[data-key="${id}"]`);
    const pop = () => host.querySelector(".folio-card-popover");
    const dates = () => [...pop().querySelectorAll('input[type="date"]')].map(input => input.value);
    equal(chip("entry").offsetHeight, chip("todo:0").offsetHeight, "single entry and checked task differ in height");
    const clickChip = id => selectAt(point(chip(id), .65));
    clickChip("entry");
    equal(dates(), ["2026-12-30", "2026-12-30"], "single entry did not open with explicit endpoints");
    key("Escape");
    clickChip("todo:0");
    equal(dates(), ["2026-12-31", "2026-12-31"], "single task did not open with explicit endpoints");
    const colors = [...pop().querySelectorAll(".folio-cal-color")];
    check(colors.length === 7 && colors.every(dot => dot.getAttribute("aria-label") && !dot.hasAttribute("title")
      && getComputedStyle(dot).getPropertyValue("--no-tooltip").trim() === "true"), "calendar swatches still trigger a native or host tooltip");
    colors[1].dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }));
    await new Promise((done) => setTimeout(done, 460));
    equal(host.querySelector(".fc-tooltip")?.textContent, colors[1].getAttribute("aria-label"), "a calendar colour has no tip");
    pop().querySelector('.folio-cal-color[data-value="3"]').click();
    pop().querySelector('button[data-value="high"]').click();
    pop().querySelector(".mod-cta").click();
    equal(findNode("todo").text, "- [x] Legacy 📅 2026-12-31{color=3,priority=high}", "task style overwrote the legacy date or check mark");
    equal(chip("todo:0").dataset.importance, "high", "calendar did not redraw with the saved priority");
    await tick();
    check(!frame("todo").textContent.includes("{color="), "task body displayed the style suffix");
    const dragEdge = (id, edge, date) => {
      const from = point(chip(id).querySelector(`[data-edge="${edge}"]`));
      const to = point(frame("cal").querySelector(`.folio-cal-cell[data-date="${date}"]`));
      pointer("pointerdown", from);
      pointer("pointermove", to);
      check(frame("cal").querySelector(".is-span-preview-bar"), "drag did not preview the span");
      pointer("pointerup", to);
    };
    dragEdge("entry", "start", "2026-12-29");
    equal(findNode("cal").folio.notes[0].date, "2026-12-29", "single entry start did not extend");
    dragEdge("todo:0", "end", "2027-01-02");
    equal(findNode("todo").text, "- [x] Legacy @2026-12-31~2027-01-02{color=3,priority=high}", "range extension lost task styling");
    equal(chip("entry").offsetHeight, chip("todo:0").offsetHeight, "spanning entry and checked task differ in height");
  });

  await scenario("More places cards at the visible snapped preview and dragging keeps to the grid beside an older card", () => {
    const { board, host, stage } = mount({ nodes: [
      note("calendar", 40, 97, "", { width: 560, height: 400, folio: { kind: "calendar" } }),
      note("todo", 640, 140, "- [ ] Review", { folio: { kind: "checklist" } }),
    ], edges: [] });
    board.setPreference("gridSize", 20);
    board.setPreference("snap", true);
    board.camera = { x: 25, y: 45, z: 1 };
    board.transform();
    const from = point(frame("todo"));
    const to = { x: from.x + 2, y: from.y - 34 };
    pointer("pointerdown", from);
    pointer("pointermove", to);
    pointer("pointerup", to);
    equal([findNode("todo").x, findNode("todo").y], [640, 100], "a card off the grid beside it pulled the dragged one off the grid");
    board.setPreference("hiddenTools", ["checklist"]);
    toolbar(ui("更多", "More"));
    const before = board.nodes.length;
    [...host.querySelectorAll(".fc-menu-choice")].find(choice => choice.textContent === ui("待办清单", "Checklist"))
      .dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
    equal([board.nodes.length, board.placement?.kind], [before, "checklist"], "More inserted a checklist before placement");
    board.camera = { x: 25, y: 45, z: .4 };
    board.transform();
    const drop = point(stage, .55, .6);
    pointer("pointermove", drop, { buttons: 0 });
    const ghost = board.placePreview.getBoundingClientRect();
    pointer("pointerdown", drop);
    const inserted = board.nodes.at(-1);
    const actual = frame(inserted.id).getBoundingClientRect();
    check(Math.abs(ghost.left - actual.left) < 0.05 && Math.abs(ghost.top - actual.top) < 0.05, "card jumped away from its preview");
    equal([inserted.x % 20, inserted.y % 20, (inserted.x + inserted.width) % 20, (inserted.y + inserted.height) % 20], [0, 0, 0, 0],
      "card did not land on the grid at low zoom with all its edges");
  });

  await scenario("covered group handles resize the group and selected-card popovers avoid it", () => {
    const { board, host } = mount({ nodes: [
      group("group", 100, 40, 300, 200, "Planning"),
      note("cover", 80, 10, "Review", { width: 360, height: 260 }),
      note("overlap", 430, 140, "Overlapping", { width: 180 }),
    ], edges: [] });
    board.camera = { x: 0, y: 0, z: 1 };
    board.transform();
    const groupTitle = frame("group").querySelector(".folio-group-title");
    const titlePoint = point(groupTitle);
    check(groupTitle.contains(document.elementFromPoint(titlePoint.x, titlePoint.y)), "a covering card hid the group title");
    const fill = frame("group").querySelector(".folio-card-frame");
    check(Number(getComputedStyle(fill).zIndex) > Number(getComputedStyle(frame("cover")).zIndex), "group outline is below a card");
    const cardPoint = point(frame("cover"));
    selectAt(cardPoint);
    equal(selectedIds(), ["group"], "covered group could not be picked through its card");
    pointer("pointerdown", cardPoint);
    pointer("pointermove", { x: cardPoint.x + 50, y: cardPoint.y });
    check(Number(getComputedStyle(frame("group")).zIndex) > Number(getComputedStyle(frame("cover")).zIndex),
      "dragged group is below its member");
    check(Number(getComputedStyle(frame("cover")).opacity) < 0.5, "cards did not fade during group movement");
    document.dispatchEvent(new PointerEvent("pointercancel", { bubbles: true, pointerId: 1 }));
    equal(getComputedStyle(frame("cover")).opacity, "1", "cancelling the group move left cards dimmed");
    const handle = host.querySelector('.fc-multi-resize [data-side="e"]');
    const from = point(handle);
    equal(document.elementFromPoint(from.x, from.y), handle, "covered group handle did not win hit testing");
    const to = { x: from.x + 40, y: from.y };
    pointer("pointerdown", from);
    pointer("pointermove", to);
    check(Number(getComputedStyle(frame("cover")).opacity) < 0.5, "cards did not fade during group resize");
    pointer("pointerup", to);
    equal(getComputedStyle(frame("cover")).opacity, "1", "finishing a resize left cards dimmed");
    equal(findNode("group").width, 340, "group overlay did not resize the frame");
    equal(findNode("cover").width, 360, "group overlay resized a member alongside the frame");
    board.select(["cover"]);
    for (const label of [
      ui("字体与文字颜色", "Font and text color"),
      ui("图层与尺寸", "Layers and dimensions"),
    ]) {
      const anchor = hostBar("single").querySelector(`button[aria-label="${label}"]`);
      check(anchor, "missing contextual command " + label);
      anchor.click();
      const popup = host.querySelector(".fc-tool-popover, .folio-card-popover");
      check(popup, "missing popup " + label);
      const panel = popup.getBoundingClientRect();
      const card = frame("cover").getBoundingClientRect();
      check(panel.right <= card.left || panel.left >= card.right || panel.bottom <= card.top || panel.top >= card.bottom,
        "popover overlapped the selected card: " + label);
      key("Escape");
    }
    board.select(["overlap"]);
    rightClick(frame("overlap"), point(frame("overlap"), .025));
    const pickGroup = [...host.querySelectorAll(".fc-context-choice")]
      .find(button => button.textContent === ui("选中外层群组", "Select enclosing group"));
    check(pickGroup, "a covered group without membership had no selection command");
    pickGroup.click();
    equal(selectedIds(), ["group"], "right-click selection did not reach the group under the card");
  });

  const sorterMap = (extra = {}) => ({ nodes: [{
    id: "map", type: "text", x: 0, y: 0, width: 420, height: 260, text: "Root",
    folio: { kind: "mindmap", ox: 80, oy: 120, mm: { layout: "right", root: { id: "root", text: "Root", children: [
      { id: "a", text: "Alpha beta", children: [] }, { id: "b", text: "Beta", children: [] }, { id: "c", text: "Gamma", children: [] },
    ] }, ...extra } },
  }], edges: [] });
  const mapTopic = id => active.host.querySelector('[data-topic-id="' + id + '"]');
  const pressTopic = (id, options = {}) => {
    const text = mapTopic(id).querySelector(".folio-map-topic-text"), p = point(text);
    const fire = (Type, type) => text.dispatchEvent(new Type(type, { bubbles: true, cancelable: true, button: 0, pointerId: 1, clientX: p.x, clientY: p.y, ...options }));
    fire(PointerEvent, "pointerdown");
    // A real press moves the focus to the topic it lands on.
    mapTopic(id).focus();
    fire(PointerEvent, "pointerup");
    fire(MouseEvent, "click");
  };
  const topLevel = () => findNode("map").folio.mm.root.children.map(topic => topic.id).join("");

  await scenario("a hidden or resized pane keeps the view it opened with (F-44)", async () => {
    const { board, host } = mount({ nodes: [note("n", 900, 450, "x")], edges: [] });
    const round = view => view && [view.centerX, view.centerY, view.zoom].map(v => Math.round(v * 100) / 100);
    const settle = () => new Promise(resolve => setTimeout(resolve, 60));
    const saved = host.getAttribute("style");
    try {
      host.style.width = "600px";
      await settle();
      board.openView({ centerX: 1000, centerY: 500, zoom: 1 });
      host.style.width = "800px";
      await settle();
      equal(round(board.viewState()), [1000, 500, 1], "a pane that widened moved the restored centre");
      host.style.display = "none";
      await settle();
      equal(round(board.viewState()), [1000, 500, 1], "a hidden tab saved another view");
      host.style.display = "";
      await settle();
      equal(round(board.viewState()), [1000, 500, 1], "showing the tab again moved the view");
      host.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      const { x, y } = board.camera;
      host.style.width = "700px";
      await settle();
      equal([board.camera.x, board.camera.y], [x, y], "resizing a board in use moved its cards");
    } finally {
      if (saved === null) host.removeAttribute("style"); else host.setAttribute("style", saved);
      await settle();
    }
  });

  await scenario("a coloured calendar tints its days and entries; own colours stay (F-45)", () => {
    const calendar = (id, x, extra) => ({ id, type: "text", text: "", x, y: 0, width: 560, height: 400, ...extra, folio: { kind: "calendar", anchor: "2026-12-01",
      days: { "2026-12-09": { color: "#00aa00" } }, notes: [{ id: "p", date: "2026-12-02", text: "Plain" }, { id: "o", date: "2026-12-03", text: "Own", color: "#00aa00" }] } });
    mount({ nodes: [calendar("plain", 0, {}), calendar("red", 600, { color: "#cc3300" }), calendar("soft", 1200, { color: "5" })], edges: [] });
    const look = (id, selector, field = "backgroundColor") => getComputedStyle(frame(id).querySelector(selector))[field];
    const day = '[data-date="2026-12-08"]', plainChip = '[data-date="2026-12-02"] .folio-cal-chip', ownChip = '[data-date="2026-12-03"] .folio-cal-chip';
    for (const id of ["red", "soft"]) {
      check(look(id, day) !== look("plain", day), id + ": the days kept the default colour");
      check(look(id, plainChip, "borderLeftColor") !== look("plain", plainChip, "borderLeftColor"), id + ": an entry kept the default colour");
      equal(look(id, ownChip, "borderLeftColor"), "rgb(0, 170, 0)", id + ": an entry lost its own colour");
      check(look(id, '[data-date="2026-12-09"]') !== look(id, day), id + ": a day lost its own colour");
    }
  });

  await scenario("Delete removes every topic picked with Shift (F-46)", () => {
    mount(sorterMap());
    active.board.select(["map"]);
    pressTopic("a");
    pressTopic("b", { shiftKey: true });
    equal(document.activeElement.dataset.topicId, "a", "picking another topic lost the keyboard focus");
    key("Delete", {}, document.activeElement);
    equal(topLevel(), "c", "Delete left a picked topic");
    active.board.history(false);
    equal(topLevel(), "abc", "deleting several topics took more than one undo step");
  });

  await scenario("presses inside an edited topic stay with its editor (F-47)", () => {
    mount(sorterMap());
    active.board.select(["map"]);
    pressTopic("a");
    mapTopic("a").querySelector(".folio-map-topic-text").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    const input = mapTopic("a").querySelector(".folio-card-editor");
    check(input, "no editor opened");
    input.setSelectionRange(2, 2);
    for (const type of ["pointerdown", "pointerup", "click", "pointerdown", "pointerup", "click", "dblclick"])
      input.dispatchEvent(new (type.startsWith("pointer") ? PointerEvent : MouseEvent)(type, { bubbles: true, cancelable: true, button: 0 }));
    equal([mapTopic("a").querySelector(".folio-card-editor") === input, input.selectionStart, document.activeElement === input], [true, 2, true], "a press on the text closed or reopened the editor");
    const outer = mapTopic("a").getBoundingClientRect(), inner = input.getBoundingClientRect();
    check(inner.left - outer.left < 4 && outer.right - inner.right < 4 && inner.top - outer.top < 4, "the editor leaves the topic's padding uncovered");
    const press = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    mapTopic("a").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0 }));
    mapTopic("a").dispatchEvent(press);
    check(press.defaultPrevented && active.board.hasEditor(), "a press on the topic's edge took the focus from the editor");
    pressTopic("b");
    check(!mapTopic("a").querySelector(".folio-card-editor"), "a press on another topic left the editor open");
  });

  await scenario("long topic text of every kind is shown whole (F-48)", () => {
    const texts = ["很长的中文内容，用来检查换行。".repeat(12), "WWWW MMMM ".repeat(12), "a\tb\tc\td\te\tf\tg\th\ti\tj", "👨‍👩‍👧‍👦🎉🚀".repeat(12),
      "Folio 中英文混排 with long words 和 https://example.com/a/very/long/path ".repeat(3), "Pneumonoultramicroscopic".repeat(5), "一\n\n三\nWWWWWWWWWWWWWWWWWWWWWWWWWW\n尾"];
    for (const style of [{}, { borderWidth: 8, borderColor: "#cc3300" }, { fontSize: 32, bold: true }]) for (const size of ["compact", "large"]) {
      const data = sorterMap({ size });
      data.nodes[0].folio.mm.root.text = texts[1];
      data.nodes[0].folio.mm.root.children = texts.map((text, i) => ({ id: "t" + i, text, style, children: [] }));
      const { session } = mount(data);
      equal(session.doc.source, active.getDisk(), "opening a map wrote to it");
      active.board.fitToContent("map", "se");
      for (const el of frame("map").querySelectorAll(".folio-map-topic")) {
        const text = el.querySelector(".folio-map-topic-text");
        check(text.scrollHeight <= text.clientHeight && text.scrollWidth <= text.clientWidth, "cut off: " + JSON.stringify([size, style, text.textContent.slice(0, 20), text.scrollHeight, text.clientHeight]));
        check(el.offsetTop + el.offsetHeight <= findNode("map").height, "a topic reaches out of its card");
      }
    }
    equal(document.querySelectorAll(".folio-topic-probe").length, 0, "a measuring probe was left on the page");
  });

  await scenario("pasted text is sized to its lines and fits its width until a width is set by hand (F-49)", () => {
    const { board, stage, session } = mount({ nodes: [], edges: [] });
    const paste = text => {
      const data = new DataTransfer();
      data.setData("text/plain", text);
      stage.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
      return selectedIds()[0];
    };
    const long = paste("很长的段落文字，".repeat(40)), short = paste("短句");
    check(findNode(short).width < 200 && findNode(long).width > 300 && findNode(long).width < 480, "pasted cards kept the default width: " + findNode(short).width + ", " + findNode(long).width);
    equal(session.doc.undoStack.length, 2, "sizing a pasted card took an undo step of its own");
    board.patch(short, { text: "这是一行改长了很多但还不需要换行的文字" }, { redraw: true });
    board.fitSelectedToContent([short]);
    const width = findNode(short).width;
    check(width > 250 && width < 640, "fit did not follow the new text: " + width);
    board.select([short]);
    const side = point(frame(short).querySelector('.fc-resize[data-side="e"]'));
    pointer("pointerdown", side);
    pointer("pointermove", { x: side.x - 100 * board.camera.z, y: side.y });
    pointer("pointerup", { x: side.x - 100 * board.camera.z, y: side.y });
    equal([findNode(short).width, "autoWidth" in findNode(short).folio], [width - 100, false], "a width set by hand was not taken as the user's");
    board.fitSelectedToContent([short]);
    equal(findNode(short).width, width - 100, "fit changed a width set by hand");
  });

  await scenario("snapping goes one dot at a time and never back; the whole board can be aligned (F-35)", () => {
    const { board, session } = mount({ nodes: [note("a", 203, 47, "a"), note("b", 420, 60, "b"), note("beside", 700, 113, "s"),
      { id: "g", type: "group", x: 1003, y: 7, width: 300, height: 260, label: "G" }, note("in", 1050, 50, "in"),
      { id: "col", type: "group", x: 1407, y: 9, width: 300, height: 200, label: "C", folio: { kind: "column" } }, note("held", 1419, 65, "held", { width: 276 })], edges: [] });
    board.setPreference("snap", true);
    board.setPreference("gridSize", 20);
    const steps = (sign) => {
      board.camera.z = 1;
      board.transform();
      board.select(["a", "b"]);
      const from = point(frame("a")), seen = [];
      pointer("pointerdown", from);
      for (let by = 3; by <= 75; by += 1) {
        pointer("pointermove", { x: from.x, y: from.y + by * sign });
        const y = 47 + (parseFloat(frame("a").style.translate.split(" ")[1]) || 0);
        if (y !== seen.at(-1)) seen.push(y);
      }
      pointer("pointercancel", from);
      return seen;
    };
    try {
      equal(steps(1), [60, 80, 100, 120], "the steps down are uneven or go back");
      equal(steps(-1), [40, 20, 0, -20], "the steps up are uneven or go back");
      const panel = document.body.appendChild(document.createElement("div"));
      board.gridMenu(panel);
      const row = panel.querySelector(".fc-align-grid");
      check(!row.hidden && row.textContent.includes("5"), "the panel does not tell how many cards are off the grid: " + row.textContent);
      const depth = session.doc.undoStack.length;
      row.querySelector("button").click();
      equal(["a", "b", "beside", "g", "in", "col", "held"].map(id => [findNode(id).x, findNode(id).y]),
        [[200, 40], [420, 60], [700, 120], [1000, 0], [1047, 43], [1400, 0], [1412, 56]], "cards did not go to their nearest grid points with what they hold");
      equal([row.hidden, session.doc.undoStack.length - depth], [true, 1], "aligning did not finish in one step");
      board.history(false);
      equal([findNode("a").x, findNode("in").x], [203, 1050], "undo did not bring the cards back");
      board.setPreference("snap", false);
      panel.replaceChildren();
      board.gridMenu(panel);
      check(panel.querySelector(".fc-align-grid").hidden, "aligning is offered with snapping off");
      panel.remove();
    } finally {
      board.setPreference("snap", false);
    }
  });

  await scenario("text in a container moves the cards below it while it is typed (F-51)", async () => {
    const { board, session } = mount({ nodes: [
      { id: "outer", type: "group", x: -40, y: -60, width: 420, height: 420, label: "Outer" },
      { id: "col", type: "group", x: 0, y: 0, width: 300, height: 240, label: "C", folio: { kind: "column" } },
      note("top", 12, 56, "one", { width: 276, height: 46 }), note("low", 12, 114, "two", { width: 276, height: 46 }),
    ], edges: [] });
    await new Promise(done => setTimeout(done, 20));
    const before = session.doc.undoStack.length;
    board.select(["top"]);
    board.items.get("top").ctrl.edit();
    const input = frame("top").querySelector("textarea");
    check(input, "the card did not open for typing");
    const apart = () => findNode("low").y - findNode("top").y - findNode("top").height;
    const gap = apart();
    input.value = Array.from({ length: 14 }, (_, i) => "line " + i).join("\n");
    // The live editor is as tall as its text; this plain field is told to be.
    input.style.cssText = "height: 300px; flex: none";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await new Promise(done => setTimeout(done, 30));
    check(findNode("top").height > 200, "the card did not grow with its text");
    check(Math.abs(apart() - gap) < 1.01, "the card below was not moved while typing: " + apart() + ", was " + gap);
    board.finishEditors();
    await new Promise(done => setTimeout(done, 60));
    check(apart() >= 8 && apart() <= 16, "the cards overlap after typing: " + apart());
    const col = findNode("col"), outer = findNode("outer");
    check(col.y + col.height >= findNode("low").y + findNode("low").height, "the container did not grow");
    check(outer.y + outer.height >= col.y + col.height, "the group around the container did not follow");
    equal(session.doc.undoStack.length, before + 1, "typing took more than one undo step");
    board.history(false);
    equal([findNode("top").height, findNode("low").y, findNode("top").text], [46, 114, "one"], "undo did not bring the layout back");
  });

  await scenario("snapping takes all four edges of a card to one grid at every zoom (F-52, F-63)", () => {
    const { board } = mount({ nodes: [note("a", 0, 0, "a", { width: 173, height: 91 }), note("b", 400, 0, "b", { width: 133, height: 77 })], edges: [] });
    board.setPreference("gridSize", 20);
    board.setPreference("snap", true);
    const edges = n => [n.x, n.y, n.x + n.width, n.y + n.height].map(v => Math.abs(v % 20));
    try {
      for (const z of [1, .4, .2]) {
        board.camera = { x: 60, y: 60, z };
        board.transform();
        board.select(["a"]);
        const from = point(frame("a")), to = { x: from.x + 47 * z + 4, y: from.y + 63 * z + 4 };
        pointer("pointerdown", from);
        pointer("pointermove", to);
        const shown = frame("a").getBoundingClientRect();
        pointer("pointerup", to);
        const landed = frame("a").getBoundingClientRect();
        check(Math.abs(shown.width - landed.width) < .1 && Math.abs(shown.left - landed.left) < .1, "the drag did not show the card as it lands");
        equal(edges(findNode("a")), [0, 0, 0, 0], "a dragged card is off the grid at zoom " + z);
      }
      board.camera = { x: 60, y: 60, z: 1 };
      board.transform();
      board.patch("a", { x: 3, y: 5, width: 173, height: 91 });
      board.select(["a"]);
      const corner = point(frame("a").querySelector('.fc-resize[data-side="se"]'));
      pointer("pointerdown", corner);
      pointer("pointermove", { x: corner.x + 30, y: corner.y + 30 });
      pointer("pointerup", { x: corner.x + 30, y: corner.y + 30 });
      equal(edges(findNode("a")), [0, 0, 0, 0], "a resized card is off the grid");
      // Several cards keep their sizes; snapping off leaves everything as it is.
      board.select(["a", "b"]);
      const start = point(frame("b"));
      pointer("pointerdown", start);
      pointer("pointermove", { x: start.x + 33, y: start.y });
      pointer("pointerup", { x: start.x + 33, y: start.y });
      equal([findNode("b").width, findNode("b").height], [133, 77], "moving several cards resized one");
      board.alignToGrid();
      equal(edges(findNode("b")), [0, 0, 0, 0], "aligning left an edge off the grid");
      board.setPreference("snap", false);
      board.patch("b", { width: 133, height: 77 });
      board.select(["b"]);
      const free = point(frame("b"));
      pointer("pointerdown", free);
      pointer("pointermove", { x: free.x + 33, y: free.y });
      pointer("pointerup", { x: free.x + 33, y: free.y });
      equal([findNode("b").width, findNode("b").height], [133, 77], "a card was resized with snapping off");
    } finally {
      board.setPreference("snap", false);
    }
  });

  const topicMap = (x, y, folio = {}) => ({ id: "map", type: "text", text: "Root", x, y, width: 300, height: 120, folio: { kind: "mindmap", ox: 60, oy: 60, mm: { layout: "right", theme: "classic", root: {
    id: "root", text: "Root", children: [{ id: "one", text: "One", children: [] }, { id: "two", text: "Two", children: [] }] } }, ...folio } });
  const topicEl = (id) => active.host.querySelector('[data-topic-id="' + id + '"]');
  const clickAt = (el, options = {}) => {
    const p = point(el);
    selectAt(p, options);
    document.elementFromPoint(p.x, p.y).dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, clientX: p.x, clientY: p.y, ...options }));
  };
  const offGridEdges = (n, grid) => [n.x, n.y, n.x + n.width, n.y + n.height].filter(v => Math.abs(v % grid) > 1e-6);
  const dragBy = (from, dx, dy, during) => {
    pointer("pointerdown", from);
    pointer("pointermove", { x: from.x + dx, y: from.y + dy });
    during?.();
    pointer("pointerup", { x: from.x + dx, y: from.y + dy });
  };

  await scenario("containers, groups and mind maps end on the grid like cards (F-67, F-70)", () => {
    for (const size of [16, 20, 24, 32]) {
      const { board } = mount({ nodes: [
        { id: "col", type: "group", x: 7, y: 9, width: 293, height: 161, label: "C", folio: { kind: "column" } }, note("in", 19, 65, "in", { width: 269, height: 93 }),
        { id: "g", type: "group", x: 407, y: 9, width: 301, height: 187, label: "G" }, note("held", 440, 60, "held", { width: 173, height: 91 }),
        { id: "empty", type: "group", x: 7, y: 309, width: 251, height: 139, label: "E" }, topicMap(407, 309),
      ], edges: [] });
      board.camera = { x: 60, y: 60, z: 1 };
      board.transform();
      board.setPreference("gridSize", size);
      board.setPreference("snap", true);
      try {
        for (const [id, grip] of [["col", [.5, .05]], ["g", [.9, .9]], ["empty", [.5, .5]], ["map", [.02, .02]]]) {
          board.select([id]);
          let shown;
          dragBy(point(frame(id), ...grip), 14, 11, () => { shown = frame(id).getBoundingClientRect(); });
          const landed = frame(id).getBoundingClientRect();
          equal(offGridEdges(findNode(id), size), [], id + " is off a grid of " + size + " after a drag");
          check(Math.abs(shown.height - landed.height) < .1 && Math.abs(shown.width - landed.width) < .1, "the drag did not show " + id + " as it lands");
          const { width, height } = findNode(id);
          dragBy(point(frame(id), ...grip), size + 2, 0);
          equal([findNode(id).width, findNode(id).height], [width, height], id + " grew again on the next drag");
        }
        // They stay there as what they hold changes.
        board.patch("in", { height: 131 });
        board.patch("held", { width: 311, height: 207 });
        equal([offGridEdges(findNode("col"), size), offGridEdges(findNode("g"), size)], [[], []], "a frame left the grid with its contents");
        const map = findNode("map"), at = topicEl("root").getBoundingClientRect();
        board.select(["map"]);
        board.items.get("map").ctrl.focusMarqueeTopic?.(["one"]);
        key("Tab", {}, topicEl("one"));
        board.finishEditors?.();
        check(findNode("map").folio.mm.root.children[0].children.length === 1, "no topic was added");
        equal(offGridEdges(findNode("map"), size), [], "a map that grew left the grid");
        check(findNode("map").width > map.width, "the map did not grow");
        const now = topicEl("root").getBoundingClientRect();
        check(Math.abs(now.left - at.left) < 1.01, "the topics moved with the card's edge");
        // Off the grid step by step with the arrow keys, sizes stay.
        board.select(["g"]);
        const before = [findNode("g").width, findNode("g").height];
        for (let i = 0; i < size * 2; i++) board.nudge([1, 1], 1);
        equal([findNode("g").width, findNode("g").height], before, "nudging a group made it grow");
      } finally {
        board.setPreference("snap", false);
        board.setPreference("gridSize", 20);
        board.destroy();
      }
    }
    const { board } = mount({ nodes: [{ id: "col", type: "group", x: 7, y: 9, width: 293, height: 161, label: "C", folio: { kind: "column" } }, note("in", 19, 65, "in", { width: 269, height: 93 })], edges: [] });
    board.setPreference("snap", true);
    try {
      board.alignToGrid();
      equal(offGridEdges(findNode("col"), 20), [], "aligning left a container off the grid");
      equal(board.offGrid?.().size ?? 0, 0, "aligning is still offered");
      board.setPreference("snap", false);
      board.patch("in", { height: 100 });
      equal(findNode("col").height, 168, "with snapping off a container is not as tall as its cards");
    } finally {
      board.setPreference("snap", false);
    }
  });

  await scenario("a mind map's border is dragged like a card's, never into its topics (F-69)", () => {
    const { board, session } = mount({ nodes: [topicMap(0, 0), note("far", 900, 600, "far")], edges: [] });
    board.fitSelectedToContent(["map"]);
    board.camera = { x: 200, y: 200, z: 1 };
    board.transform();
    const own = { ...findNode("map") };
    board.select(["map"]);
    const handle = (side) => frame("map").querySelector('.fc-resize[data-side="' + side + '"]');
    check(getComputedStyle(handle("se")).display !== "none", "a picked map has no handles");
    const root = () => topicEl("root").getBoundingClientRect();
    const at = root();
    const still = (when) => check(Math.abs(root().left - at.left) < .6 && Math.abs(root().top - at.top) < .6, "the topics moved " + when);
    dragBy(point(handle("se")), 60, 40, () => still("while the far corner was dragged"));
    equal([findNode("map").width, findNode("map").height], [own.width + 60, own.height + 40], "the far corner did not follow");
    dragBy(point(handle("nw")), -30, -20, () => still("while the near corner was dragged"));
    equal([findNode("map").x, findNode("map").y, findNode("map").width], [own.x - 30, own.y - 20, own.width + 90], "the near corner did not follow");
    still("after resizing");
    // The size set by hand outlives a change of the topics.
    clickAt(topicEl("one"));
    key("Tab", {}, topicEl("one"));
    board.finishEditors?.();
    const kept = findNode("map");
    check(kept.x <= own.x - 30 && kept.width >= own.width + 90, "an edit dropped the size set by hand");
    board.history(false);
    // Dragged into the topics, it stops round them and follows them again.
    board.select([]);
    board.select(["map"]);
    dragBy(point(handle("se")), -240, -150);
    equal([findNode("map").x + findNode("map").width, findNode("map").y + findNode("map").height], [own.x + own.width, own.y + own.height], "an edge cut into the topics");
    equal(Object.keys(findNode("map").folio.mapFrame).sort(), ["left", "top"], "an edge back at the topics is still held");
    board.fitSelectedToContent(["map"]);
    equal([findNode("map").width, findNode("map").height, "mapFrame" in findNode("map").folio], [own.width, own.height, false], "fitting did not close the map up");
    const depth = session.doc.undoStack.length;
    dragBy(point(handle("e")), 40, 0);
    equal(session.doc.undoStack.length, depth + 1, "a resize took more than one step");
    board.history(false);
    equal(findNode("map").width, own.width, "undo did not bring the size back");
  });

  await scenario("a modifier click goes straight to a topic (F-68), and ⌥ click to a card alone (D-09)", () => {
    const inGroup = { id: "g", type: "group", x: -60, y: -60, width: 520, height: 320, label: "G" };
    const chosen = () => [...active.host.querySelectorAll('[data-topic-id][data-active="true"]')].map(el => el.dataset.topicId);
    const picked = () => [...active.host.querySelectorAll('[data-topic-id][data-picked="true"]')].map(el => el.dataset.topicId);
    for (const nodes of [[topicMap(0, 0)], [inGroup, topicMap(0, 0)]]) for (const mod of ["shiftKey", "metaKey", "ctrlKey"]) {
      const { board } = mount({ nodes: [...nodes, note("n", 0, 300, "n")], edges: [] });
      board.camera = { x: 200, y: 100, z: 1 };
      board.transform();
      clickAt(topicEl("one"), { [mod]: true });
      equal([selectedIds(), chosen()], [["map"], ["one"]], mod + " on a map not picked did not reach the topic");
      clickAt(topicEl("two"), { [mod]: true });
      equal([chosen(), picked()], [["one"], ["two"]], mod + " did not add a topic");
      clickAt(topicEl("two"), { [mod]: true });
      equal([chosen(), picked()], [["one"], []], mod + " did not take the topic out");
      board.select([]);
      board.select(["map"]);
      clickAt(topicEl("two"), { [mod]: true });
      equal([selectedIds(), chosen()], [["map"], ["two"]], mod + " on a picked map did not reach the topic");
      // With other cards picked it still picks cards.
      board.select([]);
      board.select(["n"]);
      clickAt(topicEl("one"), { [mod]: true });
      equal([selectedIds(), chosen()], [["map", "n"], []], mod + " no longer adds the map to other cards");
      board.destroy();
    }
    const { board, session } = mount({ nodes: [inGroup, note("a", 0, 0, "a", { width: 120, height: 80 }), note("b", 200, 0, "b", { width: 120, height: 80 })], edges: [] });
    board.camera = { x: 200, y: 200, z: 1 };
    board.transform();
    board.select(["g"]);
    clickAt(frame("a"), { altKey: true });
    equal(selectedIds(), ["a"], "⌥ click did not go straight in");
    board.select(["a", "b"]);
    clickAt(frame("b"), { altKey: true });
    equal(selectedIds(), ["b"], "⌥ click on one of several cards did not pick it alone");
    board.select(["a", "b"]);
    const p = point(frame("a")), to = { x: p.x, y: p.y + 110 };
    pointer("pointerdown", p, { altKey: true });
    pointer("pointermove", to, { altKey: true });
    pointer("pointerup", to, { altKey: true });
    equal(session.doc.data.nodes.length, 5, "⌥ drag no longer copies all that is picked");
  });

  await scenario("fitting the view keeps clear of the tool rail on every side (F-53)", () => {
    const { board, stage } = mount({ nodes: [note("a", 0, 0, "a"), note("b", 2400, 1500, "b")], edges: [] });
    for (const side of ["right", "left", "top", "bottom"]) for (const size of ["compact", "normal", "large"]) {
      board.setPreference("toolbarSide", side);
      board.setPreference("toolbarSize", size);
      board.toolbar.dataset.side = side;
      board.applyPreferences();
      for (const run of [() => board.fit(), () => { board.select(["a", "b"]); board.fitSelection(); board.select([]); }]) {
        run();
        const rail = board.toolbar.getBoundingClientRect(), edge = stage.getBoundingClientRect(), actual = board.toolbar.dataset.side;
        const boxes = ["a", "b"].map(id => frame(id).getBoundingClientRect());
        for (const box of boxes) {
          check(actual !== "right" || box.right <= rail.left, side + " " + size + ": a card is under the rail");
          check(actual !== "left" || box.left >= rail.right, side + " " + size + ": a card is under the rail");
          check(actual !== "top" || box.top >= rail.bottom, side + " " + size + ": a card is under the rail");
          check(actual !== "bottom" || box.bottom <= rail.top, side + " " + size + ": a card is under the rail");
          check(box.bottom <= board.viewTools.getBoundingClientRect().top, side + " " + size + ": a card is under the view controls");
          check(box.left >= edge.left && box.right <= edge.right && box.top >= edge.top && box.bottom <= edge.bottom, "a card is out of view");
        }
      }
    }
  });

  await scenario("several lines join two cards side by side and are picked and removed together (F-55, F-56)", () => {
    const { board, session, stage } = mount({ nodes: [note("a", 0, 0, "a"), note("b", 400, 200, "b"), note("c", 0, 400, "c")], edges: [] });
    board.camera = { x: 100, y: 60, z: 1 };
    board.transform();
    for (let i = 0; i < 3; i++) board.makeEdge({ id: "a" }, { id: "b" });
    board.makeEdge({ id: "a" }, { id: "c" });
    equal(session.doc.data.edges.length, 4, "a further line between two cards was refused");
    const ids = session.doc.data.edges.map(e => e.id);
    const middles = ids.slice(0, 3).map(id => { const r = board.routes.get(id); return [r.labelX, r.labelY]; });
    for (const [i, p] of middles.entries()) for (const q of middles.slice(i + 1))
      check(Math.hypot(p[0] - q[0], p[1] - q[1]) >= 6, "two lines lie on one another: " + JSON.stringify(middles));
    const hit = id => active.host.querySelector('[data-edge-id="' + id + '"] .fc-hit');
    const press = (id, options = {}) => hit(id).dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, pointerId: 1, ...options }));
    press(ids[0]);
    equal([[...board.pickedEdges], active.host.querySelectorAll(".fc-handles .fc-port").length > 0], [[ids[0]], true], "a single line lost its handles");
    press(ids[1], { shiftKey: true });
    press(ids[3], { metaKey: true });
    equal([...board.pickedEdges], [ids[0], ids[1], ids[3]], "a modifier did not add lines");
    equal([active.host.querySelectorAll(".fc-handles .fc-port").length, active.host.querySelectorAll("[data-edge-id].is-picked").length], [0, 3], "several picked lines are not marked");
    hostBar("edge");
    press(ids[1], { shiftKey: true });
    equal([...board.pickedEdges], [ids[0], ids[3]], "a modifier did not take a line out");
    board.applyEdge(edge => { edge.folio.dash = true; });
    equal(session.doc.data.edges.map(e => Boolean(e.folio?.dash)), [true, false, false, true], "the look did not reach the picked lines");
    rightClick(hit(ids[3]));
    equal(board.pickedEdges.size, 2, "a right click on a picked line dropped the others");
    board.closeToolMenus();
    stage.focus();
    key("Delete", {}, stage);
    equal(session.doc.data.edges.map(e => e.id), [ids[1], ids[2]], "Delete did not remove just the picked lines");
    board.history(false);
    equal(session.doc.data.edges.map(e => e.id), ids, "one undo did not bring the lines back");
    // A selection box over lines alone picks them.
    board.select([]);
    const rect = stage.getBoundingClientRect(), at = (x, y) => ({ x: rect.left + 100 + x, y: rect.top + 60 + y });
    pointer("pointerdown", at(150, 30));
    pointer("pointermove", at(380, 330));
    pointer("pointerup", at(380, 330));
    equal([selectedIds(), ids.slice(0, 3).every(id => board.pickedEdges.has(id))], [[], true], "a box over lines did not pick them");
  });

  await scenario("a picked table's cell menu reaches the card, and Ctrl+X cuts cells (F-54, F-62)", () => {
    const { board, session } = mount({ nodes: [], edges: [] });
    toolbar(ui("表格", "Table"));
    const [id] = selectedIds();
    const cell = (row, col) => frame(id).querySelector('[data-row="' + row + '"][data-col="' + col + '"]');
    const item = label => [...document.querySelectorAll(".fc-table-menu > button")].find(b => b.textContent === label);
    selectAt(point(cell(0, 0)));
    rightClick(cell(0, 0));
    for (const label of [ui("缩放至此卡片", "Zoom to card"), ui("适应内容大小", "Fit to content"), ui("卡片颜色", "Card color"), ui("更多卡片操作", "More card actions"), ui("删除卡片", "Delete card")])
      check(item(label), "the cell menu has no " + label + ": " + [...document.querySelectorAll(".fc-table-menu > button")].map(b => b.textContent).join());
    item(ui("卡片颜色", "Card color")).click();
    check(document.querySelector('.folio-card-popover[data-tool="color"]'), "the card's colour did not open");
    board.items.get(id).ctrl.closeTools();
    rightClick(cell(0, 0));
    item(ui("更多卡片操作", "More card actions")).click();
    check(document.querySelector(".fc-context-menu"), "the card's own menu did not open");
    board.closeToolMenus();
    const p = point(cell(0, 0));
    selectAt(p);
    selectAt(point(cell(1, 1)), { ctrlKey: true });
    const text = findNode(id).text;
    check(clipboard("cut", {}, frame(id).querySelector(".fc-table-card")).handled, "the cut was not taken");
    check(findNode(id) && findNode(id).text !== text, "Ctrl+X on cells took the whole card, or nothing");
    board.history(false);
    equal(findNode(id).text, text, "undo did not bring the cells back");
    selectAt(point(cell(0, 0)));
    rightClick(cell(0, 0));
    item(ui("删除卡片", "Delete card")).click();
    equal(session.doc.data.nodes.length, 0, "the card was not deleted");
  });

  await scenario("an emptied topic can still be picked, and Escape keeps what was typed in a new one (F-58, F-59)", () => {
    const map = sorterMap();
    map.nodes[0].folio.mm.root.children[0].text = "";
    const { board } = mount(map);
    board.select(["map"]);
    const root = () => findNode("map").folio.mm.root;
    const box = mapTopic("a").getBoundingClientRect();
    const press = { x: box.left + 3, y: box.top + 3 };
    const target = document.elementFromPoint(press.x, press.y);
    check(target === mapTopic("a"), "the press is not on the topic's own padding");
    pointer("pointerdown", press);
    pointer("pointerup", press);
    target.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: press.x, clientY: press.y }));
    equal(mapTopic("a").dataset.active, "true", "an empty topic cannot be picked");
    mapTopic("a").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    const draft = () => active.host.querySelector(".folio-map-topic .folio-card-editor");
    check(draft(), "an empty topic cannot be edited");
    draft().value = "typed";
    key("Escape", {}, draft());
    equal(root().children[0].text, "typed", "Escape dropped what was typed in a topic");
    const count = root().children.length;
    mapTopic("a").focus();
    key("Enter", {}, mapTopic("a"));
    equal(root().children.length, count + 1, "no topic was added");
    draft().value = "kept";
    draft().dispatchEvent(new Event("input", { bubbles: true }));
    key("Escape", {}, draft());
    check(!draft() && root().children.some(child => child.text === "kept"), "Escape dropped what was typed in a new topic");
    key("Enter", {}, mapTopic("a"));
    draft().value = "";
    key("Escape", {}, draft());
    check(root().children.some(child => child.text === ui("新主题", "New topic")), "an unused new topic lost its placeholder");
  });

  await scenario("Escape keeps what was typed in a card, as one undo step, but not half a path", () => {
    const { board, session } = mount({ nodes: [
      note("n", 0, 0, "before"), note("t", 300, 0, "before", { folio: { kind: "text" } }), note("s", 600, 0, "before", { folio: { kind: "sticky" } }),
      { id: "g", type: "group", x: 0, y: 300, width: 300, height: 200, label: "before" },
      { id: "l", type: "link", x: 400, y: 300, width: 300, height: 120, url: "https://example.com/" },
      note("k", 800, 300, "## before\n- [ ] item", { width: 420, height: 240, folio: { kind: "kanban" } }),
    ], edges: [] });
    const editor = (id) => frame(id).querySelector(".folio-card-editor");
    for (const [id, field] of [["n", "text"], ["t", "text"], ["s", "text"], ["g", "label"]]) {
      board.select([id]);
      const source = session.doc.source;
      board.items.get(id).ctrl.edit();
      editor(id).value = "after";
      key("Escape", {}, editor(id));
      check(!editor(id), "Escape did not end the edit of " + id);
      equal(findNode(id)[field], "after", "Escape dropped the text of " + id);
      board.history(false);
      equal(session.doc.source, source, "undo did not take back the edit of " + id);
    }
    board.select(["l"]);
    board.items.get("l").ctrl.edit();
    editor("l").value = "https://exam";
    key("Escape", {}, editor("l"));
    equal(findNode("l").url, "https://example.com/", "Escape saved half an address");
    board.select(["k"]);
    frame("k").querySelector(".folio-kb-title").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    const title = frame("k").querySelector(".folio-kb-title-input");
    title.value = "after";
    key("Escape", {}, title);
    check(findNode("k").text.startsWith("## after"), "Escape dropped the title of a kanban column");
  });

  await scenario("a card fitted to its text keeps no blank under it with snapping on", async () => {
    const long = "这是一整段没有换行的文字，用来检查适应内容大小之后的高度。".repeat(4);
    const { board } = mount({ nodes: [note("n", 0, 10, long, { width: 580, height: 300 })], edges: [] });
    board.prefs.snap = true;
    const blank = () => {
      const body = frame("n").querySelector(".folio-card-body"), range = document.createRange();
      range.selectNodeContents(body);
      return (frame("n").getBoundingClientRect().bottom - range.getBoundingClientRect().bottom) / board.camera.z;
    };
    for (const width of [580, 400, 300, 220]) {
      board.patch("n", { width, height: 300 });
      await new Promise(done => setTimeout(done, 20));
      board.fitSelectedToContent(["n"]);
      check(blank() >= 8 && blank() <= 18, "a blank of " + blank() + " under the text at " + width);
    }
    const { height } = findNode("n");
    board.select(["n"]);
    const from = point(frame("n")), to = { x: from.x + 65, y: from.y + 47 };
    pointer("pointerdown", from);
    pointer("pointermove", to);
    pointer("pointerup", to);
    equal([findNode("n").x % 20, findNode("n").y % 20, findNode("n").height], [0, 0, height], "dragging the card put a blank under its text");
  });

  await scenario("text stands midway up its box, whatever look it is given (F-71)", async () => {
    const { board } = mount({ nodes: [note("t", 0, 0, "无框文字", { width: 296, height: 80, folio: { kind: "text", markdown: true, border: "dashed" } }),
      note("n", 400, 0, "卡片", { width: 296, height: 80 })], edges: [] });
    await new Promise(done => setTimeout(done, 20));
    const off = (id) => {
      const range = document.createRange();
      range.selectNodeContents(frame(id).querySelector(".folio-card-body"));
      const text = range.getBoundingClientRect(), box = frame(id).getBoundingClientRect();
      return ((text.top - box.top) - (box.bottom - text.bottom)) / board.camera.z;
    };
    check(Math.abs(off("t")) <= 1, "the text is " + off("t") + " off the middle");
    check(Math.abs(off("n")) <= 1, "a card's text is " + off("n") + " off the middle");
    // More text than fits starts at the top, so its first line can be read (F-71).
    board.patch("n", { text: Array.from({ length: 12 }, (_, i) => "line " + i).join("\n") }, { redraw: true });
    await new Promise(done => setTimeout(done, 20));
    const body = frame("n").querySelector(".folio-card-body"), range = document.createRange();
    range.selectNodeContents(body);
    check(range.getBoundingClientRect().top >= body.getBoundingClientRect().top - 1, "long text runs out over the top of its card");
    board.patch("t", { folio: { ...findNode("t").folio, kind: "note", inset: "text" } }, { redraw: true });
    await new Promise(done => setTimeout(done, 20));
    check(Math.abs(off("t")) <= 1, "the text moved with its look: " + off("t"));
  });

  await scenario("changing a text's look moves neither its text nor its border (F-60)", () => {
    const { board } = mount({ nodes: [
      { id: "col", type: "group", x: 0, y: 0, width: 300, height: 240, label: "C", folio: { kind: "column" } },
      note("in", 12, 56, "inside", { width: 276, height: 46, folio: { kind: "text", border: "solid" } }),
      note("out", 400, 0, "outside"),
    ], edges: [] });
    for (const [id, names] of [["in", [ui("卡片", "Card"), ui("无框文字", "Text")]], ["out", [ui("无框文字", "Text"), ui("卡片", "Card")]]]) {
      board.select([id]);
      const place = () => {
        const body = frame(id).querySelector(".folio-card-body"), css = getComputedStyle(body);
        return [css.paddingLeft, css.paddingTop, findNode(id).y, findNode(id).height, findNode(id).folio.border ?? null];
      };
      const before = place();
      for (const name of names) {
        active.host.querySelector(`.fc-context-tools [aria-label="${ui("边框", "Border")}"]`).click();
        const choice = [...document.querySelectorAll(".folio-card-popover button")].find(b => b.getAttribute("aria-label") === name || b.textContent.trim() === name);
        check(choice, "no look called " + name + ": " + [...document.querySelectorAll(".folio-card-popover button")].map(b => b.getAttribute("aria-label") || b.textContent).join());
        choice.click();
        board.items.get(id).ctrl.closeTools();
        if (name === names[0]) equal(place().slice(0, 4), before.slice(0, 4), "the text of " + id + " moved with its look");
        if (id === "in" && name === names[0]) equal(findNode(id).folio.border, "solid", "the border set by hand was dropped");
      }
      equal(place(), before, "going back moved the text of " + id + " or changed its border");
      check(!("inset" in findNode(id).folio), "a card back in its own look still keeps an inset");
    }
  });

  await scenario("a drawing is split into cards for its strokes, or gives up the picked one", () => {
    const stroke = (y) => ({ c: "currentColor", s: 4, p: [10, y, 0, 60, y, 0, 110, y, 0] });
    const sketch = (id, x, strokes) => ({ id, type: "text", x, y: 0, width: 240, height: 200, text: "<svg/>", color: "3", folio: { kind: "drawing", vw: 120, vh: 100, strokes } });
    const { board, session } = mount({ nodes: [sketch("d", 0, [stroke(20), stroke(50), stroke(80)]), note("n", 400, 0, "n"), { ...sketch("one", 0, [stroke(20)]), y: 400 }],
      edges: [{ id: "e", fromNode: "d", toNode: "n" }] });
    const tool = (name) => active.host.querySelector(`.fc-context-tools [aria-label="${name}"]`);
    const all = ui("拆分为单独笔迹", "Split into separate strokes"), off = ui("拆出选中的笔迹", "Split off the picked stroke");
    const source = session.doc.source;
    const middle = (id) => { const r = frame(id).querySelector("svg path").getBoundingClientRect(); return Math.round(r.top + r.height / 2); };
    const drawings = () => session.doc.data.nodes.filter(n => n.folio.kind === "drawing" && n.id !== "one");
    const rows = [...frame("d").querySelectorAll("svg path")].map(p => { const r = p.getBoundingClientRect(); return Math.round(r.top + r.height / 2); });
    board.select(["one"]);
    check(!tool(all), "a drawing of one stroke can be split");
    board.select(["d"]);
    tool(all).click();
    equal(drawings().map(n => [n.folio.strokes.length, n.color]), [[1, "3"], [1, "3"], [1, "3"]], "the strokes are not cards of their own");
    equal(drawings().map(n => middle(n.id)), rows, "a stroke moved");
    equal(selectedIds(), [], "the parts are still picked together");
    equal(notices.splice(0), [ui("已拆分为 3 张笔迹卡", "Split into 3 drawings")], "the split was not reported");
    equal(session.doc.data.edges[0].fromNode, "d", "the line lost its drawing");
    board.history(false);
    equal(session.doc.source, source, "undo did not put the drawing together");
    board.select(["d"]);
    const at = svgPoint(frame("d").querySelector("svg"), 60, 50);
    selectAt(at).dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: at.x, clientY: at.y }));
    check(tool(off) && !tool(all), "the tool does not follow the picked stroke");
    rightClick(frame("d"), at);
    [...document.querySelectorAll(".fc-context-menu button")].find(b => b.textContent.includes(off)).click();
    equal(drawings().map(n => n.folio.strokes.length), [2, 1], "the picked stroke did not come off");
    const [, taken] = drawings();
    equal([selectedIds(), middle(taken.id)], [[taken.id], rows[1]], "the stroke taken off is not picked, or moved");
  });

  await scenario("picked drawings merge into one card and come apart again", () => {
    const sketch = (id, x, y) => ({ id, type: "text", x, y, width: 120, height: 40, text: "<svg/>", folio: { kind: "drawing", vw: 120, vh: 40, strokes: [{ c: "currentColor", s: 4, p: [10, 20, 0, 60, 20, 0, 110, 20, 0] }] } });
    const { board, session } = mount({ nodes: [sketch("a", 0, 0), note("n", 400, 0, "n"), sketch("b", 30, 100), sketch("c", 0, 200),
      { ...group("box", 400, 200, 260, 160, "Box"), folio: { kind: "column" } }, { ...sketch("in", 412, 256), width: 236 }],
    edges: [{ id: "e", fromNode: "n", toNode: "b" }, { id: "between", fromNode: "a", toNode: "c" }] });
    const label = ui("合并为一张笔迹卡", "Merge into one drawing");
    const tool = () => active.host.querySelector(`.fc-context-tools [aria-label="${label}"]`);
    const tops = () => [...active.host.querySelectorAll(".fc-frame svg path[data-stroke]")].map(p => Math.round(p.getBoundingClientRect().top)).sort((x, y) => x - y);
    const source = session.doc.source, before = tops();
    for (const ids of [["a"], ["a", "n"], ["a", "in"]]) {
      board.select(ids);
      check(!tool(), ids + " can be merged");
    }
    board.select(["a", "b", "c"]);
    check(tool(), "drawings picked together cannot be merged");
    rightClick(frame("a"));
    [...document.querySelectorAll(".fc-context-menu button")].find(b => b.textContent.includes(label)).click();
    equal(session.doc.data.nodes.map(n => n.id), ["n", "a", "box", "in"], "the drawings are not one card, as high as the topmost");
    equal([findNode("a").folio.strokes.length, selectedIds(), tops()], [3, ["a"], before], "a stroke was lost or moved, or the card is not picked");
    equal(session.doc.data.edges, [{ id: "e", fromNode: "n", toNode: "a" }], "the lines did not follow");
    board.history(false);
    equal(session.doc.source, source, "undo did not bring the drawings back");
    board.select(["a", "b", "c"]);
    tool().click();
    active.host.querySelector(`.fc-context-tools [aria-label="${ui("拆分为单独笔迹", "Split into separate strokes")}"]`).click();
    notices.splice(0);
    equal([session.doc.data.nodes.filter(n => n.folio?.kind === "drawing").length, tops()], [4, before], "the merged card did not come apart");
  });

  await scenario("strokes already drawn take another pen, width and colour (F-57)", () => {
    const stroke = (y, extra = {}) => ({ c: "currentColor", s: 4, p: [10, y, 0, 60, y, 0, 110, y, 0], ...extra });
    const { board, session } = mount({ nodes: [{ id: "d", type: "text", x: 0, y: 0, width: 240, height: 160, text: "<svg/>",
      folio: { kind: "drawing", vw: 120, vh: 80, strokes: [stroke(20), stroke(60, { future: 1 })] } }], edges: [] });
    const strokes = () => findNode("d").folio.strokes;
    board.select(["d"]);
    const at = svgPoint(frame("d").querySelector("svg"), 60, 60);
    const target = selectAt(at);
    target.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: at.x, clientY: at.y }));
    equal(frame("d").querySelectorAll(".is-picked[data-stroke]").length, 1, "a click did not pick the stroke");
    const open = () => active.host.querySelector(`.fc-context-tools [aria-label="${ui("笔迹样式", "Stroke style")}"]`).click();
    const choose = (field, value) => document.querySelector(`.folio-card-popover [data-appearance-field="${field}"] [data-value="${value}"]`).click();
    open();
    choose("strokePen", true);
    equal(strokes().map(s => [s.s, Boolean(s.h), s.future ?? null]), [[4, false, null], [12, true, 1]], "the picked stroke did not become a highlighter's");
    check(findNode("d").text.includes('stroke-opacity="0.42"'), "the stored picture was not redrawn");
    choose("strokeWidth", 16);
    equal(strokes()[1].s, 24, "the width did not follow the drawing's scale");
    const shown = findNode("d");
    check(Math.abs(shown.width / shown.folio.vw - 2) < .01 && Math.abs(shown.height / shown.folio.vh - 2) < .01, "the drawing's scale changed");
    board.items.get("d").ctrl.closeTools();
    // With no stroke picked the panel changes them all.
    board.select([]);
    board.select(["d"]);
    open();
    choose("strokePen", false);
    choose("strokeWidth", 2);
    equal(strokes().map(s => [s.s, Boolean(s.h)]), [[1, false], [1, false]], "the whole drawing did not change");
    const steps = session.doc.undoStack.length;
    equal(steps, 4, "each change is not one undo step");
    for (let i = 0; i < steps; i++) board.history(false);
    equal(strokes().map(s => s.s), [4, 4], "undo did not bring the strokes back");
  });

  await scenario("a topic is as wide as its text, up to a width where it wraps, also while typing", async () => {
    // A board can open before the plugin's stylesheet is there.
    const sheets = [...document.styleSheets];
    for (const sheet of sheets) sheet.disabled = true;
    const early = sorterMap();
    early.nodes[0].folio.mm.root.children[0].text = "早";
    mount(early);
    for (const sheet of sheets) sheet.disabled = false;
    check(mapTopic("a").offsetWidth < 52, "a topic measured without the stylesheet is " + mapTopic("a").offsetWidth);
    mount(sorterMap());
    active.board.select(["map"]);
    const width = id => mapTopic(id).offsetWidth;
    active.board.items.get("map").ctrl.focusMarqueeTopic("b");
    pressTopic("b");
    mapTopic("b").querySelector(".folio-map-topic-text").dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    const input = mapTopic("b").querySelector(".folio-card-editor"), before = mapTopic("c").offsetTop;
    // The size follows within the input event: no frame shows the text wrapped in the old one.
    const type = (value) => {
      input.value = value;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      return [width("b"), mapTopic("b").offsetHeight];
    };
    const [one, line] = type("字");
    check(one >= 40 && one < 52, "one character takes " + one);
    const [more] = type("一二三四五六七八");
    check(more > one, "the topic does not widen while typing");
    const [broken, two] = type("一二三四\n");
    check(broken < more && two > line, "a line begun with ⇧↵ takes no room");
    const [most, tall] = type("很长的内容".repeat(20)), [same, taller] = type("很长的内容".repeat(30));
    check(most === same && most < 380 && taller > tall, "long text does not wrap at one width: " + [most, same]);
    check(mapTopic("c").offsetTop > before, "the topics below do not make room");
    key("Enter", { metaKey: true }, input);
    equal([width("b"), mapTopic("b").offsetHeight], [same, taller], "the topic changes size when its editor closes");
    const text = mapTopic("b").querySelector(".folio-map-topic-text");
    check(text.scrollHeight <= text.clientHeight + 1, "the last line is cut off");
  });

  await scenario("topics are sorted by dragging, with a see-through preview, and with ⌥↑/↓ (D-07)", () => {
    mount(sorterMap());
    const { board, host } = active;
    board.select(["map"]);
    pressTopic("c");
    const a = mapTopic("a").getBoundingClientRect(), start = point(mapTopic("c"));
    const end = { x: a.left + a.width / 2, y: a.top + 2 };
    pointer("pointerdown", start);
    pointer("pointermove", end);
    check(mapTopic("c").classList.contains("is-drop-preview") && mapTopic("a").style.translate, "no preview of the new order");
    equal(document.querySelector(".folio-topic-ghost").dataset.label, ui("排到这里 · ", "Place here · "), "the drag does not say what it will do");
    pointer("pointerup", end);
    equal(topLevel(), "cab", "the topic was not put first");
    check(!host.querySelector(".is-drop-preview") && !document.querySelector(".folio-topic-ghost"), "the preview stayed after the drop");
    board.history(false);
    equal(topLevel(), "abc", "sorting is not one undo step");
    // Straight along its siblings a topic is only ever sorted; pulled outwards it goes into the one beside it.
    pressTopic("c");
    const from = point(mapTopic("c")), over = point(mapTopic("b"));
    const label = () => document.querySelector(".folio-topic-ghost").dataset.label || "";
    const seen = new Set();
    pointer("pointerdown", from);
    for (let y = from.y; y > a.top - 40; y -= 3) {
      pointer("pointermove", { x: from.x, y });
      if (document.querySelector(".folio-topic-ghost")) seen.add(document.querySelector(".folio-topic-ghost").dataset.mode + label());
    }
    equal([...seen], ["stay", "attach" + ui("排到这里 · ", "Place here · ")], "sorting turned into something else on the way up");
    pointer("pointermove", { x: from.x + 45, y: over.y });
    check(mapTopic("b").classList.contains("is-reparent-target") && mapTopic("c").classList.contains("is-drop-preview"), "pulling outwards does not go into the topic beside it");
    pointer("pointerup", { x: from.x + 45, y: over.y });
    equal([topLevel(), findNode("map").folio.mm.root.children[1].children.map(topic => topic.id).join()], ["ab", "c"], "the topic did not go into the one beside it");
    board.history(false);
    // Just outside the card nothing is split off.
    pressTopic("c");
    const card = frame("map").getBoundingClientRect(), beside = { x: card.right + 30, y: from.y };
    pointer("pointerdown", from);
    pointer("pointermove", beside);
    equal(document.querySelector(".folio-topic-ghost").dataset.mode, "stay", "a step out of the card splits the topic off");
    pointer("pointerup", beside);
    equal([topLevel(), board.nodes.length], ["abc", 1], "a drop beside the card changed the map");
    pressTopic("a");
    key("ArrowDown", { altKey: true }, document.activeElement);
    equal([topLevel(), document.activeElement.dataset.topicId], ["bac", "a"], "⌥↓ did not move the topic");
    key("ArrowUp", { altKey: true }, document.activeElement);
    key("ArrowUp", { altKey: true }, document.activeElement);
    equal(topLevel(), "abc", "⌥↑ did not stop at the first place");
  });

  await scenario("picked topics join into another; the lines follow deletes, folds and splits (D-06)", () => {
    mount(sorterMap());
    const { board, session } = active;
    board.select(["map"]);
    pressTopic("a");
    pressTopic("b", { shiftKey: true });
    const open = () => {
      hostBar("single").querySelector(`[aria-label="${ui("主题操作", "Topic actions")}"]`).click();
      [...document.querySelectorAll(".folio-topic-commands button")].find(b => b.textContent === ui("汇入到…", "Join into…")).click();
    };
    open();
    check(document.querySelector(".folio-topic-ghost"), "nothing tells to pick a topic");
    key("Escape");
    check(!document.querySelector(".folio-topic-ghost") && !session.doc.data.edges.length, "Escape did not call it off");
    open();
    mapTopic("c").querySelector(".folio-map-topic-text").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0 }));
    const ends = () => session.doc.data.edges.map(edge => edge.folio.fromTopic + edge.folio.toTopic).join();
    equal([ends(), session.doc.undoStack.length], ["ac,bc", 1], "the topics did not join in one step");
    const drawn = [...board.edgeLayer.querySelectorAll("[data-edge-id]")];
    const branches = [...active.host.querySelectorAll(".folio-mindmap-branches path")].map(path => path.getAttribute("stroke"));
    equal([drawn.map(g => g.firstChild.getAttribute("stroke")), drawn.filter(g => g.querySelector(".fc-edge-head")).length], [branches.slice(0, 2), 0], "joined lines do not look like the map's branches");
    const tips = drawn.map(g => g.firstChild.getAttribute("d").trim().split(/[ ,]+/).slice(-2).join());
    equal(tips[0], tips[1], "joined lines do not meet at one point");
    pressTopic("b");
    key("Delete", {}, document.activeElement);
    equal(ends(), "ac", "a line outlived its topic");
    board.history(false);
    equal(ends(), "ac,bc", "undo did not bring the line back");
  });

  await scenario("a topic others join stands midway between them, in every direction and as lines come and go (D-06)", () => {
    const leaf = (id, ...children) => ({ id, text: id, children });
    const root = leaf("r", leaf("a", leaf("a1", leaf("x"), leaf("y"))), leaf("b"), leaf("c"));
    const join = (id, from, to, node = "map") => ({ id, fromNode: node, toNode: node, toEnd: "none", folio: { fromFloat: true, fromTopic: from, toFloat: true, toTopic: to } });
    const map = (layout) => ({ id: "map", type: "text", text: "r", x: 0, y: 0, width: 420, height: 300, folio: { kind: "mindmap", ox: 60, oy: 150, mm: { layout, theme: "classic", root } } });
    const show = (data) => {
      active?.board.destroy();
      document.getElementById("fixture").replaceChildren();
      return mount(data);
    };
    const middle = (id, axis) => { const r = mapTopic(id).getBoundingClientRect(); return axis === "x" ? r.x + r.width / 2 : r.y + r.height / 2; };
    const off = (axis) => Math.abs(middle("a1", axis) - (middle("a", axis) + middle("b", axis)) / 2);
    for (const [layout, axis] of [["right", "y"], ["left", "y"], ["down", "x"], ["up", "x"], ["timeline", "x"]]) {
      const { session } = show({ nodes: [map(layout)], edges: [join("e", "b", "a1")] });
      const source = session.doc.source;
      check(off(axis) < 1, layout + ": the joined topic is not midway, off by " + off(axis));
      equal(session.doc.source, source, layout + ": opening the map wrote to the file");
    }
    // Lines go around the topics on their way, and still meet the topic at the same point.
    for (const [layout, from] of [["both", "b"], ["both", "b2"], ["list", "b"], ["list", "c"], ["timeline", "c"], ["right", "c"], ["down", "c"]]) for (const line of ["curve", "elbow", "rounded", "straight", "arc", "brace"]) {
      const node = map(layout);
      node.folio.mm = { ...node.folio.mm, line, root: leaf("r", leaf("a", leaf("a1", leaf("x"), leaf("a wide topic of its own"))), leaf("b", leaf("b1"), leaf("b2")), leaf("c", leaf("c1")), leaf("d")) };
      const { board } = show({ nodes: [node], edges: [join("e", from, "a1")] });
      const drawn = board.edgeLayer.querySelector('[data-edge-id="e"]').firstChild;
      const boxes = [...frame("map").querySelectorAll("[data-topic-id]")].map(el => el.dataset.topicId).filter(id => id !== from && id !== "a1").map(id => ({ id, ...board.topicRect(board.nodes[0], id) }));
      // The branch from its own parent is drawn in the card; it keeps clear too (the second of the map's branches).
      const shift = { x: board.nodes[0].x, y: board.nodes[0].y }, own = frame("map").querySelectorAll(".folio-mindmap-branches path")[1];
      const hit = new Set();
      for (const [path, dx, dy] of [[drawn, 0, 0], ...(layout === "list" ? [] : [[own, shift.x, shift.y]])]) {
        const length = path.getTotalLength();
        for (let i = 0; i <= 400; i++) {
          const point = path.getPointAtLength(length * i / 400), p = { x: point.x + dx, y: point.y + dy };
          for (const box of boxes) if (box.id !== "a" || path === drawn) if (p.x > box.x + 1 && p.x < box.x + box.width - 1 && p.y > box.y + 1 && p.y < box.y + box.height - 1) hit.add(box.id);
        }
      }
      equal([...hit], [], [layout, line, from].join(" ") + ": the line runs over topics");
    }
    // At the end of a timeline: from above and below, never over the axis.
    {
      const node = map("timeline");
      node.folio.mm.root = leaf("r", leaf("j", leaf("x"), leaf("y")), leaf("a", leaf("a1"), leaf("a2"), leaf("a3")), leaf("b"), leaf("c", leaf("c1")), leaf("d"));
      const { board } = show({ nodes: [node], edges: ["a", "b", "d", "a2"].map(from => join(from, from, "j")) });
      const box = id => board.topicRect(board.nodes[0], id), end = box("j"), axis = end.y + end.height / 2;
      check(["r", "a", "b", "c", "d", "a3"].every(id => box(id).x + box(id).width < end.x), "the joined topic is not at the end of the timeline");
      check(["x", "y"].every(id => box(id).x > end.x + end.width), "its own topics do not grow on from it");
      for (const from of ["a", "b", "d", "a2"]) {
        const path = board.edgeLayer.querySelector('[data-edge-id="' + from + '"]').firstChild, length = path.getTotalLength();
        const points = Array.from({ length: 401 }, (_, i) => path.getPointAtLength(length * i / 400));
        const side = Math.sign(box(from).y + box(from).height / 2 - axis);
        check(points.every(p => (p.y - axis) * side > 0), from + ": the line crosses the axis");
        const over = ["a", "b", "c", "d", "a1", "a2", "a3", "c1", "x", "y"].filter(id => id !== from && points.some(p => p.x > box(id).x + 1 && p.x < box(id).x + box(id).width - 1 && p.y > box(id).y + 1 && p.y < box(id).y + box(id).height - 1));
        equal(over, [], from + ": the line runs over topics");
      }
    }
    // The card follows the lines in the same step, and undo brings both back.
    const { board, session } = show({ nodes: [map("right")], edges: [] });
    check(off("y") > 5, "the topic was midway before anything joined it");
    const before = session.doc.source;
    board.commit(d => { d.edges.push(join("e", "b", "a1")); });
    check(off("y") < 1, "a new line did not move the topic");
    equal(session.doc.undoStack.length, 1, "joining took more than one step");
    const card = frame("map").getBoundingClientRect();
    for (const topic of frame("map").querySelectorAll("[data-topic-id]")) {
      const r = topic.getBoundingClientRect();
      check(r.left >= card.left && r.right <= card.right && r.top >= card.top && r.bottom <= card.bottom, topic.dataset.topicId + " is outside the card");
    }
    board.commit(d => { d.edges = []; });
    check(off("y") > 5, "the topic stayed midway after its line went");
    board.history(false);
    check(off("y") < 1, "undo of the deletion did not move it back");
    board.history(false);
    check(off("y") > 5 && session.doc.source === before, "undo did not restore the file");
    // A line with an arrowhead is a note on the map, not a join.
    show({ nodes: [map("right")], edges: [{ ...join("e", "b", "a1"), toEnd: "arrow" }] });
    check(off("y") > 5, "an arrow moved the topic");
    // Joins of both maps outlive a merge.
    const other = { ...map("right"), id: "other", x: 900, folio: { kind: "mindmap", ox: 60, oy: 150, mm: { layout: "right", theme: "classic", root: leaf("s", leaf("p", leaf("p1")), leaf("q")) } } };
    const merged = show({ nodes: [map("right"), other], edges: [join("e", "b", "a1"), join("f", "q", "p1", "other")] });
    check(merged.board.mergeMap("other", mapTopic("c")), "the map did not merge");
    equal(merged.session.doc.data.edges.map(edge => edge.fromNode + edge.folio.fromTopic + edge.folio.toTopic).join(), "mapba1,mapqp1", "a merge lost joins");
  });

  await scenario("spreadsheet cells paste into a note as one table with their first row as the header", () => {
    const { sheetMarkdown, pasteSheet } = window.folioModules.sheetPaste;
    // As Excel writes it: a column list, line breaks between tags and no header cells.
    const sheet = rows => '<html xmlns:x="urn:schemas-microsoft-com:office:excel"><head><style>\x3c!--td{color:red}--></style></head><body>\r\n'
      + '<table border=0 width=174>\r\n<!--StartFragment-->\r\n <col width=87 span=2>\r\n'
      + rows.map(row => " <tr height=21>\r\n" + row.map(cell => "  " + (cell.startsWith("<td") ? cell : "<td class=xl65>" + cell) + "</td>\r\n").join("") + " </tr>\r\n").join("")
      + "<!--EndFragment-->\r\n</table>\r\n</body></html>";
    const plain = sheet([["Name", "Qty"], ["Apple", "1"], ["Pear", "2"]]);
    const table = "| Name | Qty |\n| --- | --- |\n| Apple | 1 |\n| Pear | 2 |";
    equal(sheetMarkdown(plain), table, "plain cells");
    equal(sheetMarkdown(sheet([["A", "<td align=right>B"], ["", "&nbsp;"], ["x|y", "one<br>\r\n    two"], ["long\r\n  text", '<a href="https://example.test">link</a> <b>bold</b>'], ["", ""]])),
      "| A | B |\n| --- | --: |\n|  |  |\n| x\\|y | one<br>two |\n| long text | [link](https://example.test) **bold** |", "cell content");
    equal(sheetMarkdown(sheet([["<td colspan=2>Title", "C"], ["<td rowspan=2>m", "1", "2"], ["3", "4"]])),
      "| Title |  | C |\n| --- | --- | --- |\n| m | 1 | 2 |\n|  | 3 | 4 |", "merged cells moved their neighbours");
    for (const [html, reason] of [
      [sheet([["one"]]), "a single cell"], ["<p>text</p>", "no table"], ["<p>Intro</p>" + plain, "text around the table"],
      ["<table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table>", "a marked header"],
      [sheet([["a", "<img src=x>"], ["b", "c"]]), "a picture"], [sheet([["", ""], ["", ""]]), "empty cells"],
    ]) equal(sheetMarkdown(html), null, reason + " was taken from Obsidian");

    const paste = (text, data, { target = document.body, ranges = 1 } = {}) => {
      const start = text.indexOf("^"), end = text.lastIndexOf("^");
      const doc = text.replaceAll("^", ""), stop = end > start ? end - 1 : start;
      const at = offset => { const lines = doc.slice(0, offset).split("\n"); return { line: lines.length - 1, ch: lines.at(-1).length }; };
      let result = doc;
      const editor = {
        listSelections: () => Array(ranges).fill({}), getCursor: side => at(side === "from" ? start : stop),
        lastLine: () => doc.split("\n").length - 1, getLine: line => doc.split("\n")[line],
        replaceSelection: value => { result = doc.slice(0, start) + value + doc.slice(stop); },
      };
      const clipboardData = new DataTransfer();
      for (const [type, value] of Object.entries(data)) clipboardData.setData(type, value);
      const event = new ClipboardEvent("paste", { clipboardData, cancelable: true });
      Object.defineProperty(event, "target", { value: target });
      pasteSheet(event, editor);
      equal(event.defaultPrevented, result !== doc, "the event and the note disagree");
      return result;
    };
    const html = { "text/html": plain, "text/plain": "Name\tQty" };
    equal(paste("^", html), table, "an empty note");
    equal(paste("a\n^\nb", html), "a\n\n" + table + "\n\nb", "lines around the table joined it");
    equal(paste("a\n\n^\n\nb", html), "a\n\n" + table + "\n\nb", "blank lines were doubled");
    equal(paste("ab^old^cd", html), "ab\n\n" + table + "\n\ncd", "a selection inside a line");
    equal(paste("^", { "text/plain": "Name\tQty" }), "", "pasting without formatting was changed");
    equal(paste("^", { ...html, "text/markdown": "x" }), "", "text copied in Obsidian was changed");
    equal(paste("^", html, { ranges: 2 }), "", "several cursors");
    const widget = document.createElement("div");
    widget.className = "cm-table-widget";
    equal(paste("^", html, { target: widget.createDiv() }), "", "the table cell being edited lost its paste");
  });

  await scenario("the Excel fix is a switch on the advanced settings page", () => {
    const { FolioSettingTab } = window.folioModules.settings;
    const { t } = window.folioModules.i18n;
    const settings = { language, sheetPaste: false };
    const tab = new FolioSettingTab({}, { manifest: { name: "Folio" }, settings, setPreference(key, value) { settings[key] = value; } });
    const group = tab.getSettingDefinitions().find(g => g.items.some(item => item.name === t("settings.sheetPaste")));
    equal(group.cls, "fc-page-advanced", "the switch is on another page");
    let shown, change;
    const toggle = { setValue(value) { shown = value; return toggle; }, onChange(run) { change = run; return toggle; } };
    group.items[0].render({ addToggle: build => build(toggle) });
    equal(shown, false, "the switch starts on");
    change(true);
    equal(settings.sheetPaste, true, "the switch did not store its value");
    const pane = document.body.appendChild(tab.containerEl);
    try {
      pane.className = "fc-settings";
      const row = pane.createDiv({ cls: group.cls });
      for (const page of ["general", "advanced"]) {
        pane.dataset.page = page;
        equal(getComputedStyle(row).display === "none", page !== "advanced", "the page shows with " + page);
      }
    } finally { pane.remove(); }
  });

  if (language === "en") await scenario("English cards, menus and panels have no Chinese UI strings", () => {
    // Synthetic English-only content makes every unexpected Chinese string a failure.
    const { board, host, stage } = mount({ nodes: [], edges: [] });
    const scan = (name) => {
      const values = [];
      for (const root of document.body.children) {
        if (root.matches("script,style,#result")) continue;
        values.push(root.textContent);
        for (const el of [root, ...root.querySelectorAll("*")])
          for (const attr of ["aria-label", "title", "placeholder", "data-label", "data-placeholder"])
            if (el.hasAttribute(attr)) values.push(el.getAttribute(attr));
      }
      const bad = values.find(value => /[\u3400-\u9fff\uf900-\ufaff]/u.test(value));
      check(!bad, name + ": " + bad);
    };
    for (const kind of ["note", "text", "sticky", "callout", "checklist", "table", "mindmap", "kanban",
      "calendar", "column", "group", "swatch", { type: "file", file: "Note.md" }, { type: "link", url: "https://example.com" },
      { type: "text", text: "", folio: { kind: "drawing", strokes: [] } }]) {
      const id = board.add(kind, { x: board.nodes.length * 1100, y: 0 });
      check(frame(id).querySelector(".folio-card"), "missing card " + JSON.stringify(kind));
      scan(JSON.stringify(kind));
      for (const button of [...board.contextToolbar.querySelectorAll('button[aria-haspopup]')]) {
        if (!button.isConnected || button.disabled) continue;
        button.click();
        scan(button.getAttribute("aria-label"));
        board.closeToolMenus();
      }
      frame(id).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
      check(host.querySelector(".fc-tool-popover"), "missing context menu");
      scan("card menu");
      board.closeToolMenus();
    }
    board.select([]);
    stage.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    scan("canvas menu");
    board.closeToolMenus();
    for (const title of ["More", "Background", "Search canvas", "Pen"]) {
      toolbar(title);
      scan(title);
      key("Escape");
    }
    check(board.nodes.some(n => n.folio?.title === "Calendar"), "missing English calendar title");
    check(board.nodes.some(n => n.text?.includes("## To do")), "missing English kanban");
    check(board.nodes.some(n => n.text?.includes("Column 1")), "missing English table");
    check(board.nodes.some(n => n.folio?.mm?.root.text === "Central topic"), "missing English root topic");
  });

  if (notices.length) errors.push("Unexpected Obsidian notices: " + notices.join(" | "));
  result.textContent = JSON.stringify({ passed, errors });
}

const modules = bundleSources({ settings: "./plugin/settings.ts", sheetPaste: "./plugin/sheet-paste.ts", tooltip: "./ui/tooltip.ts", cardSettings: "./plugin/card-settings.ts", toolSettings: "./plugin/tool-settings.ts", i18n: "./i18n/index.ts", board: "./board/board.ts", links: "./board/links.ts", view: "./plugin/canvas-view.ts", session: "./core/session.ts", table: "./cards/table/model.ts" });
const css = ["board", "cards", "table"].map(name => fs.readFileSync(path.join(root, "src", name + ".css"), "utf8")).join("\n");
const html = '<!doctype html><meta charset="utf-8"><style>' + css + `
:root { --background-primary: #fff; --background-secondary: #f4f4f4; --background-modifier-border: #bec1cb;
  --text-normal: #202020; --text-muted: #444; --text-faint: #666; --interactive-accent: #5c51ac; }
body { margin: 0; font-family: system-ui; }
#fixture { width: 1050px; height: 660px; }
.fixture-menu { position: fixed; inset: 60px auto auto 8px; z-index: 9999; background: white; }
</style><div id="fixture" class="fc-view"></div><pre id="result"></pre><script>
(${installDomHelpers.toString()})();
window.obsidianShim = (${shimObsidian.toString()})();
${modules}
window.folioRequire = (name) => name === "obsidian" ? window.obsidianShim : window.folioModules[name.replace("./", "")];
(${exerciseBoard.toString()})();
</script>`;
for (const language of process.argv.includes("--both") ? ["zh", "en"] : [process.argv.includes("--en") ? "en" : "zh"]) {
  runBrowser(html.replace("<!doctype html>", '<!doctype html><html lang="' + language + '">'), "board " + language);
}
