# Folio Canvas

Folio Canvas is a desktop plugin for Obsidian. Open an existing `.canvas` file, arrange notes and files on the same board, and connect related ideas. You can turn an outline into a mind map, track work on a Kanban board, and see dated tasks on a calendar.

[简体中文](#简体中文)

## Working on the canvas

- **Navigate and select.** By default, drag on empty space to select cards. Hold Space and drag to pan. Double-click empty space to create a card of your preferred type.
- **Connect and arrange.** Draw curved, straight or elbow connections. Line cards up in a row, column or grid, or sort them by name, file path or the order in which you added them.
- **Reuse content.** Drag a paragraph onto the canvas to make a separate card or into another note to merge it. Paste a spreadsheet range as an editable table or a screenshot as a local attachment.

## Card types

The **Cards** settings page groups 17 card types by purpose. A **Note** stores its text in the canvas. A **Vault note** points to a Markdown file in your vault.

| Category | Card type | What you can do |
| --- | --- | --- |
| Text | Note | Write and edit Markdown in Obsidian’s live preview. Drag paragraphs to reorder or separate them. |
| Text | Text | Place borderless headings, labels and annotations beside other cards. Adjust the font, size and alignment. |
| Text | Sticky note | Capture a short reminder on a colored card. Choose the background, corners and shadow. |
| Text | Callout | Highlight a warning or decision. Use Obsidian callout syntax such as `> [!tip]` to format the message. |
| Text | Checklist | Add Markdown tasks, check them off on the board and include due dates for the calendar. |
| Structured | Table | Edit cells, insert or delete rows and columns, set alignment and cell colors, and exchange ranges with Excel. The table is stored as Markdown. |
| Structured | Mind map | Build branches from an outline, move or collapse topics, and add boundaries and summaries. Choose from 7 layouts and 12 themes. |
| Structured | Kanban | Name and reorder columns, drag tasks between them and mark items complete. Column headings and tasks are stored as Markdown. |
| Structured | Calendar | Switch between week and month views. Add events, set priorities and show dated tasks from other text cards on the same canvas. |
| Files and links | Vault note | Show the title, body or both. Open the source note in the current tab or a new one. |
| Files and links | Other attachment | Embed PDFs and Bases, play audio and video, or show a compact file card. Choose the display mode by file type. |
| Files and links | Image | Crop or flip the displayed image, lock its aspect ratio, add a caption and control GIF playback. |
| Files and links | Web link | Open a URL from a card. Choose whether to show the domain, an available title and a full or shortened address. |
| Other | Container | Keep cards in a vertical sequence. Insert or reorder cards and apply typography to the text cards inside. |
| Other | Group | Move related cards together while keeping their relative positions. Nest groups and edit individual cards inside them. |
| Other | Color swatch | Pick or generate a color, give it a name and description, and copy its hex code. |
| Other | Drawing | Sketch with a pen or highlighter, adjust stroke width and color, erase strokes and continue an existing sketch. |

To put a task on the calendar, add a line such as `- [ ] Review draft 📅 2026-12-18` to a text card on the same canvas. With task collection enabled, it appears on December 18. To keep a card's tasks on one calendar when the canvas has several, draw a line between the card and that calendar: a connected card's tasks show only on the calendars it connects to.

## Getting started

1. Install **Folio Canvas** from *Settings → Community plugins* and enable it.
2. Right-click a `.canvas` file and choose **Open with Folio Canvas**.
3. Place cards from the floating toolbar. Use the split and more options menu to open the built-in Canvas. It may rewrite the file even without edits. Test on a copy first.

## Settings

- **General** sets the interface language, the card created by double-clicking and how pasted text is handled.
- **Cards** lets you preview each type and set defaults for new cards. Existing cards and copies keep their settings. Sample content stays in the preview. The table row count includes the header. Pasted ranges keep their original dimensions.
- **Canvas** controls connections, arrangement spacing, navigation, colors and the grid.
- **Toolbar** lets you reorder tools and move them between the toolbar and the **More** menu by dragging or using buttons.
- **Hotkeys** lets you find commands by name or key and change their shortcuts.
- **About** shows the plugin version and author.

## Language

Open **Settings → Folio Canvas → General → Language** to follow Obsidian or choose English or Simplified Chinese. By default, all Chinese variants, including Traditional Chinese, use Simplified Chinese. Other languages use English.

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

Folio Canvas 是适用于 Obsidian 桌面端的画布插件。直接打开库里已有的 `.canvas` 文件，就能在同一张画布上整理笔记、引用文件、连接想法。你可以把大纲转成脑图，用看板跟进任务，再通过日历查看到期事项。

### 画布操作

- **选择与移动**　默认按住鼠标左键在空白处拖动可框选卡片，按住空格键拖动可平移画布。双击空白处可新建预设类型的卡片。
- **连线与排列**　用曲线、直线或折线连接卡片。选中多张卡片后，可以排成一行、一列或网格，也可以按名称、加入顺序或文件路径排序。
- **整理已有内容**　把段落拖到画布空白处可拆成独立卡片，拖进另一张文本卡片可合并内容。从 Excel 复制的单元格区域可粘贴成可编辑表格，粘贴的截图会保存为本地附件。

### 卡片类型

「卡片」设置页将 17 种卡片分为 4 类。其中，「文本」的内容保存在画布里，「库内笔记」引用库中已有的 Markdown 文件。

| 分类 | 卡片类型 | 主要能力 |
| --- | --- | --- |
| 文字 | 文本 | 使用 Obsidian 实时预览编辑 Markdown，拖动段落调整顺序或拆分内容。 |
| 文字 | 无框文字 | 在画布上放置标题、标签和旁注，可调整字体、字号和对齐方式。 |
| 文字 | 便签 | 用有底色的卡片记录临时想法或提醒，可调整背景色、圆角和阴影。 |
| 文字 | 提示框 | 突出显示注意事项或关键结论，支持 `> [!tip]` 等 Obsidian 提示框语法。 |
| 文字 | 待办清单 | 添加 Markdown 任务，直接在画布上勾选完成，填写到期日期后可在日历中查看。 |
| 结构 | 表格 | 编辑单元格、增删行列、调整对齐和底色，与 Excel 双向复制粘贴选区。表格正文以 Markdown 保存。 |
| 结构 | 脑图 | 从大纲生成分支，移动或折叠主题，添加外框和概要。提供 7 种布局和 12 种主题样式。 |
| 结构 | 看板 | 自定义列名和顺序，跨列拖动任务，勾选完成状态。列标题和任务以 Markdown 保存。 |
| 结构 | 日历 | 切换周视图和月视图，添加日程、标记重要程度，汇总同一画布其他文字卡片中带日期的待办。 |
| 文件与链接 | 库内笔记 | 选择显示标题、正文或两者，在当前标签页或新标签页中打开源笔记。 |
| 文件与链接 | 其他附件 | 嵌入 PDF 和 Base 文件，播放音频和视频。可按附件类型选择嵌入预览或仅显示文件卡片。 |
| 文件与链接 | 图片 | 裁剪或翻转画布中的图片，锁定宽高比、添加说明，控制 GIF 播放。 |
| 文件与链接 | 网页链接 | 点击卡片打开网页，可选择显示域名、已有标题，以及完整或简化的网址。 |
| 其他 | 容器 | 将卡片纵向排列，在指定位置插入或调整顺序，统一设置容器内文字卡片的字体样式。 |
| 其他 | 群组 | 保留卡片之间的相对位置并整体移动，支持嵌套群组，也可以单独编辑组内卡片。 |
| 其他 | 色卡 | 选取或随机生成颜色，记录名称和说明，复制十六进制色值。 |
| 其他 | 手绘 | 用钢笔或荧光笔绘制，调整笔宽和颜色，擦除笔画，或在已有手绘上继续绘制。 |

例如，在文字卡片中写下 `- [ ] 评审初稿 📅 2026-12-18`，同一画布上的日历开启待办汇总后，就能在 12 月 18 日看到这项任务。画布上有多个日历时，用连线把卡片连到某个日历，这张卡片的待办就只出现在相连的日历上。

### 开始使用

1. 在「设置 → 第三方插件」中安装并启用 **Folio Canvas**。
2. 在文件列表右键点击画布，选择「用 Folio Canvas 打开」。
3. 从浮动工具栏放置卡片。标题栏「分屏与更多选项」可切回原生画布。即使不编辑，原生画布也可能写回文件，建议先用副本测试。

### 设置

- **常规**　选择界面语言，设置双击空白处新建的卡片类型和粘贴文本的处理方式。
- **卡片**　按类型预览并设置新建卡片的默认值。已有卡片和副本保留原样，示例内容只用于预览。表格总行数包含表头，粘贴表格时保留来源的行列数。
- **画布**　设置连线、排列间距、画布操作、配色和网格。
- **工具栏**　拖动或点击按钮调整工具顺序，在工具栏与「更多」菜单之间移动工具。
- **快捷键**　按命令名称或按键搜索，修改快捷键。
- **关于**　查看插件版本和作者信息。

### 界面语言

在「设置 → Folio Canvas → 常规 → 语言」中选择跟随 Obsidian、English 或简体中文。默认跟随 Obsidian。宿主为中文（含繁体中文）时显示简体中文，其他语言显示英文。

切换后已打开的画布会刷新。正在编辑时，完成或取消编辑后再刷新。日历始终从周一开始，日期显示和名称排序跟随界面语言。

新建画布和卡片时，默认名称、标题和表头使用当时的界面语言。切换语言会保留已有内容，包括文件里保存的色卡名称和日历标题。

### 文件与隐私

- 仅用 Folio 打开和关闭画布不会改动文件。编辑时保留插件不认识的字段。
- 损坏的文件以只读方式打开；编辑期间文件被外部修改时，你的编辑会存为冲突副本。
- 改名或移动文件、文件夹时，插件会扫描库内画布并更新引用，包括未打开的画布。为减少原生画布重复写回，插件在改名后约三秒内临时包装当前库的 Vault.process。配置指定文件夹后，插件会包装 WorkspaceLeaf.setViewState 来选择打开方式。
- 附件保存在本地，复制和粘贴时使用剪贴板。插件不收集遥测数据，不主动发起网络请求。Obsidian 渲染笔记时可能加载内嵌的外部资源。

### 致谢

部分设计与实现参考了 [Director Canvas](https://github.com/yidachen-14/director-canvas)。
