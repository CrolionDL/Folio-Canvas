const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { CanvasDocument } = require("../src/core/document.ts");
const { FileSession } = require("../src/core/session.ts");
const raw = fs.readFileSync(
  require.resolve("../fixtures/legacy-mixed.canvas"),
  "utf8",
);

test("opening and no-op edit preserve every byte including a foreign large integer and repeated foreign ids", () => {
  const doc = new CanvasDocument(raw);
  assert.equal(doc.issue, "");
  assert.equal(
    doc.edit(() => {}),
    false,
  );
  assert.equal(doc.source, raw);
});
test("a single text edit changes only its literal; undo and redo recover the exact bytes", () => {
  const doc = new CanvasDocument(raw);
  doc.edit((d) => {
    d.nodes[1].text = "已更新";
  });
  const expected = raw.replace(
    JSON.stringify(JSON.parse(raw).nodes[1].text),
    '"已更新"',
  );
  assert.equal(doc.source, expected);
  doc.history();
  assert.equal(doc.source, raw);
  doc.history(true);
  assert.equal(doc.source, expected);
});
test("snapshot amendments survive undo, redo and editor growth while respecting the starting step", () => {
  const doc = new CanvasDocument(raw);
  doc.edit(d => { d.nodes[1].x = 10; });
  const since = doc.position;
  const base = doc.source;
  const amend = label => {
    const apply = d => { d.nodes[0].label = label; };
    doc.edit(apply, { amend: { key: "group", since, apply } });
  };
  doc.edit(d => { d.nodes[1].height = 200; }, { history: false });
  amend("ready");
  doc.edit(d => { d.nodes[1].text = "new"; }, { base });
  doc.history();
  assert.equal(doc.source, base.replace("项目资料", "ready"));
  amend("second");
  amend("latest");
  doc.history();
  assert.equal(doc.source, raw);
  doc.history(true);
  assert.equal(doc.source, base.replace("项目资料", "latest"));
  doc.history(true);
  assert.deepEqual([doc.data.nodes[0].label, doc.data.nodes[1].text, doc.data.nodes[1].height], ["latest", "new", 200]);
  doc.history();
  doc.edit(d => { d.nodes[1].height = 130; }, { history: false });
  assert.equal(doc.history(true), false, "ordinary quiet edits still start a branch");
});

test("a late update respects its boundary after history reaches the 80-step limit", () => {
  const doc = new CanvasDocument(raw);
  for (let x = 1; x <= 82; x++) doc.edit(d => { d.nodes[1].x = x; });
  const since = doc.position;
  doc.edit(d => { d.nodes[1].x = 83; });
  const apply = d => { d.nodes[0].label = "late"; };
  doc.edit(apply, { amend: { key: "group", since, apply } });
  assert.equal(doc.undoStack.length, 80);
  doc.history();
  assert.equal(doc.data.nodes[0].label, "late");
  doc.history();
  assert.equal(doc.data.nodes[0].label, "项目资料");
});

