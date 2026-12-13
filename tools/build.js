// Builds dist/ from src/: esbuild bundles the modules from src/plugin.js into main.js (Obsidian and its
// editor packages stay external, the host provides them), the stylesheets are joined into styles.css and
// manifest.json is copied. esbuild is pinned to an exact version so a release rebuilds byte for byte.
const fs = require("node:fs");
const path = require("node:path");
const { builtinModules } = require("node:module");
const esbuild = require("esbuild");

const root = path.resolve(__dirname, "..");
const out = path.join(root, "dist");

// The licence travels with main.js, which is all a user installs.
const ownLicense = fs.readFileSync(path.join(root, "LICENSE"), "utf8").trim();
if (ownLicense.includes("*/")) throw Error("LICENSE cannot go in a comment.");
const banner =
  "/*!\n * Folio Canvas – generated from the project sources\n *\n" +
  ownLicense
    .split("\n")
    .map((line) => (line ? " * " + line : " *"))
    .join("\n") +
  "\n */";

fs.mkdirSync(out, { recursive: true });
esbuild.buildSync({
  absWorkingDir: root,
  entryPoints: ["src/plugin.js"],
  outfile: "dist/main.js",
  bundle: true,
  format: "cjs",
  platform: "browser",
  target: "es2022",
  external: ["obsidian", "electron", "@codemirror/*", "@lezer/*", ...builtinModules],
  banner: { js: banner },
  legalComments: "none",
  charset: "utf8",
  logLevel: "warning",
});
fs.writeFileSync(
  path.join(out, "styles.css"),
  ["board", "cards", "table"]
    .map((n) => fs.readFileSync(path.join(root, "src", n + ".css"), "utf8"))
    .join("\n"),
);
fs.copyFileSync(path.join(root, "manifest.json"), path.join(out, "manifest.json"));
