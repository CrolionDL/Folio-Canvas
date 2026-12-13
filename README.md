# Folio Canvas

Folio Canvas is a structured board editor for Obsidian. It opens the `.canvas` files already in your vault (the open JSON Canvas format) and adds rich card types on top of them, while keeping the files readable by Obsidian's built-in Canvas.

> The interface is currently in Simplified Chinese. English localisation is planned. Folio Canvas runs on desktop only.

## Features

- Text, note and callout cards edited with Obsidian's live-preview Markdown editor.
- Tables stored as Markdown, with cell selection, formatting and TSV/HTML clipboard exchange (Excel-friendly).
- Mind maps with boundaries, summaries, themes and branch copy and paste.
- Kanban boards and calendars, including dated to-dos collected from other cards.
- Containers that stack cards vertically, groups, connections with free ends, and freehand drawing with pen pressure.
- Picture cards with crop, flip, captions and GIF playback; pasted screenshots and dropped files become attachments.
- Minimap, alignment and arrangement tools, background presets and grids, and configurable shortcuts.

## Getting started

1. Install **Folio Canvas** from *Settings → Community plugins → Browse* and enable it.
2. Right-click a `.canvas` file and choose 「用 Folio Canvas 打开」 (Open with Folio Canvas), or run **Folio Canvas: 打开当前画布** from the command palette. The ribbon button opens the current canvas or creates a new one.
3. Use the floating toolbar to place cards. The title-bar button switches back to Obsidian's built-in Canvas at any time.

## Your files are safe

- Opening and closing a canvas without edits leaves the file byte-for-byte unchanged. Edits rewrite only the fields they touch and keep unknown fields, key order and large numbers.
- Files with syntax errors, duplicate IDs or dangling edges open read-only.
- Data stored by other plugins, including Director Canvas, is kept as it is but not used. Boards made with Director Canvas open in Folio Canvas as plain canvas cards.
- If the file changes on disk while you edit, the version on disk is kept and your edits are saved to a conflict copy next to it.
- Folio Canvas has no telemetry and sends none of your data anywhere.

## Permissions and privacy

The community directory lists what a plugin can access. Folio Canvas uses each of these only on your device:

- **Reading and writing vault files**: to open and save canvases, store pasted images and dropped files as attachments, and update links in canvases when a file is renamed or moved.
- **Listing the files in your vault**: to let you pick a file for a file card or attachment, and to find the canvases whose links need updating after a rename.
- **The system clipboard**: to copy and paste cards, and to exchange table cells with spreadsheets such as Excel as TSV or HTML. It is read only when you paste.

Folio Canvas makes no network requests of its own and collects no data.

## Acknowledgements

