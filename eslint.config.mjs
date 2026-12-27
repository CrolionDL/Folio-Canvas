// Mirrors the Obsidian community directory's automated review.
// Plugin sources are the ES modules in src/; tools/ and tests/ only run in Node.
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";
import obsidianmd from "eslint-plugin-obsidianmd";

export default defineConfig([
  globalIgnores([".codex/types-handoff", "node_modules", "dist", "reference", "fixtures", "tools", "tests"]),
  // The variant that also holds English locale modules (src/i18n/en.ts) to sentence case.
  ...obsidianmd.configs.recommendedWithLocalesEn,
  {
    files: ["src/**/*.{js,ts}"],
    extends: [tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      sourceType: "module",
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: { ...obsidianmd.ruleConfigs.recommendedTypeChecked },
  },
  {
    // The plugin's name, "Simplified Chinese" and "Excel" keep their capitals mid-sentence.
    files: ["src/i18n/en.ts"],
    rules: { "obsidianmd/ui/sentence-case-locale-module": ["warn", { ignoreWords: ["Folio", "Canvas", "Simplified", "Excel"] }] },
  },
]);
