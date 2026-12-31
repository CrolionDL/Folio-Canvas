# Contributing

Folio Canvas is a desktop-only Obsidian plugin (Obsidian 1.15.0 or later) written in TypeScript. `tools/build.js` bundles `src/main.ts` with esbuild into `dist/main.js`; `dist/` also gets `manifest.json` and `styles.css`.

## Layout

| Folder | Contents |
| --- | --- |
| `src/i18n/` | English and Simplified Chinese messages, language resolution and formatting locale |
| `src/core/` | Reading, validating and writing canvas files; save sessions and conflict copies; reference updates on rename |
| `src/layout/` | Geometry, connection routing, groups, containers and arrangement |
| `src/board/` | The canvas view: camera, selection, gestures, toolbar, menus, clipboard, minimap |
| `src/cards/` | Card rendering and editing, including tables, mind maps, Kanban boards and calendars |
| `src/plugin/` | Obsidian integration: views, settings, folder routing, rename guard |
| `src/media/`, `src/ui/`, `src/types/` | Attachments and GIFs, shared controls, shared types |

Code is checked by `tsc` in strict mode. Use type syntax that Node.js 24 can strip, write real file extensions in relative imports, and use `import type` for type-only imports. Persistence and layout modules must not depend on UI modules.

## Build and test

Use Node.js 24.

```sh
npm ci
npm run check
npm run test:browser
```

`npm run check` is what the release workflow runs: type check, ESLint (including the Obsidian community rules and sentence case for `src/i18n/en.ts`), a zero limit on Chinese literals outside `src/i18n/zh.ts` (`npm run lint:cjk` lists them by file), unit tests and a build. Two builds from the same source must produce byte-identical files. `npm run test:browser` runs the board and table suites in both languages in a local Chrome or Chromium. Each browser script defaults to Chinese and accepts `--en` or `--both`. The English board suite checks DOM text and labels with English-only fixtures. For a custom browser, set `CHROME_BIN` to pick the browser. `fixtures/` holds synthetic canvases used by the tests.

`npm run check` includes `npm run check:market`. Pass `-- --list` to the latter to see file locations. It flags CSS `:has()`, TypeScript `globalThis` (including type references) and native `createElement` calls above the per-file limits in `tools/check-market.cjs`. Reduce the corresponding limit when removing an existing use. Run the directory’s **Review branch** preview on the candidate commit for the official results.

On macOS, run `npm run test:browser` from a regular terminal. In Codex and Antigravity, request approval outside the agent sandbox **before the first launch**, including probes, screenshots and GIF recordings. A temporary profile does not isolate Chrome from all macOS application registration and Crashpad access checks.

For custom Node scripts, call `require("./tests/browser-runner.cjs").checkedBrowser()` from the project root to get the browser executable before creating a temporary profile or clearing previous output. Handle help flags first. If Chrome crashes or times out, inspect stderr and macOS crash reports before another launch. Do not retry in the same restricted environment, switch suites to probe permissions or add `--no-sandbox`.

**Resume the original task after a sandbox block.** When preflight blocks a sandboxed launch or diagnostics confirm a sandbox restriction, immediately request approval for the original command outside the sandbox. Use `sandbox_permissions: "require_escalated"` in Codex or `BypassSandbox: true` in Antigravity. Do not wait for a follow-up prompt. Once approved, run the command with the original working directory and arguments, verify the results or generated assets, and complete the remaining work. If approval is denied or unavailable, finish independent checks and report the blocker and outstanding work. If the approved command fails, diagnose that failure before taking further action.

`npm run perf:renames` measures reference maintenance after renames on synthetic vaults in memory (up to 100,000 files and 500 canvases). Pass `--root` with a checkout of another commit to measure it with the same scenarios, and `--json` and `--compare` to check that both leave identical canvas text and that no scenario writes more often. Timings are for comparison on one machine, not test thresholds.

### Interface strings

