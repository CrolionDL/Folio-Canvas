// The release and browser tests use the same JS/TS transform. tsc owns type
// checking. Reading its strict config here would add a new "use strict"
// directive to the 0.3.2 bundle and change the runtime of existing JS.
const { builtinModules } = require("node:module");

const shared = {
  bundle: true,
  platform: "browser",
  target: "es2022",
  tsconfigRaw: { compilerOptions: { verbatimModuleSyntax: true } },
  logLevel: "warning",
};

const plugin = {
  ...shared,
  entryPoints: ["src/main.ts"],
  format: "cjs",
  external: ["obsidian", "electron", "@codemirror/*", "@lezer/*", ...builtinModules],
};

module.exports = { shared, plugin };