Folio Canvas was developed with reference to the design and implementation of [Director Canvas](https://github.com/yidachen-14/director-canvas) by Yida Chen.

## License

[MIT](LICENSE)

## Development

See [CONTRIBUTING.md](CONTRIBUTING.md) for building, testing and releasing.

---

## 简介（中文）

Folio Canvas 是一个独立的 Obsidian 桌面画布编辑器，直接编辑库内的 JSON Canvas 文件。它的设计与实现参考了 Yida Chen 的 [Director Canvas](https://github.com/yidachen-14/director-canvas)。

## 启动

在文件列表右键点击画布，选择「用 Folio Canvas 打开」。也可以在打开画布时，从命令面板运行「Folio Canvas: 打开当前画布」，或点左侧边栏的 Folio Canvas 按钮（当前文件不是画布时新建一张）。右键文件夹选「新建 Folio 画布」可在该文件夹新建并打开。标题栏右侧的原生画布按钮（画框里两张相连的小卡片）会先提交正在编辑的内容，再用 Obsidian 的内置视图打开同一文件；旁边的分屏按钮打开 Obsidian 的面板菜单（左右分屏、上下分屏、关闭、重命名等），Folio 视图中不再单独显示 ⋯ 按钮。

## 编辑

- 在右侧浮动工具栏点击文本、表格、脑图、看板、日历或容器，再在画布点击放置。也可从工具栏直接拖放。预览和卡片以落点为中心，Esc 取消。使用键盘激活创建按钮时，新卡片居中插入。「更多」默认提供便签、提示框、待办清单、色卡、库内笔记或附件和网页链接；哪些工具放在工具栏、哪些收进「更多」以及它们的顺序，都可在设置的「新建工具」里调整。文本卡默认是卡片外观，在「边框」面板的「外观」里可切换为无框文字（文件里仍分别记为 note 和 text）。
- 双击卡片正文或选卡后按 Enter 进入编辑。文本、笔记、便签、提示框和容器正文使用 Obsidian 的实时预览编辑器，Markdown 边输入边渲染；Obsidian 不提供该编辑器时退回 Markdown 文本框。选中文字才显示格式工具栏。输入 `/` 或 `、`，可在插入点旁筛选标题、列表、待办等 Markdown 内容。Cmd/Ctrl+Enter 或点击卡外保存，Esc 取消。
- 表格使用 Markdown 保存正文。单击先选卡，再单击选格。可直接双击指定单元格进入编辑，Tab 移到下一格，Shift+Enter 在单元格内换行。表格底边和右边的加号分别追加行和列。选区工具栏可调整整张表的颜色和边框。选中单元格后，上方浮出单元格格式栏，可设粗体、斜体、对齐、底色和字号；三点和右键菜单提供行列操作。单元格显示粗体、斜体、行内代码和删除线。
- 文字类卡片里的待办框可直接点选勾选。编辑时卡片随内容增高，退出编辑时空的文字卡会自动删除，撤销可恢复。
- 选中文字类卡片后，段落左侧出现拖动手柄：在卡内拖动可调整顺序，拖到画布空白处成为新卡片，拖到另一张文本卡上并入。把一张文字卡拖到另一张文本卡上松开，也会并入为最后一段。
- 让卡片适应内容大小：选中后按 ⌥⌘F，或在「图层与尺寸」面板点「适应内容大小」，也可双击边框手柄（对边不动）。文字贴合文字，脑图、表格、图片、群组、看板等按各自内容。
- 容器里的卡片：未选中时按下会选中并拖动容器；容器选中后，从里面的卡片拖动仍移动容器，原地单击才选中那张卡片。选中容器后，悬停在两张卡片之间会出现插入线和「＋」按钮，点击即在此处添加文字；容器底边下方的「添加文字」标签在末尾添加。双击空隙也可以。表格的加行、加列按钮只在表格本身选中时出现。未选中的看板、日历按下只选中卡片，内部按钮在选中后才响应。
- 看板卡的正文是 `## 列名` 加 `- [ ] 条目`。选中后可勾选、拖动条目跨列、双击修改条目或列名、在列尾添加卡片、在末尾添加列；列标题旁的菜单可重命名、移动、清除已完成或删除列。
- 日历卡支持月视图和周视图、翻页、回到今天和锁定翻页。双击日期格或点「+」添加记事，可设颜色、重要度和完成；拖动记事可改日期，右键记事或日期格打开更多操作。其他卡片里写成 `- [ ] 内容 📅 2026-12-20` 的待办也会显示在对应日期，可在日历上勾选或拖动改期。
- 容器从上到下依次是标题、正文和卡片：正文高度跟随内容（编辑时边写边长高），卡片铺满容器内宽，改变容器宽度时卡片跟着变。双击正文或在容器工具栏选「编辑容器正文」可编辑正文；还没有正文时，双击标题下方开始写。双击卡片之间或最后一张卡片下方的空白，会在该位置插入一张无框文字并直接编辑，未输入内容就离开时自动撤回；鼠标停在这些位置会显示虚线和「双击添加文字 / 正文」提示。拖卡进入容器时，横条显示即将插入的位置。
- 点击「画笔」后拖动画布绘制。画笔栏是贴在工具栏旁、与画笔按钮对齐的竖条，依次是钢笔、荧光笔、橡皮、四档笔宽、当前颜色（点开选色）和完成。按 Esc 或点「完成绘制」退出，每次绘制或擦除可单独撤销。
- 粘贴截图或图片、从访达拖入文件时，文件存入库的附件位置并按原始比例建卡；从文件列表拖入多个文件会横排成一行。
- 选中图片卡可在「图片」面板设原尺寸或比例缩放、锁定比例、圆角、阴影和文件名显示。图片卡拖动尺寸手柄默认等比。
- 画笔模式中，起笔靠近上一笔的笔画会并入同一张笔迹卡。钢笔笔迹随数位笔压力（鼠标和触控板按速度）粗细变化，两端圆头。选中笔迹卡点「继续画」，之后每一笔都加入这张卡，缩放过的卡片也可以，Esc 退出。
- 左下角「背景」可选画布背景色（主题、纸张、浅灰、雾蓝、薄荷、淡粉，或用系统取色器自定义），并切换点阵、方格或无网格，调格距，开启吸附。按住 Option（Windows 为 Alt）拖动卡片会在落点复制一份。
- 拖动纯文本卡的四角会同时缩放字号；双击文字类卡片的尺寸手柄可让卡片贴合文字。
- 脑图「主题操作」可为选中主题添加外框或概要，并调整标题、线型、填充和覆盖范围。Shift 或 ⌘ 点击可多选主题，外框和概要会覆盖它们所在的一段兄弟主题，Delete 一起删除。选中概要按 Tab 可给概要加子主题。选中主题时 ⌘C/⌘X 复制或剪切分支（在笔记里粘贴为大纲，在画布空白处粘贴为新脑图），⌘V 把复制的分支接到选中主题下，粘贴多行文字则每行成为一个子主题。把主题拖出脑图放到画布空白处会拆成新脑图，拖到另一张脑图的主题上会并入。
- 在画布空白处粘贴多格 TSV 或 HTML 表格会创建表格。选中已有表格可从选区填充，全选后粘贴会替换整表。复制选区可得到 TSV 与 HTML。交换内容为单元格值和结构。
- 点击选择卡片，按 Shift 或 Ctrl/Cmd 加选。选择多张卡片后点击「群组」。复制群组会包含嵌套成员和内部连线；剪切按显式选区处理。点右侧「连线」后选起点和终点，也可在空白处起笔或落笔，得到一端自由的连线。选中单张卡片时四周出现连线圆点，从圆点拖到另一张卡片即可连线，拖到空白处得到自由端。同样两端（同卡片、同主题、同边）的连线不会重复创建，会改为选中已有连线。指针靠近卡片边框时可在任意位置固定端点，群组内卡片也可独立连接。点卡片正文可自动选边。点击已有连线，可拖手柄改接、调整弯折或放开端点。
- 右键菜单按对象区分：卡片（缩放至此卡片、适应内容大小、复制、剪切、粘贴、建副本、复制为纯文本、置于顶层或底层、新建相连卡片、移出容器、文件卡在新标签页打开或在文件列表中显示、文本转表格或脑图、表格转文本、删除）；多选（缩放至选区、成组、对齐与排列、统一尺寸、复制、置于顶层或底层、删除）；空白处（粘贴到此处、新建卡片图标网格、全选、适应画布、缩放至 100%、背景与网格、搜索）；连线（反向、改为直线／曲线／折线、编辑标签、删除）。各项右侧标出快捷键，带 › 的项在原处打开对应面板。
- 单字母切换工具（工具栏提示中标出）：V 选择，T 文本，S 便签，C 提示框，R 表格，M 脑图，K 看板，D 日历，U 容器，I 色卡，G 群组（有选区时直接建组），L 连线，P 画笔。
- 在 Obsidian 设置的「Folio Canvas」页可选择双击空白处和粘贴文字新建的卡片类型、新建文字卡的默认字号、清空的文本卡是保留还是自动删除（默认保留）、新连线的路径、排列间距、拖动空白处是框选还是平移、背景色、网格样式与格距、吸附，工具栏的位置、按钮大小、全部新建工具的顺序（拖动排序）以及哪些放在工具栏、哪些收进「更多」，哪些文件夹里的画布默认用 Folio 打开，以及各命令的快捷键（点按后录入，Backspace 清除）。改动立即应用到已打开的画布。
- 鼠标悬停图片时右下角出现放大按钮，点开后在画布区域内放大查看（滚轮缩放、拖动平移、Esc 退出）。「更改文件」打开系统文件选择框，双击卡片仍可直接改路径。图片的链接和说明显示为胶囊标签。
- 图片卡工具栏可裁剪（拖动裁剪框，比例预设，Enter 应用、Esc 取消）、添加说明和查看信息；「图片」面板可设尺寸、比例锁定、圆角、阴影、翻转、文件名和链接。会动的 GIF 选中后可暂停、逐帧查看和变速。
- 多选后浮动栏的「排列」面板可成行、成列、按网格整理，按名称、加入顺序、路径排序（再点一次倒序），随机排列，堆叠，以及向四个方向推齐。默认快捷键：⌥⌘N 按名称、⌥⌘A 按加入顺序、⌥⌘D 按路径、⌥⌘R 随机、⌥⌘S 堆叠，⌘ 加方向键推齐。
- 空白处左键拖动框选（设置为「平移」时改为平移，Shift 拖动框选），普通卡片相交即选，群组需完全框住；拖框时将被选中的卡片会描边提示。Shift 可追加到选区。空格加拖动或中键拖动平移。普通滚轮优先滚动卡内仍可滚动的内容，Shift 加滚轮横向滚动，Ctrl/Cmd 加滚轮缩放。
- 卡片工具栏分三段：左侧是该类卡片独有的操作，中间是字体、卡片颜色、边框和连线，右侧是图层与尺寸、建副本和删除。在设置「连线与排列」里打开「边框连线点」后，指针停在卡片边框外侧会出现连线点，按下拖出即可连线。连线选中后可拖端点或中点改形（拖动中实时预览），拖动标签可沿线移动位置。
- 空白处右键可在落点粘贴、新建或进入视图操作。左下角依次是缩放、适应、缩略图、搜索、背景、撤销和重做，各组以竖线分隔。搜索支持匹配计数与跳转，点击「缩略图」可展开或收起导航面板；缩略图按卡片实际范围缩放，视野比内容大时视野框以虚线贴着缩略图边缘。
- 选中可调整尺寸的卡片后，拖边或角上的手柄可调整大小，Shift 锁定比例。多选可通过共同外框缩放、成行成列、按网格整理及批量改色。方向键微移 1 单位，Shift 加方向键移动 10 单位。Ctrl/Cmd+D 建副本，Ctrl/Cmd+G 建组，Shift+Ctrl/Cmd+G 解组，Ctrl/Cmd+Y 重做。
- 选中卡片后，图标工具栏显示该类型的操作，菜单在触发图标旁展开。卡片边框可设线型、颜色和粗细。脑图设置提供向右、向左、左右分布、向下、向上、时间轴和大纲七种布局，主题分层区分形状、填充、边框和连线，选中节点后可单独调整形状、填充、字体、边框及分支颜色。选中节点可直接键入替换文字，或按 F2 编辑。拖动非根节点到同一张脑图的另一主题上可以改挂。选连线可改路径和线型，双击连线可编辑标签。
- 选中卡片后，工具栏中段的三个相邻图标依次是「字体与文字颜色」「卡片颜色」「边框」。字体面板同时设置字体、字号、对齐和整卡字色，卡片颜色面板只改底色，边框面板设置线型、宽度和边框色。不适用的图标会省略。多选时「批量改色」可以统一设置底色。
- 选中容器后，用「字体与文字颜色」可一次调整容器标题、正文和当前容器里的文本、便签、提示框、待办清单、表格。字体、字号和字色分别生效，每次操作可整体撤销。需要例外时，再选中子卡单独调整。文字选区已有的局部颜色保留。
- 色带分浅色、传统、大地、商务、明快、夜色、状态七组。悬停或用左右键移动焦点可试色，点击确认，移开或按 Esc 放弃当前预览。各用途在插件运行期间分别记住最近三种书签颜色。「画布白」固定为纯白，「跟随主题」恢复该类型原有的默认底色。各面板可单独恢复默认，原来的编号色、经典色和自定义色入口在「原有配色与自定义」内。
- 编辑时选中同一行内的文字，用格式栏的「选区字色」「选区高亮」只处理这段文字。先按 Esc 关闭选色面板，继续编辑。要移除局部格式，重新选中这段文字，点「跟随正文」或「清除高亮」。局部颜色保存在 Markdown 的行内 HTML `span` 中，源码模式可见；选区请避开 HTML 标签。
- 右侧工具栏「更多」里的「色卡」创建一张随机传统色的色卡。选中后点击色码可拷贝，吸管按钮打开系统取色器，底栏按钮换一种随机颜色；未命名色卡显示最接近的传统色名。「编辑色卡」可改名称、色值或从传统色网格中挑选；标准色卡的 Markdown 同步更新，便于原生 Canvas 重开。

## 已有画布

基础数据沿用 JSON Canvas 标准。读取时保留节点顺序、附件路径、旧字段、未知对象、文件级元数据和自由端连线。无改动的打开和关闭不会触发插件保存。已知字段的局部编辑复用原 JSON 文本片段。重复 ID、重复 JSON 字段、失联端点或语法损坏会进入只读视图。保存发现磁盘内容与编辑基线冲突时，原文件留给外部修改，本地编辑自动保存为同目录的冲突副本。

本版本实现结构化编辑的主要工作流。表格公式及 Excel 样式不在剪贴板交换范围。导出功能暂缓。其他插件写入的字段（包括 Director Canvas 的 `vc` 字段）会原样保留，但不会被识别：用 Director Canvas 制作的画布在 Folio 中按普通 JSON Canvas 卡片显示。原生 Canvas 或其他插件再次保存时，JSON 的排版由它们各自决定。

## 权限与隐私

社区目录会列出插件能访问的内容。Folio Canvas 只在本机使用这些权限：

- **读写库内文件**：打开和保存画布，把粘贴的图片和拖入的文件存为附件，文件重命名或移动后更新画布里的链接。
- **列出库内文件**：为文件卡片或附件选择文件，以及在重命名后找出需要更新链接的画布。
- **系统剪贴板**：复制粘贴卡片，与 Excel 等表格软件以 TSV 或 HTML 交换单元格。只在你粘贴时读取。

Folio Canvas 自身不发起网络请求，也不收集任何数据。

## 参与开发

构建、测试、桌面回归和发版流程见 [CONTRIBUTING.md](CONTRIBUTING.md)。