Add matching keys to `src/i18n/en.ts` and `zh.ts`. Use `t(key, params)` at render time, with named placeholders such as `{count}` and functions for plurals. Keep identifiers, hex values and stored data independent of translated labels. Pass the locale into layout code and translate storage diagnostics in the view. Test a language switch with an open board and an active editor.

### Toolbars, menus and panels

Build every floating surface from the `--fc-ui-*` tokens at the top of `src/board.css`. Panels and bars take a 12 px radius, controls 8 px, rows and segments 6 px, with padding that keeps nested corners concentric. Separate content with the quiet fill and spacing rather than more outlines. The colours are Radix Colors' Violet and Slate, used by its step roles: 3 for hover, 4 for selection, 9 for the solid confirming button, 11 for accent text. On dark, hover is Slate 4 and selection Violet 3. Hovered text keeps the normal ink, and a chosen sample takes an accent ring. The `menuColors` preference switches to a neutral set built from Slate alone. Set a button's `type` through `attr`: Obsidian's `createEl` ignores `type` on anything but an input. Use Obsidian's accent in panels only through the `theme` colour scheme. Menus mounted outside the canvas call `dressFromCanvas` to take its theme.

### Settings interface

Keep settings styles scoped to `.fc-settings` in `src/board.css`. Use the shared `--fc-ui-*` variables for control and panel radii (8 and 12 px), subtle surfaces, separators, hover and selection. Selection uses a stronger tint than hover, stronger text and a heavier weight. Keep keyboard focus visible. Preserve the actual values on color swatches and the warning treatment on destructive confirmations.

The sticky navigation owns the top padding of the pane. Keep other setting groups in separate stacking contexts. Check the top inset, the buttons and the lower edge at several scroll positions, using the settings window’s own document for hit tests. Check that global search still brings a result on another tab into view.

Give native dropdowns a visible border in both themes and retain the host arrow and keyboard controls. Separate the card type picker, preview and default settings into labelled regions. Match the General tab’s spacing. Place each heading above its own panel with the pane background visible between groups. Place preview controls with the preview.

Label each group of card choices once, with one selected card across all groups. Keep the selected name beside its style controls. Narrow layouts stack the label above its choices. Allow options to wrap within the pane. Only the tab bar may scroll horizontally.

## Desktop checks

Changes to interaction, file handling or Obsidian integration should also be checked in a real Obsidian window. Use a separate test vault, never your everyday vault, and enable the Obsidian CLI for it.

```sh
npm run build
node tools/install-test.cjs /path/to/TestVault
obsidian vault=TestVault plugin:reload id=folio-canvas
node tools/verify-obsidian.cjs /path/to/TestVault
node tools/verify-tools.cjs /path/to/TestVault --scoped
node tools/verify-routing.cjs /path/to/TestVault
node --import ./tests/obsidian-hooks.mjs tools/verify-table-map.cjs /path/to/TestVault
node tools/acceptance-desktop.cjs /path/to/TestVault --trusted-keys
node tools/verify-fixlist.cjs /path/to/TestVault
node tools/verify-feedback.cjs /path/to/TestVault
node tools/verify-folder-routing.cjs /path/to/TestVault    # needs no canvas open
node tools/verify-paint.cjs /path/to/TestVault [themes]    # needs Python 3 with Pillow
```

Create an `工程/` folder in the test vault for desktop automation. Put read-only compatibility fixtures in `工程/基准/` and editable palette examples in `展示/样例/`. Keep manual acceptance, demos and personal trials separate from automation.

Each script creates its own temporary canvases and removes them afterwards. Scripts that send keyboard or pointer input need the test vault's window in front, so run them one at a time. `tools/verify-renames.cjs` renames files across a whole vault: run it only in an empty vault made for it. `tools/perf-renames-obsidian.cjs` times reference maintenance in the same kind of vault: it writes thousands of synthetic notes and canvases into one temporary folder, swaps the builds given with `--builds`, keeps the window in front and removes the folder afterwards. `tools/palette-board.cjs "/path/to/TestVault/Colors.canvas"` writes a canvas that shows every slot of the official colour scheme, each with a code to refer to it by; it leaves an existing canvas alone unless given `--force`.

