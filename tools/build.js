const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const modules = [
  "plugin",
  "board",
  "document",
  "geometry",
  "arrange",
  "shortcuts",
  "references",
  "minimap",
  "popup",
  "drawing",
  "options",
  "attachments",
  "crop",
  "gif",
  "colors",
  "palette",
  "liveeditor",
  "paragraphs",
  "kanban",
  "calendar",
  "cards",
  "table",
];
const factories = modules
  .map(
    (name) =>
      JSON.stringify("./" + name) +
      ":function(module,exports,require){\n" +
      fs.readFileSync(path.join(root, "src", name + ".js"), "utf8") +
      "\n}",
  )
  .join(",\n");
// The licence travels with main.js, which is all a user installs.
const ownLicense = fs.readFileSync(path.join(root, "LICENSE"), "utf8").trim();
if (ownLicense.includes("*/")) throw Error("LICENSE cannot go in a comment.");
const banner =
  "/*!\n * Folio Canvas – generated from the project sources\n *\n" +
  ownLicense
    .split("\n")
    .map((line) => (line ? " * " + line : " *"))
    .join("\n") +
  "\n */\n";
const bundle =
  banner +
  "const factories={" +
  factories +
  "};\nconst cache=new Map();\n" +
  "function load(id){if(!Object.hasOwn(factories,id))return require(id);if(cache.has(id))return cache.get(id).exports;" +
  'const m={exports:{}};cache.set(id,m);factories[id](m,m.exports,load);return m.exports;}\nmodule.exports=load("./plugin");\n';
const out = path.join(root, "dist");
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, "main.js"), bundle);
fs.writeFileSync(
  path.join(out, "styles.css"),
  ["board", "cards", "table"]
    .map((n) => fs.readFileSync(path.join(root, "src", n + ".css"), "utf8"))
    .join("\n"),
);
fs.copyFileSync(
  path.join(root, "manifest.json"),
  path.join(out, "manifest.json"),
);
