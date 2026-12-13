# Folio Canvas

Structured boards for Obsidian. Folio Canvas opens the `.canvas` files already in your vault and adds mind maps, Markdown tables, Kanban boards, calendars and freehand drawing, while the files stay readable by Obsidian's built-in Canvas.

> Desktop only. The interface is in Simplified Chinese for now.

[简体中文](#简体中文)

## Features

- Text and note cards with Obsidian's live-preview editor.
- Markdown tables that copy and paste with Excel.
- Mind maps, Kanban boards and calendars that pick up dated to-dos from other cards.
- Containers, groups, connections and pen drawing.
- Pictures with crop, captions and GIF playback; pasted screenshots become attachments.

## Getting started

1. Install **Folio Canvas** from *Settings → Community plugins* and enable it.
2. Right-click a `.canvas` file and choose 「用 Folio Canvas 打开」 (Open with Folio Canvas).
3. Place cards from the floating toolbar. The title-bar button switches back to the built-in Canvas.

## Files and privacy

- Opening a canvas without editing it leaves the file unchanged. Edits keep fields that Folio Canvas does not know.
- Damaged files open read-only. If a file changes on disk while you edit, your edits go to a conflict copy.
- Vault access is used to open, save and relink canvases and to store attachments; the clipboard is read only when you paste. No network requests, no data collection.

## Acknowledgements

Folio Canvas was developed with reference to [Director Canvas](https://github.com/yidachen-14/director-canvas) by Yida Chen.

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
3. 从右侧浮动工具栏放置卡片。标题栏按钮可随时切回原生画布。

完整操作见 [使用说明](docs/使用说明.md)。

### 文件与隐私

- 只打开不编辑，文件不会有任何改动；编辑时保留插件不认识的字段。
- 损坏的文件以只读方式打开；编辑期间文件被外部修改时，你的编辑会存为冲突副本。
- 读写库内文件只用于打开、保存、更新链接和存放附件；只在粘贴时读取剪贴板。插件不联网，不收集数据。

### 致谢

设计与实现参考了 Yida Chen 的 [Director Canvas](https://github.com/yidachen-14/director-canvas)。
