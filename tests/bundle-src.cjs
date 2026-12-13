// Bundles src/ modules for the browser tests with the same esbuild the plugin build uses.
// The script it returns sets window.folioModules[name] to each module's exports; "obsidian" resolves to
// tests/browser-obsidian.cjs, the shim the test page defines before running the bundle.
const path = require("node:path");
const esbuild = require("esbuild");
const { shared } = require("../tools/bundle-options.cjs");

const root = path.resolve(__dirname, "..");

function bundleSources(modules) {
  const entry = Object.entries(modules).map(([name, file]) => `export * as ${name} from ${JSON.stringify(file)};`).join("\n");
  const result = esbuild.buildSync({
    stdin: { contents: entry, resolveDir: path.join(root, "src"), sourcefile: "folio-test-entry.js" },
    ...shared,
    format: "iife",
    globalName: "folioModules",
    write: false,
    alias: { obsidian: path.join(__dirname, "browser-obsidian.cjs") },
  });
  // A closing script tag inside the sources would end the page's script early.
  return result.outputFiles[0].text.replace(/<\/script/gi, "<\\/script") + "\nwindow.folioModules = folioModules;\n";
}

module.exports = { bundleSources };
