"use strict";

// Build editable Canvas nodes with the same recipes as the three toolbar controls.
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const { CanvasDocument } = require("../src/core/document.ts");
const { families, swatch, VERSION } = require("../src/ui/palette.ts");

const samplePath = "展示/样例/配色验收 · 七组 57 色.canvas";
const paper = "#FFFFFF";
const uses = ["日常笔记", "人文阅读", "自然观察", "研究汇报", "创意发散", "深色强调", "进度管理"];

function buildSample() {
  const doc = new CanvasDocument('{"nodes":[],"edges":[]}\n');
  const expected = [];
  doc.edit(({ nodes }) => {
    const add = (text, x, y, width, height, fontSize, style = {}, color) => {
      const id = (nodes.length + 1).toString(16).padStart(16, "0");
      nodes.push({ id, type: "text", text, x, y, width, height, color,
        folio: { kind: "text", fontSize, ...(color && { palette: VERSION, textAlign: "center" }), ...style } });
      return id;
    };
    const sample = (tone, x, y) => {
      const ink = swatch(tone, "font", paper);
      const edge = swatch(tone, "border", paper);
      const fill = add(tone.label, x, y, 150, 54, 22, { kind: "note", border: "solid" }, tone.hex);
      const font = add("Aa  字色", x, y + 57, 150, 39, 20, { fontColor: ink }, paper);
      const border = add(tone.hex, x, y + 100, 150, 36, 17,
        { fontFamily: "mono", border: "solid", borderWidth: 2, borderColor: edge }, paper);
      expected.push({ fill, font, border, day: tone.hex, night: tone.night.fill, ink, edge });
    };

    add("FOLIO CANVAS     /     07 组     57 色", 0, 0, 560, 40, 18, { fontFamily: "mono" });
    add("画布配色样本", 0, 41, 540, 86, 48);
    add("卡面     色名与自动字色", 616, 0, 460, 42, 22);
    add("文字     白底上的实际字色", 616, 45, 460, 42, 22);
    add("边框     白底描边，框内为卡面色码", 616, 90, 480, 42, 22);
    add("浅色基准", 1140, 40, 150, 50, 22, { textAlign: "center" });
    sample(families[0].tones[0], 1342, 0);

    families.forEach(({ name, tones }, row) => {
      const y = 176 + row * 158;
      add(String(row + 1).padStart(2, "0") + "   " + name, 0, y + 15, 160, 54, 28);
      add(uses[row], 0, y + 70, 160, 42, 19);
      tones.filter(t => t.hex !== paper).forEach((tone, i) => sample(tone, 180 + i * 166, y));
    });
  });
  if (doc.issue || expected.length !== 57 || new Set(expected.map(t => t.day)).size !== 57)
    throw Error(doc.issue || "Unexpected palette layout");
  return { source: doc.source, expected };
}

async function createAndInspect(vault, filename, source, expected) {
  if (app.vault.adapter.getBasePath() !== vault) throw Error("Unexpected vault");
  const plugin = app.plugins.plugins["folio-canvas"];
  if (!plugin) throw Error("Folio Canvas is not active");
  const f = app.vault.getAbstractFileByPath(filename) || await app.vault.create(filename, source);
  if (await app.vault.read(f) !== source) throw Error("Refusing to replace an existing canvas");
  await plugin.openBoard(f);
  const v = plugin.views().find(view => view.file === f);
  await new Promise(resolve => setTimeout(resolve, 350));
  // Frame this view inside the unobstructed area, without changing vault preferences.
  const { stage, toolbar, nodes } = v.board;
  const side = toolbar.dataset.side;
  const inset = { left: 18, top: 18, right: 18, bottom: 68 };
  inset[side] = 30 + (["left", "right"].includes(side) ? toolbar.offsetWidth : toolbar.offsetHeight);
  const w = Math.max(...nodes.map(n => n.x + n.width));
  const h = Math.max(...nodes.map(n => n.y + n.height));
  const zoom = Math.min((stage.clientWidth - inset.left - inset.right) / w,
    (stage.clientHeight - inset.top - inset.bottom) / h, 1.5);
  if (zoom > 0) v.board.restoreViewport({ zoom, centerX: w / 2 + (inset.right - inset.left) / (2 * zoom),
    centerY: h / 2 + (inset.bottom - inset.top) / (2 * zoom) });
  const dark = v.contentEl.ownerDocument.body.classList.contains("theme-dark");
  const card = id => v.contentEl.querySelector('.fc-frame[data-id="' + id + '"] .folio-card');
  const rgb = hex => "rgb(" + hex.slice(1).match(/../g).map(pair => parseInt(pair, 16)).join(", ") + ")";
  const errors = [];
  function check(night) {
    for (const t of expected) {
      const face = card(t.fill), font = card(t.font), rect = card(t.border).querySelector(".folio-card-frame rect");
      if (getComputedStyle(face).backgroundColor !== rgb(night ? t.night : t.day) ||
          getComputedStyle(font.querySelector(".folio-card-body")).color !== rgb(t.ink) ||
          getComputedStyle(rect).stroke !== rgb(t.edge)) errors.push([t.day, night]);
    }
  }
  check(dark);
  // Exercise the dark recipe overrides locally without switching the user's app theme.
  if (!dark && !stage.classList.contains("theme-dark")) {
    stage.classList.add("theme-dark");
    try { check(true); } finally { stage.classList.remove("theme-dark"); }
  }
  const rail = toolbar.getBoundingClientRect();
  const clipped = [...v.contentEl.querySelectorAll(".fc-frame .folio-card-body")].filter(el => {
    const box = el.getBoundingClientRect();
    return el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1 ||
      (box.right > rail.left && box.left < rail.right && box.bottom > rail.top && box.top < rail.bottom);
  }).map(el => el.textContent);
  await v.flush();
  return { filename, dark, samples: expected.length, errors, clipped, unchanged: await app.vault.read(f) === source };
}

if (require.main === module) {
  const vault = process.argv[2];
  if (!vault || !path.isAbsolute(vault) || path.basename(vault) !== "FolioCanvas-TestVault")
    throw Error("Supply the dedicated FolioCanvas-TestVault path");
  const { source, expected } = buildSample();
  const args = [vault, samplePath, source, expected].map(arg => JSON.stringify(arg));
  const cli = process.env.OBSIDIAN_CLI || "/Applications/Obsidian.app/Contents/MacOS/obsidian-cli";
  const result = execFileSync(cli, ["vault=FolioCanvas-TestVault", "eval", "code=(" + createAndInspect + ")(" + args.join(",") + ")"],
    { encoding: "utf8", timeout: 30000 });
  const report = JSON.parse(result.trim().replace(/^=>\s*/, ""));
  console.log(report);
  if (report.errors.length || report.clipped.length || !report.unchanged) process.exitCode = 1;
}
module.exports = { buildSample };
