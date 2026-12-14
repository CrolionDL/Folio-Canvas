# Contributing

Folio Canvas is a desktop-only Obsidian plugin (Obsidian 1.15.0 or later) written in TypeScript. `tools/build.js` bundles `src/main.ts` with esbuild into `dist/main.js`; `dist/` also gets `manifest.json` and `styles.css`.

## Layout

| Folder | Contents |
| --- | --- |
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

`npm run check` is what the release workflow runs: type check, ESLint (including the Obsidian community rules), unit tests and a build. Two builds from the same source must produce byte-identical files. `npm run test:browser` drives the board and table in a local Chrome or Chromium; set `CHROME_BIN` to pick the browser. `fixtures/` holds synthetic canvases used by the tests.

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
node tools/verify-folder-routing.cjs /path/to/TestVault    # needs no canvas open
node tools/verify-paint.cjs /path/to/TestVault [themes]    # needs Python 3 with Pillow
```

Each script creates its own temporary canvases and removes them afterwards. Scripts that send keyboard or pointer input need the test vault's window in front, so run them one at a time. `tools/verify-renames.cjs` renames files across a whole vault: run it only in an empty vault made for it.

## File format

Canvas files follow [JSON Canvas](https://jsoncanvas.org). Folio Canvas keeps its own data in `folio` objects on nodes, edges and the file root, so Obsidian's built-in Canvas can still open the files. Fields from other plugins are kept as they are and not interpreted.

- `folio.schemaVersion` on the root is the format version (currently 1). Newer versions open read-only.
- `folio.kind` on a node is the card type: `note`, `text`, `sticky`, `table`, `mindmap`, `kanban`, `calendar`, `swatch`, `drawing`, `column` (shown as a container), and so on.
- Tables and Kanban boards keep Markdown in `text`. Mind maps live in `folio.mm`, calendars in `folio.notes` and `folio.days`, drawings in `folio.strokes`.
- Edge endpoints use the standard `fromNode`/`toNode` and `fromSide`/`toSide`. `folio` adds positions along a side (`fromT`/`toT`), floating sides (`fromFloat`/`toFloat`), mind map topics (`fromTopic`/`toTopic`), free-end coordinates (`from`/`to`), `route` (`straight`, `curve` or `elbow`) and `bend`.
- Connections with only one end on a card are stored in the root `folio.lines`, not in `edges`.

Opening and closing a file without edits must leave it byte-identical. Edits must keep untouched JSON text, field order, unknown fields, large integers and attachment paths: go through `src/core/document.ts`. Saving and conflict copies are handled in `src/core/session.ts`.

## Releasing

1. Set `version` in `manifest.json`, `package.json` and `package-lock.json`, and add `"<version>": "<minimum Obsidian version>"` to `versions.json`.
2. Run the checks above, commit and push to `main`.
3. Push an annotated tag named exactly the version (no `v`). The tag's first line is the version; the rest becomes the release notes:

   ```sh
   git tag -a 0.4.1 -m "0.4.1" -m "- Fix …"
   git push origin 0.4.1
   ```

4. GitHub Actions checks the version, runs `npm run check`, builds with provenance attestation and creates a **draft** release. Review the files and notes on GitHub, then publish.

## Acknowledgements

Parts of the design and implementation draw on [Director Canvas](https://github.com/yidachen-14/director-canvas).

## Third-party code

When you include or adapt code from another project, keep its copyright notice as its license requires (for example in `THIRD_PARTY_NOTICES.md`) and note the source at the top of the affected files.
