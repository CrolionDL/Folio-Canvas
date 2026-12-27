<img src="assets/logo.svg" alt="Folio Canvas" width="80" height="80" />

# Folio Canvas

Turn your existing Obsidian `.canvas` files into a visual workspace for thinking, planning, and sketching — with **mind maps, Markdown tables, Kanban boards, calendars, containers, and freehand drawing** on the same board, without breaking your original files.

[简体中文](#简体中文)

![Folio Canvas overview](assets/hero-board.png)

## Highlights

### Drag paragraphs to split and merge
Working through rough notes? Grab any paragraph handle and drop it onto empty space to spin off a new card, or drop it onto another note to merge them seamlessly.

![Drag paragraphs to split and merge](assets/demo-drag-split.gif)

### Turn ideas into mind maps
Build structured branches right on the canvas, group topics with boundaries and summaries, switch between 7 layouts and 12 themes, or drag any branch out onto the board to make it its own mind map.

![Mind map boundaries, layouts, and themes](assets/demo-mindmap.gif)

### Edit Markdown tables — and paste from Excel
Paste a range straight from Excel or Google Sheets to create a clean Markdown table. Edit cells inline, highlight statuses with fill colors, and add rows or columns with one click.

![Paste and style Markdown tables](assets/demo-table.gif)

### Plan tasks & multi-day schedules on calendars
Add a single due date or a multi-day span right from any checklist or text card — hover a to-do row to open the built-in date picker (with Today / Tomorrow / Next week presets and optional end date), or type `@2026-12-18` / `@2026-12-15~2026-12-20` directly (legacy Tasks `📅 2026-12-18` syntax is preserved as-is). Dates render in place as clickable pills without duplicating text.

- **Continuous multi-day bars** — Both dated to-dos and calendar events support start–end ranges, drawn as continuous bars across days and weeks.
- **Direct calendar manipulation** — Drag a bar to shift the entire span, drag its start or end edge (`ew-resize`) to extend or shorten it with live bar-length preview, click any single-day or multi-day task to adjust or clear its dates, and check items off in sync with the source card.
- **Selective multi-calendar binding** — Unlinked to-do cards appear on every calendar by default; connect a card to one or more specific calendars with lines and its tasks show only on those bound calendars.

![Calendar task sync and selective binding](assets/demo-calendar.gif)

### Organize cards effortlessly with containers
Drop loose cards into a container to stack and align them vertically in any order — resize the container and every card inside adjusts together, or style all text cards in one click.

![Container auto-stacking](assets/demo-container.gif)

### Sketch and annotate directly on the board
Pick up the **Pen** or **Highlighter** to underline key points, circle priorities, or sketch quick flows right over your cards — with smooth stroke width, easy erasing, and full undo support.

![Freehand pen and highlighter annotations](assets/demo-drawing.gif)

## 17 card types at a glance

Everything lives on one infinite board. A **Note** stores text directly in the canvas, while a **Vault note** links to a Markdown file in your vault.

| Card | What you can do |
| --- | --- |
| **Note** | Write Markdown with Obsidian’s live preview, check off tasks, and drag paragraphs to reorder, split, or merge. |
| **Text** | Add borderless headings, labels, and callout captions anywhere on the board with custom font, size, and alignment. |
| **Sticky note** | Capture quick reminders on colored cards with customizable background, corners, and shadows. |
| **Callout** | Spotlight key decisions or warnings using standard Obsidian callout syntax such as `> [!tip]`. |
| **Checklist** | Track Markdown to-dos on the canvas with an inline date & range picker (`@YYYY-MM-DD`, `@start~end`, or `📅`) that renders clickable date pills and syncs with calendars. |
| **Table** | Edit cells inline, resize or color cells, add rows and columns, and copy/paste ranges with Excel or Google Sheets. |
| **Mind map** | Grow branches from an outline, collapse or detach topics, merge detached maps back onto any topic, add boundaries and summaries, and pick from 7 layouts and 12 themes. |
| **Kanban** | Create and reorder columns, drag tasks across stages, and check items off — all stored cleanly as Markdown. |
| **Calendar** | Switch between week and month views, create single-day or multi-day events, drag bars to move or resize spans with live preview, and selectively collect tasks via connections. |
| **Vault note** | Embed an existing Markdown note from your vault (title, body, or both) and open the source note in one click. |
| **Other attachment** | Preview PDFs and Bases, play audio and video inline, or display compact file cards based on file type. |
| **Image** | Crop, flip, lock aspect ratio, add captions, zoom in with a lightbox viewer, and control GIF playback speed. |
| **Web link** | Turn a URL into a preview card with the page’s title, summary, and cover, and choose how much of the address to show. |
| **Container** | Stack cards in a neat vertical flow, insert new text between cards, and style all text cards inside together. |
| **Group** | Keep related cards moving together while preserving their layout; nest groups and double-click to edit cards inside. |
| **Color swatch** | Pick or generate colors, name and annotate them, and copy hex codes with a click. |
| **Drawing** | Sketch with pen and highlighter, adjust stroke width and color, erase strokes, or continue an existing drawing anytime. |

## Getting started

1. Install and enable **Folio Canvas** in Obsidian (**Settings → Community plugins**).
2. Right-click any `.canvas` file and choose **Open with Folio Canvas**.
3. Place cards from the floating toolbar, or double-click empty space to create your default card.

> **Tip:** Want certain folders to open in Folio Canvas automatically? Add them under **Settings → Folio Canvas → General**. You can also switch back to Obsidian’s built-in Canvas from the tab’s **More options** menu (test on a copy first, as the built-in Canvas may rewrite files even without edits).

## Make it yours

- **Custom toolbar & shortcuts** — Drag tools between the floating toolbar and the **More** menu, and remap any shortcut to match your workflow.
- **Per-card defaults with live preview** — Set your preferred colors, fonts, layouts, and initial sizes for each of the 17 card types before you create them.
- **Independent canvas theme & color schemes** — Toggle Light/Dark mode for the canvas alone, and switch between Folio’s curated Warm Stone palette (light & dark) or Obsidian style following your theme accent.
- **English & Simplified Chinese** — Follows Obsidian’s interface language by default, or switch manually in settings.
- **Clean Excel tables in notes** — Obsidian adds an empty header row to cells pasted from Excel. Turn on the fix in **Settings → Folio Canvas → Advanced** to use the first row as the header.

## Compatible & private by design

- **Non-destructive `.canvas` files** — Opening and closing a board without editing leaves your file untouched. Edits preserve any unknown fields from other tools, and renaming or moving files in your vault keeps canvas links up to date.
- **Built-in safety nets** — Damaged files open safely in read-only mode. If a file is modified externally while you are editing, your changes are saved to a conflict copy so nothing is lost.
- **Local storage** — Attachments stay in your vault, with zero telemetry.
- **Network use** — When you add a web link, change its address, or choose **Get preview**, Folio requests that page and its cover image to show a preview, and saves the cover in your vault. It makes no other requests of its own, and showing a saved preview needs no connection. Turn automatic previews off in **Settings → Folio Canvas → General**.
- **Vault access** — Folio lists files and folders for pickers. When you rename or move files or folders, it checks canvas references across the vault and can update affected boards even when they are closed.
- **Clipboard** — Folio reads the clipboard when you paste and writes to it when you copy or cut. Copied cards can include their contents and file paths. Folio does not monitor the clipboard in the background or upload its contents.

## Acknowledgements

Parts of the design and implementation draw on [Director Canvas](https://github.com/yidachen-14/director-canvas).

## License

[MIT](LICENSE) · Development & contributing: [CONTRIBUTING.md](CONTRIBUTING.md)

---

## 简体中文

[English](#folio-canvas)

**Folio Canvas** 是适用于 Obsidian 桌面端的画布插件。直接打开库里已有的 `.canvas` 文件，就能在同一张画布上使用 **思维导图、Markdown 表格、看板、日历、容器和自由手绘**，随时整理想法、推进项目，同时无损兼容原有文件。

![Folio Canvas 总览](assets/hero-board.png)

### 核心亮点

#### 段落拖拽，随手拆分与合并
整理零散笔记时，不必反复复制粘贴：选中文本卡后，直接拖动任意段落左侧的手柄，拖到空白处立即拆成新卡片，拖进另一张卡片即可合并。

![段落拖拽拆分与合并](assets/demo-drag-split.gif)

#### 大纲变脑图，自由切换布局与主题
在画布上快速生长思维导图分支，为重点分支加上外框与概要；支持 7 种布局与 12 套主题一键切换，也能把任意分支直接拖出拆成独立脑图。

![脑图外框、布局与主题切换](assets/demo-mindmap.gif)

#### 可编辑 Markdown 表格，与 Excel 顺滑互贴
从 Excel 或在线表格复制选区，在画布上粘贴即可生成整洁的 Markdown 表格。支持单元格直接编辑、底色标注状态，以及一键增删行列。

![粘贴并美化 Markdown 表格](assets/demo-table.gif)

#### 日历与待办深度联动：跨天通栏、边缘拉伸与定向绑定
在任意待办清单或文字卡中，悬停待办行即可点击日历图标打开日期与范围选择器（支持「今天 / 明天 / 下一周」预置赋值与选填结束日期），也可直接手写 `@2026-12-18` 或 `@2026-12-15~2026-12-20`（同时无损兼容 Tasks 插件的 `📅 2026-12-18` 写法）。正文里的日期标记会就地渲染为简洁的可点击胶囊，不与文本重复。

- **连续跨天通栏条** — 待办任务与日历日程均支持起止日期范围，在月视图与周视图中以连续通栏条跨越格间缝隙、跨周自动续接。
- **日历内直接交互** — 拖动通栏条中间可整段平移并实时预览移动轨迹；拖动首尾边缘（出现双向箭头）可直接拉长或缩短天数并实时预览胶囊长度变化；单击任意单日或跨天任务即可弹窗改期、扩展范围或清除日期，勾选完成态实时双向同步回源卡片。
- **多日历连线定向绑定** — 未连线的待办卡片默认汇总到所有开启收集的日历；将待办卡片连线到 1 个或多个指定日历时，其待办仅出现在被连线的这几个日历上。

![日历汇总待办与连线定向绑定](assets/demo-calendar.gif)

#### 容器自动排版，随时拖拽整理顺序
把零散卡片拖进容器，即可按落点自动纵向对齐并调整顺序；调整容器宽度时内部卡片同步适配，还能一键统一设置容器内文字卡片的字体样式。

![容器自动排版](assets/demo-container.gif)

#### 自由手绘与荧光笔批注
随时拿起右侧的**画笔**或**荧光笔**，在卡片上方画箭头、圈出重点或高亮关键结论——支持笔宽与颜色调节、橡皮擦除，以及随时回到已有笔迹上继续绘制。

![自由手绘与荧光笔批注](assets/demo-drawing.gif)

### 17 种卡片一览

所有内容都在同一张画布上协同工作。其中，**文本**卡片将内容直接保存在画布中，**库内笔记**则引用库里已有的 Markdown 文件。

| 卡片 | 你可以用它来 |
| --- | --- |
| **文本** | 使用 Obsidian 实时预览编写 Markdown，直接勾选待办，拖动段落即可排序、拆分或合并。 |
| **无框文字** | 在画布任意位置放置标题、标签与旁注，自由调整字体、字号与对齐方式。 |
| **便签** | 用明快的彩色卡片记录灵感与提醒，支持自定义底色、圆角与阴影。 |
| **提示框** | 使用 `> [!tip]` 等标准 Obsidian 提示框语法，突出显示关键结论或注意事项。 |
| **待办清单** | 在画布上管理 Markdown 任务清单，悬停即可点开日期/范围选择器（`@YYYY-MM-DD`、`@开始~结束` 或兼容 `📅`），正文就地渲染可点击日期胶囊并与日历双向同步。 |
| **表格** | 单元格内直接编辑、调整对齐与底色、一键增删行列，并与 Excel 双向复制粘贴选区。 |
| **脑图** | 从大纲生成分支，支持折叠、拖拽拆分支与整图并回指定节点、添加外框和概要，提供 7 种布局与 12 套主题。 |
| **看板** | 自定义列名与顺序，跨列拖动任务卡片、勾选完成状态，底层以纯 Markdown 存储。 |
| **日历** | 切换周视图与月视图，支持单日/跨天日程与待办连续通栏条、整段平移与边缘拉伸实时预览，以及按连线定向汇总待办。 |
| **库内笔记** | 嵌入库内已有 Markdown 笔记（可只显示标题、正文或两者），一键跳转到源笔记。 |
| **其他附件** | 内嵌预览 PDF 与 Base 文件，直接播放音视频，或按文件类型显示简洁的文件卡片。 |
| **图片** | 支持裁剪、翻转、锁定比例、添加说明、点击放大预览，并可控制 GIF 暂停与变速播放。 |
| **网页链接** | 将网址生成带标题、简介和封面的预览卡片，并可选择显示域名、标题以及完整或简化的链接。 |
| **容器** | 将多张卡片自动纵向排布，在间隙快速插入文字，并统一调整容器内文字卡片的字体样式。 |
| **群组** | 保持组内卡片的相对位置并整体移动，支持多层嵌套，双击即可直接编辑组内卡片。 |
| **色卡** | 选取或随机生成配色，记录名称与说明，点击色值即可一键复制。 |
| **手绘** | 使用钢笔与荧光笔在画布上自由批注与速写，随时擦除或继续绘制已有笔迹。 |

### 几步上手

1. 在 Obsidian「设置 → 第三方插件」中安装并启用 **Folio Canvas**。
2. 在文件列表右键点击任意 `.canvas` 文件，选择「用 Folio Canvas 打开」。
3. 从右侧浮动工具栏拖放或点击新建卡片，也可以直接双击画布空白处快速创建。

> **小提示：** 在「设置 → Folio Canvas → 常规」中可指定某些文件夹默认用 Folio Canvas 打开。如需切回 Obsidian 原生画布，可点击标签页右上角「分屏与更多选项」切换（原生画布即使不编辑也可能写回文件，建议先用副本测试）。

### 按你的习惯定制

- **自由定制工具栏与快捷键** — 常用工具放外面、低频工具收进「更多」，并支持自定义所有命令快捷键。
- **17 种卡片专属默认样式** — 带实时效果预览，提前配好你喜欢的字号、底色、表格尺寸或脑图主题。
- **独立画布主题与双风格配色** — 画布可独立切换浅色/深色模式，配色支持 Folio 官方暖纸灰（浅/深色独立调校）或 Obsidian 风格（跟随当前主题）。
- **中英文界面** — 默认跟随 Obsidian 语言，也可在设置中手动切换。
- **笔记里正常粘贴 Excel 表格** — Obsidian 会给从 Excel 粘贴的单元格多加一行空标题。在「设置 → Folio Canvas → 高级」开启修复后，首行直接作为标题。

### 文件安全与隐私承诺

- **无损兼容 `.canvas` 文件** — 只看不改不会改动原文件；编辑时完整保留其他工具写入的未知字段；库内改名或移动文件时自动同步画布中的引用。
- **多重防丢保护** — 遇到损坏文件时自动只读打开；若编辑期间文件被外部修改，本地改动会自动保存为同目录冲突副本，避免覆盖丢失。
- **本地保存** — 所有附件均保存在你的本地库中，不收集任何遥测数据。
- **联网说明** — 添加网页链接、修改网址或选择「获取预览」时，插件会请求该网页及其封面图来生成预览，封面保存到库中。插件自身不发起其他网络请求，已保存的预览离线也能显示。可在「设置 → Folio Canvas → 常规」中关闭自动预览。
- **文件访问** — 选择文件或文件夹时，插件会列出库中的相应条目。重命名或移动文件、文件夹时，插件会检查全库画布的引用，并更新受影响的画布，包括未打开的画布。
- **剪贴板** — 粘贴时读取剪贴板，复制或剪切时写入剪贴板。复制的卡片可能包含正文和文件路径。插件不会在后台持续读取剪贴板，也不会上传剪贴板内容。

### 致谢

部分设计与实现参考了 [Director Canvas](https://github.com/yidachen-14/director-canvas)。

### 开源协议

[MIT](LICENSE) · 参与开发与构建说明：[CONTRIBUTING.md](CONTRIBUTING.md)
