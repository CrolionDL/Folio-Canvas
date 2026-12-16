"use strict";
// Writes a canvas that shows every slot of the official Folio colour scheme, each labelled with a code
// (A1, B3, …) to talk about it by. Switch Obsidian between light and dark to compare the two official
// sets; set the colour scheme to "Follow theme" to see the theme's colours.
//
//   node tools/palette-board.cjs "/path/to/TestVault/展示/配色/Folio 官方配色.canvas" [--force]
//
// An existing canvas is left alone unless --force is given, so edits made on the board survive.
const fs = require("node:fs");
const path = require("node:path");

const target = process.argv[2];
if (!target || !path.isAbsolute(target) || !target.endsWith(".canvas"))
  throw Error("Pass the absolute path of the .canvas file to write.");
if (fs.existsSync(target) && !process.argv.includes("--force"))
  throw Error("The canvas exists. Pass --force to replace it.");

const nodes = [];
const edges = [];
const W = 170, H = 100, STEP = 190, PAD = 20;
const node = (id, x, y, width, height, text, extra = {}) => {
  const { folio, ...rest } = extra;
  nodes.push({ id, type: "text", x, y, width, height, text, ...rest, folio: { kind: "note", ...folio } });
};
const group = (id, x, y, width, height, label) => nodes.push({ id, type: "group", x, y, width, height, label });
const line = (id, from, to, color, palette, label) => edges.push({
  id, fromNode: from, fromSide: "bottom", toNode: to, toSide: "top",
  ...(color ? { color } : {}), ...(palette ? { folio: { palette } } : {}), ...(label ? { label } : {}),
});
const lineEnd = (id, x, y, text) => node(id, x, y, W, 44, text, { folio: { kind: "text" } });
// Markdown cards would read "#E9F0F7" as a tag: escape the hash there (text cards show text as it is).
const md = (text) => text.replace(/#([0-9A-F]{6})\b/g, "\\#$1");

node("intro", 0, 0, 1180, 130, [
  "# Folio 官方配色展示",
  "切换 Obsidian「外观」的浅色、深色，对比两套官方值。设置「配色」→「配色方案」切到「跟随主题」可看主题取色。",
  "每个颜色标有编号（如 B3），沟通时说编号即可。色值写作「浅色 / 深色」。",
].join("\n"));

// A. Colours with a meaning.
let top = 210;
group("A", 0, top, 1780, 880, "A 有含义的颜色");
const day = (d) => "2026-12-" + String(d).padStart(2, "0");
const notes = [[8, "A1-低 选题会", "low"], [15, "A1-中 交稿", "medium"], [22, "A1-高 发布", "high"]];
nodes.push({
  id: "A1", type: "text", x: PAD, y: top + 30, width: 620, height: 500,
  text: "### 📅 A1 日历重要程度\n" + notes.map(([d, text]) => `- ${day(d)} ${text}`).join("\n"),
  folio: {
    kind: "calendar", title: "A1 日历重要程度", anchor: "2026-12-01",
    notes: notes.map(([d, text, importance], i) => ({ id: "a1-" + i, date: day(d), text, importance })),
    days: { [day(9)]: { importance: "low" }, [day(16)]: { importance: "medium" }, [day(23)]: { importance: "high" } },
  },
});
node("A1-values", 660, top + 30, 360, 200, md([
  "**A1 日历重要程度**",
  "低 #3B82F6 / #60A5FA",
  "中 #D97706 / #F59E0B",
  "高 #DC2626 / #F87171",
  "跟随主题：蓝 / 橙 / 红",
].join("\n")));
node("A2-values", 660, top + 250, 360, 160, [
  "**A2 看板列色**",
  "按列的位置轮换，第 7 列回到 A2-1。",
  "列底是该色与背景的淡混合。",
].join("\n"));
const lanes = [["A2-1 灰", "#7C8798", "#8B95A5"], ["A2-2 蓝", "#3B82F6", "#60A5FA"], ["A2-3 绿", "#22A06B", "#34C083"],
  ["A2-4 琥珀", "#D97706", "#F2B33D"], ["A2-5 紫", "#8B5CF6", "#A78BFA"], ["A2-6 红", "#E5484D", "#F87171"]];
nodes.push({
  id: "A2", type: "text", x: PAD, y: top + 560, width: 1740, height: 300,
  text: md(lanes.map(([name, day, night]) => `## ${name}\n- [ ] 浅色 ${day}\n- [ ] 深色 ${night}`).join("\n\n")),
  folio: { kind: "kanban" },
});

// B. Soft numbered colours 1–6 and graphite, with their lines.
top = 1170;
const soft = [["白", "#FFFFFF", "#26282C", "#90949C", "#D6D9DF"], ["灰", "#F2F3F5", "#303339", "#91959E", "#C4C8D0"],
  ["雾蓝", "#E9F0F7", "#293646", "#7E98AE", "#AFC4D8"], ["灰绿", "#ECF3EE", "#293A32", "#7D9986", "#B0C9B8"],
  ["灰紫", "#F1EEF7", "#353144", "#9A8EB3", "#C2B7D6"], ["暖沙", "#F8F2E9", "#3E3828", "#A49076", "#D8C5AB"]];
group("B", 0, top, PAD * 2 + STEP * 7 - 20, 300, "B 编号色 1–6（浅色组）与石墨灰");
soft.forEach(([name, day, night, lineDay, lineNight], i) => {
  const x = PAD + i * STEP;
  node("B" + (i + 1), x, top + 30, W, H, md(`**B${i + 1} ${name}**\n卡 ${day} / ${night}`), { color: String(i + 1) });
  lineEnd("BL" + (i + 1), x, top + 220, `线 ${lineDay} / ${lineNight}`);
  line("b-line-" + (i + 1), "B" + (i + 1), "BL" + (i + 1), String(i + 1), "light");
});
node("B7", PAD + 6 * STEP, top + 30, W, H, md("**B7 石墨灰**\n卡 #EDEDED / #2E2E2E"), { color: "#595959" });
lineEnd("BL7", PAD + 6 * STEP, top + 220, "线 #595959 / #8A8A8A");
line("b-line-7", "B7", "BL7", "#595959", "light");

// C. Classic six.
top = 1550;
const classic = [["红", "#E95854"], ["橙", "#E69035"], ["黄", "#D3AD28"], ["绿", "#45A66A"], ["青", "#36A9AE"], ["紫", "#9866D9"]];
group("C", 0, top, PAD * 2 + STEP * 6 - 20, 300, "C 经典六色");
classic.forEach(([name, value], i) => {
  const x = PAD + i * STEP;
  node("C" + (i + 1), x, top + 30, W, H, md(`**C${i + 1} ${name}**\n${value}\n卡片与背景混合`), { color: String(i + 1), folio: { palette: "classic" } });
  lineEnd("CL" + (i + 1), x, top + 220, "线 " + value);
  line("c-line-" + (i + 1), "C" + (i + 1), "CL" + (i + 1), String(i + 1));
});

// D. Defaults.
top = 1930;
const dx = [PAD, PAD + 330, PAD + 520, PAD + 710, PAD + 900];
const DH = 130;
group("D", 0, top, dx[4] + 260 + PAD, 250, "D 默认外观");
node("D1", dx[0], top + 60, W, DH, "**D1 普通卡片**\n跟随 Obsidian 背景");
node("D2", dx[1], top + 60, W, DH, md("**D2 便签**\n纸 #FFE68D / #4F4422\n字 #3D321D / #F5E6AE"), { folio: { kind: "sticky" } });
node("D3", dx[2], top + 60, W, DH, "**D3 标注卡**\n跟随 Obsidian 强调色", { folio: { kind: "callout" } });
node("D4", dx[3], top + 60, W, DH, "D4 文字卡\n透明底", { folio: { kind: "text" } });
group("D5", dx[4], top + 60, 260, DH, "D5 默认边框");
node("D5-values", dx[4] + 10, top + 100, 240, 44, "#595959 / #7A7A7A", { folio: { kind: "text" } });
edges.push({ id: "D6", fromNode: "D1", fromSide: "right", toNode: "D2", toSide: "left", label: "D6 默认连线" });

// E. Status tones of the Folio palette.
top = 2240;
const status = [["待办", "#E9EBEF", "#2F3238"], ["进行中", "#CDE4FF", "#1F3550"], ["评审中", "#E3D7FC", "#33294D"], ["已完成", "#CCECD8", "#1E3B2A"],
  ["有风险", "#FFE4A6", "#45391A"], ["受阻", "#F9CDD0", "#4A2328"], ["暂停", "#EEDACA", "#3F3127"], ["归档", "#D6DCE3", "#2E333A"]];
group("E", 0, top, PAD * 2 + STEP * 8 - 20, 160, "E 色板·状态组");
status.forEach(([name, day, night], i) => node("E" + (i + 1), PAD + i * STEP, top + 30, W, H,
  md(`**E${i + 1} ${name}**\n${day} / ${night}`), { color: day, folio: { palette: "folio-v1" } }));

// F. The classic mind map theme.
top = 2480;
group("F", 0, top, 760, 360, "F 脑图「经典」主题");
const root = { id: "f-root", text: "F 根 #6B8CF7", children: classic.map(([name], i) => ({ id: "f-" + (i + 1), text: `分支 C${i + 1} ${name}`, children: [] })) };
nodes.push({
  id: "F1", type: "text", x: PAD, y: top + 30, width: 720, height: 310, text: root.text,
  folio: { kind: "mindmap", ox: 110, oy: 155, mm: { layout: "right", theme: "classic", size: "normal", root } },
});

fs.mkdirSync(path.dirname(target), { recursive: true });
fs.writeFileSync(target, JSON.stringify({ nodes, edges }, null, "\t") + "\n");
console.log("Wrote " + nodes.length + " cards and " + edges.length + " lines to " + target);
