// Counts what the Obsidian community directory scan reports for src/*.js.
// The local lint config turns the type-aware no-unsafe-* rules off while the sources are being typed;
// the directory reports them as warnings, so this script turns them back on and tallies every message.
// Usage: node tools/lint-report.js [file ...] [--list] [--max N]
const path = require("node:path");
const { ESLint } = require("eslint");

const root = path.resolve(__dirname, "..");
const args = process.argv.slice(2);
const list = args.includes("--list");
const maxAt = args.indexOf("--max");
const max = maxAt >= 0 ? Number(args[maxAt + 1]) : Infinity;
const files = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--max");
const unsafe = [
  "no-unsafe-argument",
  "no-unsafe-assignment",
  "no-unsafe-call",
  "no-unsafe-member-access",
  "no-unsafe-return",
  "no-require-imports",
];

async function main() {
  const eslint = new ESLint({
    cwd: root,
    overrideConfig: [
      { files: ["src/*.js"], rules: Object.fromEntries(unsafe.map((r) => ["@typescript-eslint/" + r, "warn"])) },
    ],
  });
  const results = await eslint.lintFiles(files.length ? files : ["src/*.js"]);
  const byRule = new Map();
  const byFile = [];
  let total = 0;
  for (const result of results) {
    const name = path.relative(root, result.filePath);
    for (const m of result.messages) {
      byRule.set(m.ruleId, (byRule.get(m.ruleId) || 0) + 1);
      if (list) console.log(`${name}:${m.line}:${m.column}  ${m.ruleId}  ${m.message}`);
    }
    byFile.push([name, result.messages.length, result.errorCount]);
    total += result.messages.length;
  }
  if (list) console.log("");
  for (const [rule, n] of [...byRule].sort((a, b) => b[1] - a[1])) console.log(String(n).padStart(6), rule);
  console.log("");
  for (const [name, n, errors] of byFile.sort((a, b) => b[1] - a[1]))
    console.log(String(n).padStart(6), name, errors ? `(${errors} errors)` : "");
  console.log(String(total).padStart(6), "total");
  const errors = byFile.reduce((s, f) => s + f[2], 0);
  if (errors || total > max) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
