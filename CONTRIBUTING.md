# 参与开发

Folio Canvas 使用 TypeScript（ES 模块），入口为 `src/main.ts`，共享类型在 `src/types/`。源码在 `src/`，`tools/build.js` 用 esbuild 把它们打包成 `dist/main.js`。插件只能在桌面端运行，基线版本是 Obsidian 1.15.0。

模块分工见 [TypeScript 迁移记录](docs/typescript-migration.md)。`tsconfig.json` 递归检查 `src/**/*.ts`，开启严格模式和未使用的局部变量、参数检查。单测检查生产代码仅用 TS、共享类型不进入运行图、持久化和布局模块不依赖 UI，以及静态导入无环。新 TS 模块只用 Node.js 24 可擦除的类型语法，运行时相对导入写实际扩展名，纯类型引用用 `import type`。单测以 `.test.js` 结尾，可放在测试子目录。浏览器测试在 `bundleSources` 中把模块名映射到相对 `src/` 的具体文件。

## 环境

- Node.js 24。先执行 `npm install`（或 `npm ci`），装上锁定版本的 esbuild、ESLint 和 Obsidian 官方规则（`eslint-plugin-obsidianmd`）。单测用 Node 自带的测试工具。宿主模拟只覆盖显式提供的接口，仍需独立库验证真实窗口和文件操作。
- 两次构建的 `main.js` 应逐字节一致，社区目录会按这个流程核对产物是否可复现。
- 浏览器回归用本机的 Chromium 或 Google Chrome，可以用环境变量 `CHROME_BIN` 指定浏览器的可执行文件。

## 构建与测试

```sh
npm ci
npm run check
npm run test:browser
```

`npm run check` 与发布流程共用，依次执行 `typecheck`、`lint`、`lint:directory`、单测和构建。浏览器回归单独串行运行。需要快速复核文档性能时可运行 `npm run perf:document`，无需打开 Obsidian。

构建产物在 `dist/`，包括 `main.js`、`manifest.json` 和 `styles.css`。`fixtures/` 里是按已知字段构造的合成画布，单元测试和桌面回归都用它们。

## 桌面回归

请在**专用的测试库**里做桌面回归，不要用日常库。先为测试库开启 Obsidian CLI，然后在项目根目录执行下面的命令，把示例路径换成测试库的绝对路径。各脚本会先核对库路径，部署脚本还会拒绝写入指向共享位置的插件目录。

```sh
npm run build
node tools/install-test.cjs /path/to/FolioCanvas-TestVault
obsidian vault=FolioCanvas-TestVault plugin:reload id=folio-canvas
node tools/verify-obsidian.cjs /path/to/FolioCanvas-TestVault
node tools/verify-tools.cjs /path/to/FolioCanvas-TestVault --scoped
node tools/verify-routing.cjs /path/to/FolioCanvas-TestVault
node tools/verify-folder-routing.cjs /path/to/FolioCanvas-TestVault
node --import ./tests/obsidian-hooks.mjs tools/verify-table-map.cjs /path/to/FolioCanvas-TestVault
node tools/acceptance-desktop.cjs /path/to/FolioCanvas-TestVault --trusted-keys
node tools/verify-fixlist.cjs /path/to/FolioCanvas-TestVault
node tools/verify-paint.cjs /path/to/FolioCanvas-TestVault /path/to/themes
node tools/perf-obsidian.cjs /path/to/FolioCanvas-TestVault 200,1000,3000
```

- 每个脚本都会在测试库里生成本轮专用的临时画布，跑完后清理。检查范围包括旧画布渲染、局部写回、原生视图重开、剪贴板和并发写入。
- `verify-tools.cjs --scoped` 将 F5 引用更新限制在生成的画布上，跳过 G3、G4、G8、G11、G12 的附件目录、设置和文件夹操作。去掉此参数会发生真实改名并扫描全库，只适用于没有受保护内容的空白测试环境。
- `verify-folder-routing.cjs` 要求测试库空闲，保留一个已保存的笔记标签页，关闭所有画布，默认打开文件夹列表为空。脚本临时在内存中设置文件夹，核对交给宿主的视图类型、焦点、修改事件和关闭后的文件原文。原生对照组只核对路由和加载，允许改写临时样例。
- `verify-paint.cjs` 做像素回归，需要 Python 3 和 Pillow。最后一个参数可以指向 Obsidian 主题目录，省略时只测默认主题。
- 需要模拟键盘、鼠标输入的脚本要一个一个按顺序跑，并且让测试库窗口保持在前台。
- `perf-obsidian.cjs` 会生成指定卡片数的合成画布，以 JSON 输出打开、平移、缩放、拖动、编辑、撤销、保存的耗时，以及反复开关后残留的 DOM 和堆内存。生成的文件最后会移入废纸篓。

