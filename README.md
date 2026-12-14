# Folio Canvas

Structured boards for Obsidian. Folio Canvas opens the `.canvas` files already in your vault and adds mind maps, Markdown tables, Kanban boards, calendars and freehand drawing, while the files stay readable by Obsidian's built-in Canvas.

> Desktop only. Available in English and Simplified Chinese.

[简体中文](#简体中文)

## Features

- Text and note cards with Obsidian's live-preview editor.
- Markdown tables that copy and paste with Excel.
- Mind maps, Kanban boards and calendars that pick up dated to-dos from other cards.
- Containers, groups, connections and pen drawing.
- Pictures with crop, captions and GIF playback; pasted screenshots become attachments.

## Getting started

1. Install **Folio Canvas** from *Settings → Community plugins* and enable it.
2. Right-click a `.canvas` file and choose **Open with Folio Canvas**.
3. Place cards from the floating toolbar. Use the split and more options menu to open the built-in Canvas. It may rewrite the file even without edits. Test on a copy first.

## Language

Open **Settings → Folio Canvas → Language** to follow Obsidian or choose English or Simplified Chinese. By default, all Chinese variants, including Traditional Chinese, use Simplified Chinese. Other languages use English.

Open boards update when you switch languages. If you are editing, finish or cancel the edit to let the board redraw. Calendars always start on Monday. Dates and name sorting follow the interface language.

New canvases and cards use the current language for their default names and headings. Switching languages leaves existing content, including swatch names and calendar titles, unchanged.

## Files and privacy

- Opening and closing a canvas in Folio without editing it leaves the file unchanged. Edits keep fields that Folio Canvas does not know.
- Damaged files open read-only. If a file changes on disk while you edit, your edits go to a conflict copy.
- Renaming or moving files and folders can scan all canvases in the vault and update references, including in closed files. For about three seconds after a rename, Folio wraps the vault’s process method to avoid duplicate Canvas link updates. Folder routing wraps the workspace leaf’s view setter when configured.
- Folio stores attachments locally and accesses the clipboard for copy and paste. It collects no telemetry and makes no direct network requests. Obsidian may load external content embedded in notes.

## Acknowledgements

Parts of the design and implementation draw on [Director Canvas](https://github.com/yidachen-14/director-canvas).

## License

[MIT](LICENSE) · Development: [CONTRIBUTING.md](CONTRIBUTING.md)

---

## 简体中文

Folio Canvas 让 Obsidian 的画布支持结构化内容：直接打开库里已有的 `.canvas` 文件，加入脑图、Markdown 表格、看板、日历和手绘，文件仍可用 Obsidian 原生画布打开。仅支持桌面端。

### 功能

- 文本和笔记卡片使用 Obsidian 的实时预览编辑器。
- Markdown 表格，可与 Excel 互相复制粘贴。
- 脑图、看板，以及能汇总其他卡片中带日期待办的日历。
- 容器、群组、连线和画笔。
- 图片裁剪、说明和 GIF 播放；粘贴的截图自动存为附件。

### 开始使用

1. 在「设置 → 第三方插件」中安装并启用 **Folio Canvas**。
2. 在文件列表右键点击画布，选择「用 Folio Canvas 打开」。
3. 从右侧浮动工具栏放置卡片。标题栏「分屏与更多选项」可切回原生画布。即使不编辑，原生画布也可能写回文件，建议先用副本测试。

### 界面语言

在「设置 → Folio Canvas → 语言」中选择跟随 Obsidian、English 或简体中文。默认跟随 Obsidian。宿主为中文（含繁体中文）时显示简体中文，其他语言显示英文。

切换后已打开的画布会刷新。正在编辑时，完成或取消编辑后再刷新。日历始终从周一开始，日期显示和名称排序跟随界面语言。

新建画布和卡片时，默认名称、标题和表头使用当时的界面语言。切换语言会保留已有内容，包括文件里保存的色卡名称和日历标题。

### 文件与隐私

- 仅用 Folio 打开和关闭画布不会改动文件。编辑时保留插件不认识的字段。
- 损坏的文件以只读方式打开；编辑期间文件被外部修改时，你的编辑会存为冲突副本。
- 改名或移动文件、文件夹时，插件会扫描库内画布并更新引用，包括未打开的画布。为减少原生画布重复写回，插件在改名后约三秒内临时包装当前库的 Vault.process。配置指定文件夹后，插件会包装 WorkspaceLeaf.setViewState 来选择打开方式。
- 附件保存在本地，复制和粘贴时使用剪贴板。插件不收集遥测数据，不主动发起网络请求。Obsidian 渲染笔记时可能加载内嵌的外部资源。

### 致谢

部分设计与实现参考了 [Director Canvas](https://github.com/yidachen-14/director-canvas)。
