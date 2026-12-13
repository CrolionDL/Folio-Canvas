// Loaded with `node --import` before the unit tests: points imports and requires of "obsidian" at the stub.
import { registerHooks } from "node:module";

const stub = new URL("./obsidian-stub.cjs", import.meta.url).href;
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "obsidian") return { url: stub, shortCircuit: true };
    return nextResolve(specifier, context);
  },
});