### 全库改名与移动

只在全新的独立库 `FolioCanvas-AutoVault` 运行。库根放置 `.no-plugin-sync` 标记，确认插件目录没有链接到共享位置，仅启用本地 Folio，不存放用户文件。库中只允许保留默认欢迎笔记。关闭画布和弹窗，串行执行，每次等宿主移除上一轮临时目录后再运行下一条命令。

```sh
node tools/install-test.cjs /path/to/FolioCanvas-AutoVault
obsidian vault=FolioCanvas-AutoVault plugin:reload id=folio-canvas
node tools/verify-renames.cjs /path/to/FolioCanvas-AutoVault --managed
node tools/verify-renames.cjs /path/to/FolioCanvas-AutoVault
```

第一条验收命令临时开启自动更新链接并通过 FileManager 改名，结束时恢复设置。第二条使用 Vault.rename，默认关闭自动更新。脚本会验证路径、插件隔离和库内容，只清理本轮创建的文件和空目录。若出现冲突副本，先保留并检查，下一次执行前确认库中无遗留数据。

## 发布新版本

1. 修改 `manifest.json`、`package.json` 和 `package-lock.json` 里的 `version`，并在 `versions.json` 里加一条 `"新版本": "最低 Obsidian 版本"`（发布流程会检查这一条）。
2. 跑一遍上面的检查，提交改动并推送到 `main`。
3. 打一个与版本号完全相同的附注 tag（不带 `v`），然后推送。tag 说明第一行写版本号，后面的正文会成为 Release 的发布说明，写清这个版本改了什么：

   ```sh
   git tag -a 0.3.1 -m "0.3.1" -m "- 修复……"
   git push origin 0.3.1
   ```

4. GitHub Actions 会依次核对版本号、跑单测和 lint、构建，并生成带构建来源证明的**草稿** Release。在 GitHub 上检查附件和说明，确认无误后发布。

## 文件格式

画布文件遵循 [JSON Canvas](https://jsoncanvas.org) 规范。Folio Canvas 自己的数据都放在节点、连线和文件顶层的 `folio` 对象里，规范内的字段保持原样，Obsidian 原生 Canvas 照常能打开。其他插件的字段（包括 Director Canvas 的 `vc`）不会被读取，按未知字段原样保留。

- **卡片类型**：节点的 `folio.kind` 决定卡片类型，例如 `note`、`text`、`sticky`、`table`、`mindmap`、`kanban`、`calendar`、`swatch`、`drawing`、`column`（界面上叫「容器」）。
- **卡片外观**：`folio` 里的字号、颜色、边框、圆角、阴影等字段只影响 Folio 的显示。
- **图片**：`folio.crop` 是显示区域，用图片宽高的比例记录（`{x, y, w, h}`，取值 0–1）；`folio.flipH` / `folio.flipV` 表示镜像；`folio.link` 和 `folio.caption` 分别记录链接和说明文字，`folio.captionHeight` 记录说明文字占用的高度。
- **复合卡片**：脑图存在 `folio.mm`，日历存在 `folio.notes`、`folio.days` 等字段。表格和看板的正文仍是 Markdown。卡片的 `text` 会同步写入一份可读的 Markdown，所以原生 Canvas 打开时也能看到内容。
- **连线**：端点用原生的 `fromNode`/`toNode` 和 `fromSide`/`toSide`。`folio` 里只认这几种写法：`fromT`/`toT` 是端点在那条边上的位置（0–1），`fromFloat`/`toFloat` 表示端点跟随最近的一边，`fromTopic`/`toTopic` 是脑图主题 ID，`from`/`to` 是自由端的坐标 `{x, y}`，`route` 取 `straight`、`curve` 或 `elbow`，`bend` 是弯折偏移（一个数）。
- **自由端连线**：只有一端连着卡片的连线存在文件顶层的 `folio.lines`，不放进 `edges`，以免不认识它的程序报错。

改格式时，未改动的字段要保留原文和原有顺序，未知字段也要原样保留（见 `src/core/document.ts`）。文件保存与冲突副本由 `src/core/session.ts` 处理。

## 致谢

Folio Canvas 的设计与实现参考了 Yida Chen 的 [Director Canvas](https://github.com/yidachen-14/director-canvas)。

## 第三方代码

引入或改编其他项目的代码时，要按对方的许可保留版权声明（例如在 `THIRD_PARTY_NOTICES.md` 中列出），并在相关文件开头加注释说明来源。