test("insertion, node order change and edge update retain original opaque object bytes", () => {
  const doc = new CanvasDocument(raw);
  doc.edit((d) => {
    d.nodes.reverse();
    d.nodes.push({
      id: "new",
      type: "text",
      text: "p",
      x: 1,
      y: 2,
      width: 60,
      height: 40,
    });
    d.edges[0].fromSide = "bottom";
  });
  assert.ok(doc.source.includes("900719925474099312345"));
  assert.ok(
    doc.source.includes(
      '"foreign-plugin":{"items":[{"id":"repeat","v":1},{"id":"repeat","v":2}]}',
    ),
  );
  assert.equal(doc.data.folio.lines[0].id, "free-line");
  assert.equal(doc.data.nodes.at(-1).id, "new");
});
test("invalid JSON, duplicate keys, duplicate ids and orphan edges open read-only", () => {
  for (const source of [
    "{",
    '{"edges":[],"edges":[]}',
    raw.replace('"id":"map"', '"id":"note"'),
    raw.replace('"fromNode":"note"', '"fromNode":"missing"'),
  ]) {
    const doc = new CanvasDocument(source);
    assert.ok(doc.issue);
    assert.throws(() => doc.edit(() => {}));
    assert.equal(doc.source, source);
  }
});
test("missing optional arrays and explicit undefined reset are handled", () => {
  const doc = new CanvasDocument("{}");
  doc.edit((d) => {
    d.nodes = [];
    d.extra = "temporary";
  });
  doc.edit((d) => {
    d.extra = undefined;
  });
  assert.deepEqual(doc.data, { nodes: [] });
  assert.equal(doc.issue, "");
});
function stub() {
  const disk = new Map([["old", raw]]);
  let writes = 0;
  const vault = {
    process: async (f, cb) => {
      await Promise.resolve();
      const value = cb(disk.get(f));
      writes++;
      disk.set(f, value);
    },
  };
  const session = new FileSession(vault, "old", raw, async (data) => {
    disk.set("copy", data);
    return "copy";
  });
  return { disk, session, count: () => writes };
}
test("open/close and no-op save issue no disk writes", async () => {
  const t = stub();
  await t.session.save();
  assert.equal(t.count(), 0);
});
test("save serialization preserves last edit and skips repeated save", async () => {
  const t = stub();
  t.session.doc.edit((d) => {
    d.nodes[1].x = 20;
  });
  const first = t.session.save();
  t.session.doc.edit((d) => {
    d.nodes[1].x = 25;
  });
  await Promise.all([first, t.session.save()]);
  assert.equal(JSON.parse(t.disk.get("old")).nodes[1].x, 25);
  assert.equal(t.count(), 1);
});
test("external writer keeps its original while our entire change and future writes go into a sibling copy", async () => {
  const t = stub();
  t.session.doc.edit((d) => {
    d.nodes[1].text = "mine";
  });
  t.disk.set("old", "external");
  await t.session.save();
  assert.equal(t.disk.get("old"), "external");
  assert.equal(JSON.parse(t.disk.get("copy")).nodes[1].text, "mine");
  assert.equal(t.count(), 0);
  t.session.doc.edit((d) => {
    d.nodes[1].text = "mine again";
  });
  await t.session.save();
  assert.equal(JSON.parse(t.disk.get("copy")).nodes[1].text, "mine again");
});
for (const namespace of ["vc", "anotherPlugin"]) test("an opaque third-party namespace stays untouched: " + namespace, () => {
  const { cardKind } = require("../src/cards/appearance.ts");
  const source = (
    '{"nodes":[{"id":"a","type":"text","text":"| x |\\n| - |","x":0,"y":0,"width":200,"height":80,' +
    '"vc":{"kind":"table","crop":{"x":0.5}}}],"edges":[],"vc":{"lines":[{"id":"l"}]}}').replaceAll('"vc"', JSON.stringify(namespace));
  const doc = new CanvasDocument(source);
  assert.equal(doc.issue, "");
  const node = JSON.parse(source).nodes[0];
  assert.equal(cardKind(node), "note");
  doc.edit((d) => {
    d.nodes[0].text = "plain";
  });
  assert.equal(doc.source, source.replace(JSON.stringify(node.text), '"plain"'));
  assert.ok(!doc.source.includes('"folio"'));
});

test("mixed JSON and non-string IDs keep their tokens when a legacy node is edited and moved", () => {
  const opaque = '{"id":42,"items":[null,false,1.20e+3,["x",9007199254740993123],{"id":null}]}';
  const first = '{"id":"a","type":"text","x":0,"y":0,"width":100,"height":60,"text":"original","thirdParty":' + opaque + '}';
  const second = '{"id":"b","type":"file","file":"资料/A B.png","x":150,"y":0,"width":80,"height":70}';
  const source = (a, b) => '{ "nodes": [\n  ' + a + ',\n  ' + b + '\n], "foreign": ' + opaque + ' }\n';
  const raw = source(first, second);
  const doc = new CanvasDocument(raw);
  assert.equal(doc.issue, "");
  assert.equal(doc.edit(() => {}), false);
  doc.edit(data => {
    data.nodes[0].text = "changed";
    data.nodes.reverse();
  });
  const edited = source(second, first.replace('"original"', '"changed"'));
  assert.equal(doc.source, edited);
  doc.history();
  assert.equal(doc.source, raw);
  doc.history(true);
  assert.equal(doc.source, edited);
});

