// Local regression check for patterns seen in directory reviews. The official scan is separate.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

// Remaining native nodes need detached rendering, measurement or media lifecycle tests.
// Keep separate limits so removing one occurrence cannot mask a regression in another file.
const nativeLimits = new Map([
  ["src/cards/appearance.ts", 1],
  ["src/cards/content.ts", 1],
  ["src/cards/table/surface.ts", 8],
  ["src/media/attachments.ts", 1],
  ["src/media/gif.ts", 2],
]);
const root = path.resolve(__dirname, "..");
const counts = { createElement: 0, globalThis: 0, ":has()": 0 };
const list = process.argv.includes("--list");

function scan(file) {
  const source = fs.readFileSync(path.join(root, file), "utf8");
  const locations = [];
  function hit(rule, line) {
    counts[rule]++;
    locations.push(file + ":" + line + " " + rule);
  }
  if (file.endsWith(".css")) {
    const css = source.replace(/\/\*[\s\S]*?\*\//g, comment => comment.replace(/[^\n]/g, " "));
    for (const match of css.matchAll(/:has\s*\(/gi))
      hit(":has()", css.slice(0, match.index).split("\n").length);
  } else {
    const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest);
    function visit(node) {
      if (ts.isIdentifier(node) && node.text === "globalThis")
        hit("globalThis", tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1);
      if (ts.isCallExpression(node)) {
        const target = node.expression;
        const name = ts.isPropertyAccessExpression(target) ? target.name :
          ts.isElementAccessExpression(target) ? target.argumentExpression : undefined;
        if (name && (ts.isIdentifier(name) || ts.isStringLiteral(name)) && name.text === "createElement")
          hit("createElement", tree.getLineAndCharacterOfPosition(name.getStart(tree)).line + 1);
      }
      ts.forEachChild(node, visit);
    }
    visit(tree);
  }
  const limit = nativeLimits.get(file) ?? 0;
  const failed = locations.length > limit || locations.some(line => !line.endsWith(" createElement"));
  if (list || failed) for (const line of locations) console.log(line);
  if (failed) {
    console.error(file + " exceeds the directory review baseline. Allowed native elements: " + limit);
    process.exitCode = 1;
  }
}
for (const file of fs.readdirSync(path.join(root, "src"), { recursive: true }).sort())
  if (/\.(?:[cm]?[jt]sx?|css)$/.test(file)) scan("src/" + file.replaceAll("\\", "/"));
console.log("Local directory review patterns", counts);
