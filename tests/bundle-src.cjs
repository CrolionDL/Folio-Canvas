// Bundles src/ modules for the browser tests with the same esbuild the plugin build uses.
// The script it returns sets window.folioModules[name] to each module's exports; "obsidian" resolves to
// tests/browser-obsidian.cjs, the shim the test page defines before running the bundle.
const path = require("node:path");
const esbuild = require("esbuild");

const root = path.resolve(__dirname, "..");

function bundleSources(names) {
  const entry = names.map((name) => `export * as ${name} from "./${name}";`).join("\n");
  const result = esbuild.buildSync({
    stdin: { contents: entry, resolveDir: path.join(root, "src"), sourcefile: "folio-test-entry.js" },
    bundle: true,
    format: "iife",
    globalName: "folioModules",
    platform: "browser",
    target: "es2022",
    write: false,
    logLevel: "warning",
    alias: { obsidian: path.join(__dirname, "browser-obsidian.cjs") },
  });
  // A closing script tag inside the sources would end the page's script early.
  return result.outputFiles[0].text.replace(/<\/script/gi, "<\\/script") + "\nwindow.folioModules = folioModules;\n";
}

module.exports = { bundleSources };
