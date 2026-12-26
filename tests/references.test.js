"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { CanvasDocument } = require("../src/core/document.ts");
const { relink } = require("../src/core/references.ts");

const wiki = (contents, id = "wiki", folio) => ({ id, type: "text", text: contents, ...(folio && { folio }) });

test("a renamed file updates exact references and keeps headings, aliases, whitespace and native subpaths", () => {
  const data = {
    nodes: [
      { id: "file", type: "file", file: "Docs/Old.md", subpath: "#^some-block" },
      { id: "combined", type: "file", file: "Docs/Old.md#Topic" },
      { id: "unrelated", type: "file", file: "Backups/Old.md", subpath: "#Other" },
      wiki("![[Docs/Old#Heading|An alias]] and [[ Docs/Old.md #^b | Label ]] and [[Docs/Older]]")
    ]
  };
  assert.equal(relink(data, "Docs/Old.md", "Research/New.md"), true);
  assert.deepEqual(data.nodes.slice(0, 3), [
    { id: "file", type: "file", file: "Research/New.md", subpath: "#^some-block" },
    { id: "combined", type: "file", file: "Research/New.md#Topic" },
    { id: "unrelated", type: "file", file: "Backups/Old.md", subpath: "#Other" }
  ]);
  assert.equal(data.nodes[3].text, "![[Research/New#Heading|An alias]] and [[ Research/New.md #^b | Label ]] and [[Docs/Older]]");
});

test("folder rewriting respects path component boundaries and leaves unknown extension data opaque", () => {
  const payload = { file: "Media.1/cover.png", links: ["[[Media.1/cover.png]]"] };
  const data = {
    folio: payload,
    nodes: [
      { id: "background", type: "group", background: "Media.1/cover.png", folio: payload },
      { id: "unrelated", type: "group", background: "Media.10/cover.png" },
      { id: "file", type: "file", file: "Media.1/chapter/note.md", subpath: "#Section" },
      wiki("[[Media.1/chapter/note]] [[Media.10/chapter/note]]"),
      wiki("[[Media.1/chapter/note]]", "foreign", { kind: "future-widget", settings: payload })
    ]
  };
  assert.equal(relink(data, "Media.1", "Assets/Photos", { folder: true }), true);
  assert.equal(data.nodes[0].background, "Assets/Photos/cover.png");
  assert.equal(data.nodes[1].background, "Media.10/cover.png");
  assert.equal(data.nodes[2].file, "Assets/Photos/chapter/note.md");
  assert.equal(data.nodes[3].text, "[[Assets/Photos/chapter/note]] [[Media.10/chapter/note]]");
  assert.equal(data.nodes[4].text, "[[Media.1/chapter/note]]");
  assert.equal(data.folio, payload);
  assert.equal(data.nodes[0].folio, payload);
  assert.equal(payload.file, "Media.1/cover.png");
  assert.equal(payload.links[0], "[[Media.1/cover.png]]");
});

test("short names require resolution to the previous file and are expanded to an unambiguous full path", () => {
  const original = "[[Old]] [[Old.md#Topic|Label]] [[Short/Old]] [[Unrelated/Old]] [[#This heading]]";
  const data = { nodes: [wiki(original)] };
  assert.equal(relink(data, "Archive/Short/Old.md", "Research/New.md"), false);
  const options = {
    sourcePath: "Boards/Work.canvas",
    resolve(link, source) {
      assert.equal(source, "Boards/Work.canvas");
      return { Old: null, "Old.md": { path: "Archive/Short/Old.md" }, "Short/Old": "Archive/Short/Old.md",
        "Unrelated/Old": "Other/Old.md" }[link];
    }
  };
  assert.equal(relink(data, "Archive/Short/Old.md", "Research/New.md", options), true);
  assert.equal(data.nodes[0].text, "[[Old]] [[Research/New.md#Topic|Label]] [[Research/New]] [[Unrelated/Old]] [[#This heading]]");
});

test("relative links follow file moves and retain their destination when the canvas itself moves", () => {
  const data = { nodes: [wiki("[[./Old#Topic]] [[../General/Other]] [[/Boards/Old]]")] };
  assert.equal(relink(data, "Boards/Old.md", "Notes/New.md", { sourcePath: "Boards/Work.canvas" }), true);
  assert.equal(data.nodes[0].text, "[[../Notes/New#Topic]] [[../General/Other]] [[/Notes/New]]");
  const movedTogether = { nodes: [wiki("[[./Old#Heading]] [[../General/Other#Block]]")] };
  assert.equal(relink(movedTogether, "Boards", "Archive/Boards", {
    folder: true, sourcePath: "Archive/Boards/Work.canvas"
  }), true);
  assert.equal(movedTogether.nodes[0].text, "[[./Old#Heading]] [[../../General/Other#Block]]");
});