test("moving a connection between edges and free lines preserves its own source spans in both directions", () => {
  const nodes = ["a","b"].map(id => ({ id, type:"text", x:0, y:0, width:1, height:1, text:id }));
  const exact = '"extra":{ "seq":9007199254740993, "n":1.00e+3 }';
  const edge = '{"id":"e","fromNode":"a","toNode":"b",' + exact + ',"folio":{"custom":9007199254740995}}';
  for (const suffix of ["", ',"folio":{}', ',"folio":{"lines":[]}']) {
    const source = '{"nodes":' + JSON.stringify(nodes) + ',"edges":[' + edge + ']' + suffix + '}';
    const doc = new CanvasDocument(source);
    doc.edit(d => {
      const item = d.edges.pop();
      item.toNode = "";
      item.folio.to = {x:5,y:6};
      (d.folio ??= {}).lines = [item];
      d.foreign = [{id:"e", value:2}];
      delete d.edges;
    });
    assert.ok(doc.source.includes(exact));
    assert.ok(doc.source.includes('"custom":9007199254740995'));
    assert.deepEqual(doc.data.foreign, [{id:"e", value:2}]);
    const free = doc.source;
    doc.edit(d => {
      const item = d.folio.lines.pop();
      item.toNode = "b";
      delete item.folio.to;
      d.edges = [item];
    });
    assert.ok(doc.source.includes(edge));
    doc.history();
    assert.equal(doc.source, free);
    doc.history();
    assert.equal(doc.source, source);
  }
});

test("simultaneous swaps reuse only the matching connection across populated arrays", () => {
  const raw = '{"nodes":[{"type":"text","id":"a","x":0,"y":0,"width":1,"height":1}],"edges":[{"id":"x","fromNode":"a","toNode":"a","n":9007199254740993}],"folio":{"schemaVersion":1,"lines":[{"id":"y","fromNode":"a","toNode":"","folio":{"to":{"x":1,"y":2}},"n":9007199254740997}]}}';
  const doc = new CanvasDocument(raw);
  doc.edit(d => {
    const [x] = d.edges, [y] = d.folio.lines;
    d.edges = [{...y,toNode:"a"}];
    d.folio.lines = [{...x,toNode:"",folio:{to:{x:3,y:4}}}];
  });
  assert.match(doc.source, /"edges":\[\{"id":"y".*?"n":9007199254740997\}\]/);
  assert.match(doc.source, /"lines":\[\{"id":"x".*?"n":9007199254740993,/);
  assert.equal(doc.issue, "");
});
test("an empty or blank file opens as an empty canvas, keeps its bytes until edited, then writes valid JSON", () => {
  for (const blank of ["", "\n", "  \r\n"]) {
    const doc = new CanvasDocument(blank);
    assert.equal(doc.issue, "");
    assert.deepEqual(doc.data, {});
    assert.equal(doc.edit(() => {}), false);
    assert.equal(doc.source, blank);
    assert.equal(doc.edit((d) => {
      d.nodes = [{ id: "a", type: "text", text: "hi", x: 0, y: 0, width: 10, height: 10 }];
      d.edges = [];
    }), true);
    assert.deepEqual(JSON.parse(doc.source).nodes.map((n) => n.id), ["a"]);
    assert.match(doc.fragment(new Set(["a"])), /"id":"a"/);
    doc.history();
    assert.equal(doc.source, blank);
    assert.equal(doc.issue, "");
  }
});
