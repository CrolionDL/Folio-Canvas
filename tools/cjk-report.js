// Counts Chinese text that would reach the interface outside the dictionaries: string and template
// literals in src/**/*.ts and `content:` values in src/**/*.css. Comments are not counted; src/i18n/zh.ts,
// where the translations live, is skipped.
// Usage: node tools/cjk-report.js [--files] [--list] [--max N]
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const root = path.resolve(__dirname, "..");
const src = path.join(root, "src");
const args = process.argv.slice(2);
const list = args.includes("--list");
const files = list || args.includes("--files");
const maxAt = args.indexOf("--max");
const max = maxAt >= 0 ? Number(args[maxAt + 1]) : Infinity;
const CJK = /[㐀-鿿豈-﫿　-〿＀-￯]/;

/** Each literal with Chinese in a TypeScript source: [line, text]. */
function scriptHits(file, text) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const hits = [];
  const visit = (node) => {
    if ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) && CJK.test(node.text))
      hits.push([source.getLineAndCharacterOfPosition(node.getStart()).line + 1, node.text]);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return hits;
}

/** Each `content:` value with Chinese in a stylesheet: [line, text]. */
function styleHits(text) {
  const bare = text.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, " "));
  const hits = [];
  for (const match of bare.matchAll(/content\s*:\s*(['"])(.*?)\1/g)) {
    if (CJK.test(match[2])) hits.push([bare.slice(0, match.index).split("\n").length, match[2]]);
  }
  return hits;
}

const report = [];
for (const name of fs.readdirSync(src, { recursive: true }).map(String).sort()) {
  if (name === path.join("i18n", "zh.ts")) continue;
  const file = path.join(src, name);
  if (!/\.(ts|css)$/.test(name)) continue;
  const text = fs.readFileSync(file, "utf8");
  const hits = name.endsWith(".ts") ? scriptHits(file, text) : styleHits(text);
  if (hits.length) report.push([path.join("src", name), hits]);
}

let total = 0;
for (const [name, hits] of report.sort((a, b) => b[1].length - a[1].length)) {
  total += hits.length;
  if (files) console.log(String(hits.length).padStart(6), name);
  if (list) for (const [line, text] of hits) console.log(`       ${name}:${line}  ${JSON.stringify(text)}`);
}
console.log(`${total} Chinese literal${total === 1 ? "" : "s"} outside src/i18n/zh.ts in ${report.length} file${report.length === 1 ? "" : "s"}`);
if (total > max) process.exitCode = 1;