test("fences, inline code, suppressed HTML and escaped wiki syntax remain byte-identical", () => {
  const tick = String.fromCharCode(96);
  const w = "[[Docs/Old]]";
  const literal = [
    tick + w + tick,
    tick.repeat(2) + " start\n    " + w + "\n" + w + tick.repeat(2),
    "> " + tick.repeat(3) + "javascript\n> " + w + "\n> " + tick.repeat(3),
    "~".repeat(3) + "\n" + w + "\n" + "~".repeat(4),
    "    " + w,
    "\\\\" + "\\[" + w.slice(1),
    "<code>" + w + "</code>",
    "<pre>\n    " + w + "\n" + w + "\n</pre>",
    '<span data-example="' + w + '">literal</span>',
    "<!-- " + w + " -->",
    "%% " + w + " %%"
  ].join("\r\n\r\n");
  const data = { nodes: [wiki(literal + "\r\n" + w + " | [[Docs/Old\\|alias]]")] };
  assert.equal(relink(data, "Docs/Old.md", "Docs/New.md"), true);
  assert.equal(data.nodes[0].text, literal + "\r\n[[Docs/New]] | [[Docs/New\\|alias]]");
});

test("a file rename does not rewrite a path prefix and no-op edits preserve the original JSON", () => {
  const raw = [
    '{ "nodes": [',
    '  {"id":"txt","type":"text","x":0,"y":0,"width":100,"height":100,"text":"[[Unrelated/Foo]]",',
    '   "folio":{"opaque":900719925474099312345}}',
    '], "edges": [] }'
  ].join("\n");
  const canvas = new CanvasDocument(raw);
  assert.equal(canvas.issue, "");
  assert.equal(canvas.edit(data => relink(data, "Docs/Old.md", "New.md", { folder: false })), false);
  assert.equal(canvas.source, raw);
  const data = { nodes: [ { id: "one", type: "file", file: "Docs/Old.md/not-a-target" } ] };
  assert.equal(relink(data, "Docs/Old.md", "New.md", { folder: false }), false);
});

test("only the Markdown text of a card is relinked; other fields stay as they are", () => {
  const doc = { type: "doc", content: [{ type: "wikilink", attrs: { target: "Docs/Old" } }] };
  const card = wiki("[[Docs/Old]]", "card", { kind: "note", doc });
  assert.equal(relink({ nodes: [card] }, "Docs/Old.md", "Docs/New.md"), true);
  assert.equal(card.text, "[[Docs/New]]");
  assert.equal(doc.content[0].attrs.target, "Docs/Old");
});

test("calendar day images follow file and folder moves without rewriting opaque fields or notes", () => {
  const raw = '{"folio":{"schemaVersion":1},"nodes":[{"id":"c","type":"text","text":"Pics/a.png","x":0,"y":0,"width":10,"height":10,"folio":{"kind":"calendar","days":{"2026-12-14":{"image":"Pics/a.png","extra":9007199254740993},"2026-12-15":{"image":"Pics2/a.png"},"other":{"image":"Pics/a.png"}}}}]}';
  const doc = new CanvasDocument(raw);
  doc.edit(d => relink(d, "Pics", "Media", {folder:true}));
  assert.equal(doc.source, raw.replace('"image":"Pics/a.png"', '"image":"Media/a.png"'));
  doc.edit(d => relink(d, "Media/a.png", "Media/b.png", {folder:false}));
  assert.equal(doc.source, raw.replace('"image":"Pics/a.png"', '"image":"Media/b.png"'));
  assert.equal(relink({nodes:[wiki("", "unknown", {kind:"custom",days:{"2026-12-14":{image:"Pics/a.png"}}})]}, "Pics","Media"), false);
});

test("a link's cover follows file moves", () => {
  const link = { id: "l", type: "link", url: "https://example.test/Pics/a.png", folio: { preview: { url: "https://example.test/Pics/a.png", title: "Pics/a.png", cover: "Pics/a.png" } } };
  assert.equal(relink({ nodes: [link] }, "Pics", "Media", { folder: true }), true);
  assert.deepEqual(link.folio.preview, { url: "https://example.test/Pics/a.png", title: "Pics/a.png", cover: "Media/a.png" });
});
