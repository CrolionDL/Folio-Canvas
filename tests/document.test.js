const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { CanvasDocument, FileSession } = require("../src/document");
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
test("a foreign vc namespace is not read as Folio data and is kept byte for byte", () => {
  const { cardKind } = require("../src/cards");
  const source =
    '{"nodes":[{"id":"a","type":"text","text":"| x |\\n| - |","x":0,"y":0,"width":200,"height":80,' +
    '"vc":{"kind":"table","crop":{"x":0.5}}}],"edges":[],"vc":{"lines":[{"id":"l"}]}}';
  const doc = new CanvasDocument(source);
  assert.equal(doc.issue, "");
  const node = JSON.parse(source).nodes[0];
  assert.equal(cardKind(node), "note");
  doc.edit((d) => {
    d.nodes[0].text = "plain";
  });
  assert.ok(doc.source.includes('"vc":{"kind":"table","crop":{"x":0.5}}'));
  assert.ok(doc.source.includes('"vc":{"lines":[{"id":"l"}]}'));
  assert.ok(!doc.source.includes('"folio"'));
});

test("mixed JSON and non-string IDs keep their tokens when a legacy node is edited and moved", () => {
  const opaque = '{"id":42,"items":[null,false,1.20e+3,["x",9007199254740993123],{"id":null}]}';
  const first = '{"id":"a","type":"text","x":0,"y":0,"width":100,"height":60,"text":"original","vc":' + opaque + '}';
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
