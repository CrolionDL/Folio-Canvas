# 参与开发

Folio Canvas 用 JavaScript（ES 模块）编写，类型写在 JSDoc 注释里，共享类型在 `src/types.d.ts`。源码在 `src/`，`tools/build.js` 用 esbuild 把它们打包成 `dist/main.js`。插件只能在桌面端运行，基线版本是 Obsidian 1.15.0。

## 环境

- Node.js 24。先执行 `npm install`（或 `npm ci`），装上锁定版本的 esbuild、ESLint 和 Obsidian 官方规则（`eslint-plugin-obsidianmd`）。单测用 Node 自带的测试工具。
- 两次构建的 `main.js` 应逐字节一致，社区目录会按这个流程核对产物是否可复现。
- 浏览器回归用本机的 Chromium 或 Google Chrome，可以用环境变量 `CHROME_BIN` 指定浏览器的可执行文件。

## 构建与测试

```sh
npm install
npm run lint
npm run build
npm test
node tests/table-browser.cjs
node tests/board-browser.cjs
```

构建产物在 `dist/`，包括 `main.js`、`manifest.json` 和 `styles.css`。`fixtures/` 里是按已知字段构造的合成画布，单元测试和桌面回归都用它们。

## 桌面回归

请在**专用的测试库**里做桌面回归，不要用日常库。先为测试库开启 Obsidian CLI，然后在项目根目录执行下面的命令，把示例路径换成测试库的绝对路径。各脚本会先核对库路径，部署脚本还会拒绝写入指向共享位置的插件目录。

```sh
npm run build
node tools/install-test.cjs /path/to/FolioCanvas-TestVault
obsidian vault=FolioCanvas-TestVault plugin:reload id=folio-canvas
node tools/verify-obsidian.cjs /path/to/FolioCanvas-TestVault
node tools/verify-tools.cjs /path/to/FolioCanvas-TestVault
node tools/verify-routing.cjs /path/to/FolioCanvas-TestVault
node tools/verify-table-map.cjs /path/to/FolioCanvas-TestVault
node tools/acceptance-desktop.cjs /path/to/FolioCanvas-TestVault --trusted-keys
node tools/verify-paint.cjs /path/to/FolioCanvas-TestVault /path/to/themes
node tools/perf-obsidian.cjs /path/to/FolioCanvas-TestVault 200,1000,3000
```

- 每个脚本都会在测试库里生成本轮专用的临时画布，跑完后清理。检查范围包括旧画布渲染、局部写回、原生视图重开、剪贴板和并发写入。
- `verify-paint.cjs` 做像素回归，需要 Python 3 和 Pillow。最后一个参数可以指向 Obsidian 主题目录，省略时只测默认主题。
- 需要模拟键盘、鼠标输入的脚本要一个一个按顺序跑，并且让测试库窗口保持在前台。
- `perf-obsidian.cjs` 会生成指定卡片数的合成画布，以 JSON 输出打开、平移、缩放、拖动、编辑、撤销、保存的耗时，以及反复开关后残留的 DOM 和堆内存。生成的文件最后会移入废纸篓。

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
- **图片**：`folio.crop` 是显示区域，用图片宽高的比例记录（`{x, y, w, h}`，取值 0–1）；`folio.flipH` / `folio.flipV` 表示镜像；`folio.link` 和说明文字记在 `folio` 中，`folio.descH` 记录说明文字占用的高度。
- **复合卡片**：脑图存在 `folio.mm`，日历存在 `folio.notes`、`folio.days` 等字段。表格和看板的正文仍是 Markdown。卡片的 `text` 会同步写入一份可读的 Markdown，所以原生 Canvas 打开时也能看到内容。
- **连线**：端点用原生的 `fromNode`/`toNode` 和 `fromSide`/`toSide`。`folio` 里只认这几种写法：`fromT`/`toT` 是端点在那条边上的位置（0–1），`fromFloat`/`toFloat` 表示端点跟随最近的一边，`fromTopic`/`toTopic` 是脑图主题 ID，`from`/`to` 是自由端的坐标 `{x, y}`，`route` 取 `straight`、`curve` 或 `elbow`，`bend` 是弯折偏移（一个数）。
- **自由端连线**：只有一端连着卡片的连线存在文件顶层的 `folio.lines`，不放进 `edges`，以免不认识它的程序报错。

改格式时，未改动的字段要保留原文和原有顺序，未知字段也要原样保留（见 `document.js`）。

## 致谢

Folio Canvas 的设计与实现参考了 Yida Chen 的 [Director Canvas](https://github.com/yidachen-14/director-canvas)。

## 第三方代码

引入或改编其他项目的代码时，要按对方的许可保留版权声明（例如在 `THIRD_PARTY_NOTICES.md` 中列出），并在相关文件开头加注释说明来源。