## Hover tips

`src/ui/tooltip.ts` draws the only hover tip on the canvas and in the settings, in the menus' colours. Do not set a native `title`, and leave Obsidian's own tips off (`--no-tooltip`). Give an icon button an `aria-label`: it becomes the tip unless the same words are written on the button. This rule is the same in bars, menus, cards and settings. Put its key in `data-key`. Topics, lines, handles and other things that are not buttons have no tip. Use `data-fc-tip` for other words, or set it to `off` when the label only repeats what is written beside the button. Add `data-fc-tip-clipped` to show text only while it is cut off. Call `adoptTips` for a panel mounted outside the board.

## File format

Canvas files follow [JSON Canvas](https://jsoncanvas.org). Folio Canvas keeps its own data in `folio` objects on nodes, edges and the file root, so Obsidian's built-in Canvas can still open the files. Fields from other plugins are kept as they are and not interpreted.

- `folio.schemaVersion` on the root is the format version (currently 1). Newer versions open read-only.
- `folio.kind` on a node is the card type: `note`, `text`, `sticky`, `table`, `mindmap`, `kanban`, `calendar`, `swatch`, `drawing`, `column` (shown as a container), and so on.
- `folio.inset` (`note` or `text`) on a text card is the look whose body padding it keeps, so that changing the look does not move its text.
- Tables and Kanban boards keep Markdown in `text`. Mind maps live in `folio.mm`, with the edges of the card set by hand in `folio.mapFrame` (`left`, `top`, `right`, `bottom` from the middle of the central topic), calendars in `folio.notes` and `folio.days`, drawings in `folio.strokes`.
- Edge endpoints use the standard `fromNode`/`toNode` and `fromSide`/`toSide`. `folio` adds positions along a side (`fromT`/`toT`), floating sides (`fromFloat`/`toFloat`), mind map topics (`fromTopic`/`toTopic`), free-end coordinates (`from`/`to`), `route` (`straight`, `curve` or `elbow`) and `bend`.
- Connections with only one end on a card are stored in the root `folio.lines`, not in `edges`.

Opening and closing a file without edits must leave it byte-identical. Edits must keep untouched JSON text, field order, unknown fields, large integers and attachment paths: go through `src/core/document.ts`. Saving and conflict copies are handled in `src/core/session.ts`.

## Releasing

Use English for all GitHub release notes and any title text. Keep the release title as the version number. Write the annotated tag body in English because the release workflow uses it as the draft description.

1. Set `version` in `manifest.json`, `package.json` and `package-lock.json`, and add `"<version>": "<minimum Obsidian version>"` to `versions.json`.
2. Run the checks above, commit and push to `main`.
3. Push an annotated tag named exactly the version (no `v`). Put the version on the first line of the tag message, followed by a blank line and the English release notes. Preserve Markdown headings with `--cleanup=verbatim`.

   ```sh
   git tag -a --cleanup=verbatim 0.5.0 -F /path/to/tag-message.md
   git push origin refs/tags/0.5.0
   ```

4. GitHub Actions checks the version, runs `npm run check`, builds with provenance attestation and creates a **draft** release. Compare the English draft with the tag body. Verify the provenance of all three attachments and compare them byte for byte with the local build. After publishing, check the public title, notes and attachments.

## Acknowledgements

Parts of the design and implementation draw on [Director Canvas](https://github.com/yidachen-14/director-canvas).

## Third-party code

When you include or adapt code from another project, keep its copyright notice as its license requires (for example in `THIRD_PARTY_NOTICES.md`) and note the source at the top of the affected files.
