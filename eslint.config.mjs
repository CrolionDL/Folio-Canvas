// Mirrors the Obsidian community directory's automated review.
// Plugin sources are the CommonJS files in the project root; tools/ and tests/ only run in Node.
import { defineConfig, globalIgnores } from "eslint/config";
import globals from "globals";
import tseslint from "typescript-eslint";
import obsidianmd from "eslint-plugin-obsidianmd";

export default defineConfig([
  globalIgnores(["node_modules", "dist", "reference", "fixtures", "tools", "tests"]),
  ...obsidianmd.configs.recommended,
  {
    files: ["*.js"],
    extends: [tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      sourceType: "commonjs",
      globals: { ...globals.commonjs },
      parserOptions: { ecmaFeatures: { globalReturn: true }, projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      ...obsidianmd.ruleConfigs.recommendedTypeChecked,
      "@typescript-eslint/no-misused-promises": "off",
      "@typescript-eslint/no-require-imports": "off",
      // Off in the directory scanner too: the sources are untyped JavaScript.
      "@typescript-eslint/no-unsafe-argument": "off",
      "@typescript-eslint/no-unsafe-assignment": "off",
      "@typescript-eslint/no-unsafe-call": "off",
      "@typescript-eslint/no-unsafe-member-access": "off",
      "@typescript-eslint/no-unsafe-return": "off",
    },
  },
]);
