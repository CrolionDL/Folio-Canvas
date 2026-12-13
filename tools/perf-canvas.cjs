"use strict";

// Self-contained so the desktop probe can pass the same generator to Obsidian.
module.exports = function generate(count) {
  let seq = 0;
  const id = () => "p" + (seq++).toString(36);
  function topicTree(depth, breadth, label) {
    return { id: id(), text: label, children: depth ? Array.from({ length: breadth }, (_, i) => topicTree(depth - 1, breadth, label + "." + (i + 1))) : [] };
  }
  const nodes = [];
  const edges = [];
  const cols = Math.ceil(Math.sqrt(count));
  const kinds = ["note", "text", "sticky", "callout", "checklist"];
  for (let i = 0; i < count; i++) {
    const x = (i % cols) * 260, y = Math.floor(i / cols) * 180;
    const kind = kinds[i % kinds.length];
    const text = kind === "checklist" ? "- [ ] 任务 " + i + "\n- [x] 完成 " + i + (i % 7 ? "" : " 📅 2026-12-" + String(1 + (i % 28)).padStart(2, "0"))
      : "## 卡片 " + i + "\n\n第一段 **粗体** 与 [[链接 " + i + "]]\n\n- 列表一\n- 列表二";
    nodes.push({ id: "n" + i, type: "text", x, y, width: 220, height: 140, text, ...(i % 6 === 0 && { color: String(1 + (i % 6)) }), folio: { kind } });
    if (i > 0 && i % 3 !== 0) edges.push({ id: "e" + i, fromNode: "n" + (i - 1), fromSide: "right", toNode: "n" + i, toSide: "left" });
    if (i >= cols && i % 5 === 0) edges.push({ id: "v" + i, fromNode: "n" + (i - cols), toNode: "n" + i });
  }
  // Groups and containers around some blocks of cards.
  for (let g = 0; g * 12 < count / 10; g++) {
    const first = nodes[g * 12 * 2];
    if (!first) break;
    nodes.unshift({ id: "g" + g, type: "group", x: first.x - 20, y: first.y - 40, width: 520, height: 380, label: "群组 " + g });
  }
  const below = Math.ceil(count / cols) * 180 + 200;
  const mm = { root: topicTree(3, 8, "主题"), layout: "right", theme: "classic", size: "normal", align: false };
  nodes.push({ id: "map", type: "text", x: 0, y: below, width: 1400, height: 4200, text: "主题", folio: { kind: "mindmap", mm, ox: 40, oy: 2100 } });
  const rows = Array.from({ length: 60 }, (_, r) => "| " + Array.from({ length: 8 }, (_, c) => "R" + r + "C" + c).join(" | ") + " |");
  nodes.push({ id: "table", type: "text", x: 1600, y: below, width: 900, height: 1800,
    text: "| " + Array.from({ length: 8 }, (_, c) => "列" + c).join(" | ") + " |\n|" + " --- |".repeat(8) + "\n" + rows.join("\n"), folio: { kind: "table" } });
  nodes.push({ id: "kb", type: "text", x: 2600, y: below, width: 880, height: 600,
    text: ["待办", "进行中", "已完成"].map((t, c) => "## " + t + "\n" + Array.from({ length: 25 }, (_, i) => "- [" + (c === 2 ? "x" : " ") + "] 条目 " + c + "-" + i).join("\n")).join("\n\n"), folio: { kind: "kanban" } });
  nodes.push({ id: "cal", type: "text", x: 2600, y: below + 700, width: 640, height: 520, text: "", folio: { kind: "calendar", anchor: "2026-12-01",
    notes: Array.from({ length: 60 }, (_, i) => ({ id: "c" + i, date: "2026-12-" + String(1 + (i % 28)).padStart(2, "0"), text: "记事 " + i })) } });
  return { nodes, edges };
};
