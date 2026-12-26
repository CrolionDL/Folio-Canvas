"use strict";

const { execFileSync } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const vault = process.argv[2];
if (!vault || !path.isAbsolute(vault) || path.basename(vault) !== "FolioCanvas-TestVault")
  throw Error("Pass the absolute path of the dedicated FolioCanvas-TestVault.");

const cli = process.env.OBSIDIAN_CLI || "/Applications/Obsidian.app/Contents/MacOS/obsidian-cli";
const options = process.argv.slice(3);
const themeRoot = options.find(arg => !arg.startsWith("--"));
const themeDirectory = themeRoot && path.resolve(themeRoot);
const only = options.find(arg => arg.startsWith("--only="))?.slice("--only=".length);
const enabled = scenario => !only || only.split(",").includes(scenario);
const selectedTheme = options.find(arg => arg.startsWith("--theme="))?.slice("--theme=".length);
const output = fs.mkdtempSync(path.join(os.tmpdir(), "folio-paint-"));
const token = "Folio-Paint-" + randomUUID().slice(0, 8);
const check = (ok, message) => { if (!ok) throw Error(message); };
function runWithTimeout(timeout, ...args) {
  return execFileSync(cli, ["vault=" + path.basename(vault), ...args], {
    encoding: "utf8", timeout, killSignal: "SIGKILL", maxBuffer: 24 * 1024 * 1024,
  }).trim();
}
const run = (...args) => runWithTimeout(20000, ...args);
function evaluate(fn, ...args) {
  const code = "(" + fn + ")(" + args.map(arg => JSON.stringify(arg)).join(",") + ")";
  const ascii = code.replace(/[^\x00-\x7f]/g, ch => "\\u" + ch.charCodeAt(0).toString(16).padStart(4, "0"));
  const result = run("eval", "code=" + ascii).replace(/^=>\s*/, "");
  if (result === "(no output)") return undefined;
  if (/^Error:/.test(result)) throw Error(result);
  return JSON.parse(result);
}
function cdp(method, params, timeout = 20000) {
  const result = runWithTimeout(timeout, "dev:cdp", "method=" + method, "params=" + JSON.stringify(params));
  if (/^(error|failed|unable|debugger is)/i.test(result)) throw Error(result);
  return result;
}
function move(point) {
  const { x, y } = point;
  cdp("Input.dispatchMouseEvent", {
    type: "mouseMoved", x: Math.round(x), y: Math.round(y), button: "none", buttons: 0, pointerType: "mouse",
  }, 6000);
}
function dispatch(token, name, value) {
  return window[token].operations[name](value);
}
const action = (name, value = null) => evaluate(dispatch, token, name, value);

function boot(token, expectedVault, grid, palette, map, appearance) {
  if (app.vault.adapter.getBasePath() !== expectedVault) throw Error("Unexpected vault.");
  const plugin = app.plugins.plugins["folio-canvas"];
  if (!plugin) throw Error("Enable Folio Canvas in the dedicated vault.");
  const previous = app.workspace.activeLeaf;
  const original = Object.fromEntries(["theme-light", "theme-dark"].map(mode => [mode, document.body.classList.contains(mode)]));
  const fixtures = { grid, palette, map, appearance, blank: [] };
  const files = new Map();
  const leaves = new Set();
  const style = document.createElement("style");
  style.id = token;
  let view, current;
  const expect = (ok, message) => { if (!ok) throw Error(message); };
  const eq = (actual, expected, message) => expect(JSON.stringify(actual) === JSON.stringify(expected),
    message + " · actual " + JSON.stringify(actual) + " · expected " + JSON.stringify(expected));
  const query = (selector, root = view.contentEl) => {
    const element = root.querySelector(selector);
    expect(element, "Missing " + selector);
    return element;
  };
  const nextFrame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const rect = element => {
    const { left, top, right, bottom, width, height } = element.getBoundingClientRect();
    return { left, top, right, bottom, width, height };
  };
  const apart = (a, b) => a.bottom <= b.top || a.top >= b.bottom || a.right <= b.left || a.left >= b.right;
  const at = (box, fx = .5, fy = .5) => ({ x: box.left + box.width * fx, y: box.top + box.height * fy });
  const rgba = value => {
    const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    ctx.fillStyle = value;
    ctx.fillRect(0, 0, 1, 1);
    return Array.from(ctx.getImageData(0, 0, 1, 1).data);
  };
  const card = id => query('.fc-frame[data-id="' + CSS.escape(id) + '"] .folio-card');
  const clear = () => view.board.select([]);
  const button = (label, selector) => {
    const el = [...view.contentEl.querySelectorAll(selector)].find(btn => btn.getAttribute("aria-label") === label);
    expect(el && !el.disabled, "Unavailable button " + label);
    return el;
  };
  const toolbar = label => button(label, ".fc-tools button").click();
  const pop = (label, id) => {
    clear();
    view.board.select([id]);
    button(label, ".fc-context-tools button").click();
    return query(".folio-card-popover");
  };
  const tab = (root, name) => {
    const el = [...root.querySelectorAll(".folio-ribbon-tabs button")].find(button => button.textContent === name);
    expect(el, "Missing colour group " + name);
    el.click();
    return query(".folio-ribbon-strip", root);
  };
  // Chips are named by their group and colour: "经典 黄".
  const choose = (root, label) => query('button[aria-label="' + label + '"]', tab(root, label.split(" ")[0])).click();
  const select = (root, field, value) => {
    const el = query('[data-appearance-field="' + field + '"]', root);
    query('[data-value="' + value + '"]', el).click();
    expect(el.value === String(value), "Invalid " + field + " option " + value);
  };
  const custom = (root, value) => {
    const el = query('.folio-ribbon-custom input[type="color"]', root);
    el.value = value;
    el.dispatchEvent(new Event("change", { bubbles: true }));
  };
  function strokeProbes(nodes) {
    const lines = nodes.map(({ id, stroke }) => {
      const element = query(".folio-card-frame rect", card(id));
      const b = element.getBBox();
      const m = element.getScreenCTM();
      const p = new DOMPoint(b.x, b.y + b.height).matrixTransform(m);
      const channels = rgba(getComputedStyle(element).stroke);
      return { id, x: p.x, y: p.y, width: b.width * m.a, stroke,
        color: channels.slice(0, 3), opacity: channels[3] / 255 };
    });
    return { dpr: devicePixelRatio, width: innerWidth, height: innerHeight, lines };
  }
  const saved = async () => {
    await view.flush();
    return JSON.parse(await app.vault.read(current)).nodes;
  };
  async function close() {
    if (!view) return;
    const leaf = view.leaf;
    await view.closeBoard();
    leaf.detach();
    leaves.delete(leaf);
    view = undefined;
  }
  async function open(name) {
    await close();
    if (!files.has(name)) files.set(name, await app.vault.create("工程/" + token + "-" + name + ".canvas",
      JSON.stringify({ nodes: fixtures[name], edges: [] })));
    current = files.get(name);
    await plugin.openBoard(current);
    const leaf = app.workspace.getLeavesOfType("folio-canvas-view").find(item => item.view.session?.file === current);
    expect(leaf, "Could not open " + name);
    leaves.add(leaf);
    view = leaf.view;
    for (let tries = 0; tries < 50; tries++) {
      if (view.board?.stage.clientHeight > 280 && view.board?.stage.clientWidth > 450) {
        // The checks follow Obsidian's mode and the plugin's own defaults, whatever the vault has set.
        // Only this board sees these preferences; the saved ones stay as they are.
        const board = view.board;
        Object.defineProperty(board, "prefs", { configurable: true, value: { ...board.prefs,
          canvasTheme: "system", colorScheme: "folio", menuColors: "violet", snap: false, toolbarSide: "right",
          hiddenTools: null, toolOrder: [], cardDefaults: {} } });
        board.applyPreferences();
        await nextFrame();
        return;
      }
      await new Promise(resolve => setTimeout(resolve, 30));
    }
    throw Error("The Obsidian pane is too small or layout did not open.");
  }
  async function setCamera(z, x, y) {
    view.board.restoreViewport({ zoom: z, centerX: x, centerY: y });
    await nextFrame();
    // A zoom step soon after another defers the zoom-compensated stroke widths: wait for them.
    for (let i = 0; i < 40 && (view.board.zoomTimer || view.board.appliedZoom !== view.board.camera.z); i++)
      await nextFrame();
    expect(view.board.appliedZoom === view.board.camera.z, "Zoom styles were not applied");
  }
  const operations = {
    open,
    async theme({ mode, css }) {
      style.remove();
      if (css) {
        const file = require("node:fs").readFileSync(css, "utf8");
        style.textContent = file;
        document.head.append(style);
      }
      document.body.classList.toggle("theme-light", mode === "light");
      document.body.classList.toggle("theme-dark", mode === "dark");
      await nextFrame();
      return { body: document.body.classList.contains("theme-" + mode), applied: !css || style.sheet !== null };
    },
    async defaults() {
      await open("blank");
      const rows = [];
      // The toolbar has one 文本 tool, which makes a card-look note (frameless text is a look of it).
      for (const [kind, label, border, width] of [
        ["note", "文本", "solid", 1], ["group", "群组", "solid", 2], ["column", "容器", "solid", 1],
      ]) {
        clear();
        toolbar(label);
        const [id] = view.board.selected;
        eq(card(id).dataset.kind, kind, "New card type");
        const borderDrawer = pop("边框", id);
        eq(query('[data-appearance-field="border"]', borderDrawer).value, border, kind + " default border");
        eq(Number(query('[data-appearance-field="borderWidth"]', borderDrawer).value), width, kind + " default width");
        const line = card(id).querySelector(".folio-card-frame rect");
        if (line) {
          eq(line.getAttribute("stroke-width"), String(width), kind + " actual default width");
          eq(line.getAttribute("stroke"), "var(--folio-frame-line)", kind + " actual default color");
        } else eq(kind, "text", "Default missing stroke");

        for (const [style, width, color] of [["solid", "1", "#00a2c7"], ["dashed", "2", "#00a2c7"],
          ["solid", "3", "#00a2c7"], ["solid", "4", "#00a2c7"], ["solid", "6", "#00a2c7"], ["none", "6", "#00a2c7"]]) {
          select(borderDrawer, "border", style);
          select(borderDrawer, "borderWidth", width);
          custom(borderDrawer, color);
          eq(card(id).dataset.border, style, kind + " actual border mode");
          if (style === "dashed") expect(card(id).querySelector("svg rect[stroke-dasharray]"), kind + " missing dashes");
          if (style === "none" && kind !== "group") expect(!card(id).querySelector(".folio-card-frame"), kind + " unexpected SVG");
        }
        const node = (await saved()).find(node => node.id === id);
        eq([node.folio.border, node.folio.borderWidth, node.folio.borderColor], ["none", 6, "#00a2c7"], kind + " written values");
        rows.push({ kind, border, width });
      }
      return rows;
    },
    async gridCamera(zoom) {
      clear();
      const bounds = rect(view.board.stage);
      const max = Math.min((bounds.width - 62) / 404, (bounds.height - 68) / 398);
      const z = zoom === "large" ? Math.min(1.42, max) : zoom;
      expect(z > 1.05 || zoom !== "large", "Insufficient height for increased zoom");
      await setCamera(z, 202, 193);
      return { zoom: z, off: at(bounds, .04, .04) };
    },
    async gridVisibility(show) {
      for (const line of view.board.stage.querySelectorAll(".folio-card-frame")) line.style.visibility = show ? "" : "hidden";
      await nextFrame();
    },
    gridProbes() {
      return strokeProbes(fixtures.grid.map(node => ({ id: node.id, stroke: node.folio.borderWidth })));
    },
    async appearanceCamera() {
      clear();
      await setCamera(1, 186, 124);
      await nextFrame();
      const stage = rect(view.board.stage);
      const group = rect(card("group-none"));
      return {
        off: [at(stage, .04, .04), at(stage, .08, .07)],
        hover: [at(group, .38, .48), at(group, .61, .54)],
      };
    },
    async groupHover() {
      await nextFrame();
      const group = card("group-none");
      return { matched: group.matches(":hover"),
        visible: getComputedStyle(query(".folio-card-frame", group)).opacity === "1" };
    },
    appearanceProbes() {
      return strokeProbes([
        { id: "default-note", stroke: 1 }, { id: "default-group", stroke: 2 },
        { id: "default-column", stroke: 1 }, { id: "dashed", stroke: 3 }, { id: "group-none", stroke: 1 },
      ]);
    },
    async paletteCamera() {
      clear();
      await setCamera(1, 233, 147);
      await nextFrame();
      return at(rect(view.board.stage), .04, .04);
    },
    async ribbonMenu(label) {
      const root = pop(label, "palette");
      query('.folio-ribbon-tabs button', root).click();
      await nextFrame();
      const strip = query('.folio-ribbon-strip',root);
      expect(strip.children.length === 9 && strip.scrollWidth <= strip.clientWidth + 1, "clipped ribbon");
      const target = card("palette");
      expect(apart(rect(root), rect(target)), "menu covers selected card");
      return { blue:at(rect(strip.children[7])), white:at(rect(strip.children[0])),
        out:at(rect(view.board.stage),.04,.04), previous:getComputedStyle(target).backgroundColor };
    },
    async ribbonPreview() {
      await nextFrame();
      const el = card("palette");
      return { color:getComputedStyle(el).backgroundColor, width:innerWidth, height:innerHeight,
        dpr:devicePixelRatio, chips:[{ name:"preview", ...at(rect(el), .8, .78) }] };
    },
    async paletteMenu({ label, group }) {
      const root = pop(label, "palette");
      const strip = tab(root, group);
      await nextFrame();
      expect(strip.scrollWidth <= strip.clientWidth + 1, "clipped " + group);
      // A panel with no room above or below goes beside the card, where it may reach over the toolbar.
      const target = rect(card("palette"));
      const beside = rect(root).right <= target.left || rect(root).left >= target.right;
      expect(beside || apart(rect(root), rect(button(label, ".fc-context-tools button"))), "colours cover toolbar");
      // Beside the upright name for the fill, on the outline for the edge.
      const chips = [...strip.children].map(el => ({ name: el.getAttribute("aria-label"), ...at(rect(el), .2, .85),
        ink: rgba(getComputedStyle(el).color).slice(0, 3) }));
      const edges = [...strip.children].map(el => ({ name: el.getAttribute("aria-label"), x: rect(el).left + 1, y: at(rect(el)).y }));
      return { dpr: devicePixelRatio, width: innerWidth, height: innerHeight, chips, edges,
        surface: rgba(getComputedStyle(view.contentEl).getPropertyValue("--background-primary")).slice(0, 3) };
    },
    async paletteProbes() {
      clear();
      await nextFrame();
      const list = fixtures.palette.filter(node => node.id !== "palette").map(node => {
        const el = card(node.id);
        return { name: node.id, ...at(rect(el), .79, .79), style: getComputedStyle(el).backgroundColor };
      });
      // Capture a background-only reference at the same coordinates for the translucent dark palette.
      return { dpr: devicePixelRatio, width: innerWidth, height: innerHeight, list };
    },
    async paletteVisibility(show) {
      for (const node of fixtures.palette.filter(node => node.id !== "palette"))
        card(node.id).style.visibility = show ? "" : "hidden";
      await nextFrame();
    },
    async palettePersist(reopen) {
      if (reopen) {
        await open("palette");
        const node = (await saved()).find(node => node.id === "palette");
        eq([node.color, node.folio.palette, node.folio.fontFamily, node.folio.fontColor], ["3", "classic", "serif", "#00a2c7"], "Reopened appearance");
        eq(getComputedStyle(card("palette")).color, "rgb(0, 162, 199)", "Reopened custom text color");
        expect(getComputedStyle(card("palette")).fontFamily.includes("Georgia"), "Reopened serif font");
        query(".folio-ribbon-reset", pop("字体与文字颜色", "palette")).click();
        const automatic = (await saved()).find(node => node.id === "palette");
        eq(automatic.folio.fontColor, undefined, "Written automatic ink");
        // Older canvases store the theme's own text colour by name.
        view.board.patch("palette", { folio: { ...automatic.folio, fontColor: "var(--text-normal)" } }, { redraw: true });
        const fallback = (await saved()).find(node => node.id === "palette");
        eq(fallback.folio.fontColor, "var(--text-normal)", "Stored default ink");
        return;
      }
      let root = pop("卡片颜色", "palette");
      choose(root, "浅色 雾蓝");
      let node = (await saved()).find(node => node.id === "palette");
      eq([node.color, node.folio.palette], ["#E9F0F7", "folio-v1"], "Light palette is stored with its marker");
      choose(root, "经典 黄");
      node = (await saved()).find(node => node.id === "palette");
      eq([node.color, node.folio.palette], ["3", "classic"], "Classic yellow numbered color");
      root = pop("字体与文字颜色", "palette");
      select(root, "fontFamily", "serif");
      custom(root, "#00a2c7");
      await saved();
    },
    defaultInk() {
      const el = card("palette");
      const actual = getComputedStyle(el).color;
      const probe = el.appendChild(document.createElement("i"));
      try {
        probe.style.color = "var(--text-normal)";
        eq(actual, getComputedStyle(probe).color, "Default ink differs from this theme");
        return { color: actual };
      } finally {
        probe.remove();
      }
    },
    async mapPaint(color) {
      choose(pop("卡片颜色", "backdrop"), color);
      clear();
      await saved();
      await setCamera(1, 240, 96);
      await nextFrame();
      const host = card("map");
      const topicAt = id => at(rect(query('.folio-map-topic[data-topic-id="' + id + '"]', host)), .5, .88);
      const background = getComputedStyle(host).backgroundColor;
      eq(background, "rgba(0, 0, 0, 0)", "Mind map background");
      const pixel = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
      pixel.fillStyle = getComputedStyle(query('[data-topic-id="translucent"]', host)).backgroundColor;
      pixel.fillRect(0, 0, 1, 1);
      eq(pixel.getImageData(0, 0, 1, 1).data[3], 128, "Half-opacity topic alpha");
      return { dpr: devicePixelRatio, width: innerWidth, height: innerHeight,
        points: { gap: at(rect(host), .33, .83), root: topicAt("root"), opaque: topicAt("opaque"),
          translucent: topicAt("translucent"), empty: topicAt("empty") } };
    },
    async mapVisibility(show) {
      card("map").style.visibility = show ? "" : "hidden";
      await nextFrame();
    },
    async cleanup() {
      style.remove();
      for (const [mode, wasActive] of Object.entries(original)) document.body.classList.toggle(mode, wasActive);
      try {
        await close();
      } finally {
        for (const leaf of leaves) leaf.detach();
        if (previous && !leaves.has(previous)) await app.workspace.revealLeaf(previous);
        for (const file of files.values())
          if (app.vault.getAbstractFileByPath(file.path) === file) await app.vault.delete(file);
        delete window[token];
      }
    },
  };
  window[token] = { operations };
  return { version: plugin.manifest.version, dpr: devicePixelRatio, appearance: original };
}

const photo = name => {
  const result = JSON.parse(cdp("Page.captureScreenshot", { format: "png", fromSurface: true, captureBeyondViewport: false })
    .replace(/^=>\s*/, ""));
  const data = result.data ?? result.result?.data;
  check(data, "CDP did not return a screenshot.");
  const file = path.join(output, name + ".png");
  fs.writeFileSync(file, Buffer.from(data, "base64"));
  return file;
};

const pixels = String.raw`
import io, json, math, statistics, sys
from PIL import Image, ImageCms
mode, actual_file, baseline_file = sys.argv[1:4]
meta = json.load(sys.stdin)

srgb = ImageCms.createProfile("sRGB")
def profile(image):
    raw = image.info.get("icc_profile")
    return ImageCms.getOpenProfile(io.BytesIO(raw)) if raw else srgb
raw = Image.open(actual_file)
im = raw.convert("RGB")
base = Image.open(baseline_file) if baseline_file != "-" else None
if mode != "stroke":
    im = ImageCms.profileToProfile(im, profile(raw), srgb)
    if base:
        base = ImageCms.profileToProfile(base.convert("RGB"), profile(base), srgb)
elif base:
    base = base.convert("RGB")
sx, sy = im.width / meta["width"], im.height / meta["height"]
assert abs(sx - meta["dpr"]) < .02 and abs(sy - meta["dpr"]) < .02, (im.size, meta)
def sample(image, at):
    x, y = int(at["x"] * sx), int(at["y"] * sy)
    assert 0 <= x < im.width and 0 <= y < im.height, at
    return image.getpixel((x, y))
if mode == "stroke":
    out = []
    for line in meta["lines"]:

        widths = []
        swatch = Image.new("RGB", (1, 1), tuple(line["color"]))
        brush = ImageCms.profileToProfile(swatch, srgb, profile(raw)).getpixel((0, 0))
        center = line["y"] * sy
        dx = max(8, line["width"] * sx * .22)
        middle = (line["x"] + line["width"] * .5) * sx
        ry = math.ceil((line["stroke"] / 2 + 2) * sy)
        for x in range(round(middle - dx), round(middle + dx) + 1):
            coverage = []
            for y in range(round(center) - ry, round(center) + ry + 1):
                rgb, bg = im.getpixel((x,y)), base.getpixel((x,y))
                toward = [s - b for s, b in zip(brush, bg)]
                denom = sum(t*t for t in toward)
                amount = sum((a-b)*t for a,b,t in zip(rgb,bg,toward)) / denom if denom else 0
                coverage.append(max(0, min(1, amount / line["opacity"])))
            widths.append(sum(coverage) / sy)
        out.append({"id":line["id"], "expected":line["stroke"], "width":round(statistics.median(widths),3),
                    "min":round(min(widths),3),"max":round(max(widths),3)})
elif mode == "palette":
    out = {at["name"]:sample(im, at) for at in meta["chips"]}
else:
    out = {name:{"actual":sample(im, at), "base":sample(base, at)}
           for name, at in meta["points"].items()}
print(json.dumps(out))
`;
function sample(mode, meta, actual, baseline) {
  return JSON.parse(execFileSync("python3", ["-c", pixels, mode, actual, baseline ?? "-"], {
    input: JSON.stringify(meta), encoding: "utf8",
  }));
}

// The light group's fills in both modes, and the older numbered light colours stored in canvases.
const light = [
  ["画布白", "#FFFFFF", "#FFFFFF"], ["云灰", "#F1F2F4", "#303339"], ["烟粉", "#F8ECEC", "#402E34"],
  ["杏桃", "#FAEFE4", "#42332B"], ["暖沙", "#F8F2E3", "#3E3828"], ["鼠尾草", "#ECF3EE", "#293A32"],
  ["水青", "#E6F3F1", "#253A3B"], ["雾蓝", "#E9F0F7", "#293646"], ["灰紫", "#F1EEF7", "#353144"],
];
const numbered = ["#FFFFFF", "#F2F3F5", "#E9F0F7", "#ECF3EE", "#F1EEF7", "#F8F2E9"];
const classic = [
  ["红", "#E95854"], ["橙", "#E69035"], ["黄", "#D3AD28"],
  ["绿", "#45A66A"], ["青", "#36A9AE"], ["紫", "#9866D9"],
  ["白", "#FFFFFF"], ["黑", "#000000"],
];
// The dark-mode fills of the soft numbered colours and of graphite: their own shades, not a blend.
const night = { "light-1": "#26282C", "light-2": "#303339", "light-3": "#293646", "light-4": "#293A32",
  "light-5": "#353144", "light-6": "#3E3828", graphite: "#2E2E2E" };
const panels = ["卡片颜色", "边框", "字体与文字颜色"];
const graphite = "#595959";
// The default frame takes a lighter shade in the dark mode.
const frameLine = key => key.endsWith("-dark") ? "#7A7A7A" : graphite;
const color = "#00A2C7";
const parseHex = str => str.match(/[\da-f]{2}/gi).map(hex => Number.parseInt(hex, 16));
const nearly = (actual, expected, tolerance = 2) =>
  Boolean(actual && expected && actual.every((channel, index) => Math.abs(channel - expected[index]) <= tolerance));
const blend = (top, base, opacity) => top.map((channel, index) => channel * opacity + base[index] * (1 - opacity));
function card(id, kind, x, y, width, height, folio, text = "") {
  if (["group", "column"].includes(kind))
    return { id, type: "group", x, y, width, height, label: "", folio: kind === "column" ? { ...folio, kind } : folio };
  return { id, type: "text", x, y, width, height, text, folio: { ...folio, kind } };
}
const gridKinds = ["text", "note", "group", "column"];
const grid = [1, 2, 3, 4, 6].flatMap((borderWidth, row) =>
  gridKinds.map((kind, col) => card(kind + "-" + borderWidth, kind, col * 106, row * 79, 82, 66,
    { border: "solid", borderWidth, borderColor: color })));
const appearance = [
  ...gridKinds.map((kind, col) => card("default-" + kind, kind, col * 97, 20, 80, 68, {})),
  card("dashed", "note", 40, 135, 138, 70, { border: "dashed", borderWidth: 3, borderColor: color }),
  card("group-none", "group", 205, 135, 138, 70, { border: "none" }),
];
const paletteColors = [
  ...numbered.map((fill, i) => ["light-" + (i + 1), String(i + 1), undefined, fill]),
  ...classic.slice(0, 6).map((entry, i) => ["classic-" + (i + 1), String(i + 1), "classic", entry[1]]),
  ["graphite", graphite, undefined, "#EDEDED"], ["white", "#FFFFFF", undefined, "#FFFFFF"],
  ["black", "#000000", undefined, "#000000"],
];
const palette = [
  ...paletteColors.map(([id, color, palette], index) => ({
    ...card(id, "text", (index % 5) * 94, Math.floor(index / 5) * 66, 80, 50, { palette }), color,
  })),
  card("palette", "text", 185, 204, 130, 59, {}, "字体和颜色"),
];
const topic = (id, text, fill, fillOpacity) => ({
  id, text, style: { fill, fillOpacity, border: false }, children: [],
});
const mapRoot = topic("root", "中心主题", "#6B8CF7", 1);
mapRoot.children.push(topic("opaque", "显式不透明", "#BF76A4", 1),
  topic("translucent", "半透明", "#64AC56", .5), topic("empty", "透明子主题", "none", 1));
const map = [
  card("backdrop", "group", 10, -12, 460, 225, { border: "none" }),
  card("map", "mindmap", 30, 5, 418, 184, {
    ox: 112, oy: 85, mm: { layout: "right", size: "normal", theme: 0, root: mapRoot },
  }, mapRoot.text),
];
const themes = [{ name: "Default", version: "built-in", css: null }];
if (themeDirectory) {
  for (const dir of fs.readdirSync(themeDirectory)) {
    const manifest = path.join(themeDirectory, dir, "manifest.json");
    const css = path.join(themeDirectory, dir, "theme.css");
    if (!fs.existsSync(manifest) || !fs.existsSync(css)) continue;
    const { name, version } = JSON.parse(fs.readFileSync(manifest, "utf8"));
    themes.push({ name, version, css });
  }
}

function strokes(key) {
  action("open", "grid");
  const result = [];
  for (const zoom of [.65, 1, "large"]) {
    const camera = action("gridCamera", zoom);
    move(camera.off);
    const probes = action("gridProbes");
    const actual = photo(key + "-widths-" + zoom);
    action("gridVisibility", false);
    const baseline = photo(key + "-widths-" + zoom + "-baseline");
    action("gridVisibility", true);
    const samples = sample("stroke", probes, actual, baseline);
    result.push({ zoom: camera.zoom, samples });
    const off = samples.filter(line => Math.abs(line.width - line.expected) > .22 || line.max - line.min > .20);
    if (off.length) console.error(key + " zoom=" + camera.zoom + " width " + JSON.stringify(off));
  }
  fs.writeFileSync(path.join(output, key + "-stroke-values.json"), JSON.stringify(result, null, 2));
  check(result.every(entry => entry.samples.every(line => Math.abs(line.width - line.expected) <= .22 && line.max - line.min <= .20)),
    "At least one measured stroke differs from its requested CSS pixel width");
  return result;
}
function appearanceChecks(key) {
  action("open", "appearance");
  const camera = action("appearanceCamera");
  move(camera.off[0]);
  const idle = action("groupHover");
  check(!idle.matched && !idle.visible, key + " group hint already active before hover");
  const probes = action("appearanceProbes");
  const resting = photo(key + "-default-borders");
  let match;
  let lastError;
  for (const [index, target] of camera.hover.entries()) {
    try {
      if (index) move(camera.off[index]);
      move(target);
      match = action("groupHover");
      if (match.matched && match.visible) break;
    } catch (error) {
      if (error.code !== "ETIMEDOUT") throw error;
      lastError = error;
    }
  }
  check(match?.matched && match.visible, key + " trusted pointer did not activate group hover" +
    (lastError ? " · " + lastError.message : ""));
  const hover = photo(key + "-hover-borders");
  move(camera.off[1]);
  action("gridVisibility", false);
  const baseline = photo(key + "-default-borders-baseline");
  action("gridVisibility", true);
  const rest = sample("stroke", probes, resting, baseline);
  const hovered = sample("stroke", probes, hover, baseline).find(line => line.id === "group-none");
  for (const line of rest.slice(0, 3)) {
    const expected = probes.lines.find(probe => probe.id === line.id);
    check(nearly(expected.color, parseHex(frameLine(key)), 0) && Math.abs(line.width - line.expected) < .22,
      key + " default graphite stroke " + JSON.stringify(line));
  }
  const dashed = rest.find(line => line.id === "dashed");
  check(dashed.min < .15 && Math.abs(dashed.max - 3) < .20,
    key + " dash/gap " + JSON.stringify(dashed));
  const hidden = rest.find(line => line.id === "group-none");
  const hoverColor = probes.lines.find(line => line.id === "group-none");
  check(hoverColor.opacity > .2 && hidden.max === 0 && hovered.min < .15 && Math.abs(hovered.max - 1) < .22,
    key + " no border / hover hint " + JSON.stringify({ hidden, hovered }));
  return { rest, hovered, hoverState: match };
}
function paletteChecks(key, mode) {
  action("open", "palette");
  move(action("paletteCamera"));
  const chips = panels.map((panel, index) => {
    const positions = action("ribbonMenu", panel);
    photo(key + "-ribbon-" + index);
    if (index === 0) {
      for (const [name, hex] of [["blue",mode === "dark" ? "#293646" : "#E9F0F7"],["white","#FFFFFF"]]) {
        move(positions[name]);
        const preview = action("ribbonPreview");
        const rgb = sample("palette", preview, photo(key + "-preview-" + name)).preview;
        check(nearly(rgb, parseHex(hex), 3), key + " preview " + name + " observed " + rgb + " expected " + hex);
      }
      move(positions.out);
      check(action("ribbonPreview").color === positions.previous, "Hover did not revert");
    }
    const role = ["color", "border", "font"][index];
    const observed = {};
    const compare = (name, actual, expected) => {
      observed[name] = actual;
      check(nearly(actual, expected), key + " " + panel + " " + name + " pixel " + actual + " expected " + expected);
    };
    if (role === "color") {
      const probes = action("paletteMenu", { label: panel, group: "浅色" });
      const fills = sample("palette", probes, photo(key + "-palette-menu-light"));
      check(probes.chips.length === light.length, panel + " missing light colours");
      for (const [name, day, dark] of light) compare("浅色 " + name, fills["浅色 " + name], parseHex(mode === "dark" ? dark : day));
    }
    const probes = action("paletteMenu", { label: panel, group: "经典" });
    const file = photo(key + "-palette-menu-" + index);
    const seen = role === "font" ? Object.fromEntries(probes.chips.map(chip => [chip.name, chip.ink]))
      : sample("palette", role === "border" ? { ...probes, chips: probes.edges } : probes, file);
    // A classic background shows the card's own blend, graphite its own shade; white is already a light colour.
    const targets = Object.fromEntries([
      ...classic.filter(([name]) => role !== "color" || name !== "白").map(([name, hex]) => ["经典 " + name,
        role === "color" && name !== "黑" ? blend(parseHex(hex), probes.surface, .46) : parseHex(hex)]),
      ...(role === "border" ? [] : [["经典 石墨灰", parseHex(role === "font" ? graphite : mode === "dark" ? night.graphite : "#EDEDED")]]),
    ]);
    check(Object.keys(seen).length === Object.keys(targets).length, panel + " missing swatches");
    for (const [name, expected] of Object.entries(targets)) compare(name, seen[name], expected);
    return { panel, observed };
  });
  const state = action("paletteProbes");
  const screenshot = photo(key + "-palette-fills");
  action("paletteVisibility", false);
  const baseline = photo(key + "-palette-fills-baseline");
  action("paletteVisibility", true);
  const points = Object.fromEntries(state.list.map(at => [at.name, at]));
  const observed = sample("points", { ...state, points }, screenshot, baseline);
  for (const [id, , , hex] of paletteColors) {
    const { actual, base } = observed[id];
    let expected;
    if (mode === "dark" && night[id]) expected = parseHex(night[id]);
    else if (["light-1", "white", "black"].includes(id)) expected = parseHex(hex);
    else if (id.startsWith("classic-")) {
      // Classic blends its accent once into the active theme surface.
      const match = state.list.find(row => row.name === id).style.match(/color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)(?: \/ ([\d.]+))?\)/);
      check(match, key + " classic paint is missing its expected authored blend");
      expected = blend(match.slice(1, 4).map(channel => Number(channel) * 255), base, Number(match[4] ?? 1));
    } else expected = blend(parseHex(hex), base, mode === "light" ? 1 : .44);
    check(nearly(actual, expected, 2), key + " " + id + " pixel " + actual + " expected " + expected);
  }
  check(!nearly(observed["light-3"].actual, observed["classic-3"].actual, 3),
    key + " light mist blue and classic yellow are visually indistinguishable");
  return { chips, observed, ink: action("defaultInk") };
}
function mapChecks(key) {
  action("open", "map");
  const out = {};
  for (const [label, alias] of [["浅色 云灰", "gray"], ["经典 红", "red"]]) {
    const probes = action("mapPaint", label);
    const actual = photo(key + "-mindmap-" + alias);
    action("mapVisibility", false);
    const base = photo(key + "-mindmap-" + alias + "-base");
    action("mapVisibility", true);
    const points = sample("points", probes, actual, base);
    out[alias] = points;
    for (const name of ["gap", "empty"])
      check(nearly(points[name].actual, points[name].base, 0), key + " " + alias + " " + name + " is not transparent: " + JSON.stringify(points[name]));
    for (const [name, hex] of [["root", "#6B8CF7"], ["opaque", "#BF76A4"]])
      check(nearly(points[name].actual, parseHex(hex), 0), key + " " + alias + " " + name + " actual " + points[name].actual);
    // The captured RGB blend is converted from the monitor's profile back to sRGB.
    check(nearly(points.translucent.actual, blend(parseHex("#64AC56"), points.translucent.base, .5), 4),
      key + " " + alias + " unexpected translucent blend " + JSON.stringify(points.translucent));
  }
  check(!nearly(out.gray.gap.actual, out.red.gap.actual, 3), key + " backdrop colors did not actually differ");
  return out;
}

function main() {
  check(fs.realpathSync(run("vault", "info=path")) === fs.realpathSync(vault), "CLI resolved the wrong vault.");
  execFileSync("python3", ["-c", "import PIL"]);
  const initial = evaluate(boot, token, vault, grid, palette, map, appearance);
  const report = { ...initial, output, themes: [] };
  let failed = false;
  const record = (target, name, run) => {
    try {
      target[name] = run();
      console.log("PASS " + name);
    } catch (error) {
      target[name] = { error: error.message };
      console.error("FAIL " + name + " " + error.message);
      failed = true;
    }
  };
  try {
    action("theme", { mode: "light" });
    if (enabled("C1")) record(report, "C1 desktop defaults and editing", () => action("defaults"));
    if (enabled("C2")) record(report, "C2 desktop appearance persistence", () => {
      action("open", "palette");
      action("paletteCamera");
      action("palettePersist", false);
      action("palettePersist", true);
      return true;
    });
    let testedThemes = 0;
    for (const { name, version, css } of themes) {
      const results = { name, version };
      for (const mode of ["light", "dark"]) {
        const key = name.toLowerCase().replace(/ /g, "-") + "-" + mode;
        if (selectedTheme && !selectedTheme.split(",").includes(key)) continue;
        if (!report.themes.includes(results)) report.themes.push(results);
        testedThemes++;
        let applied;
        record(results, key + " CSS", () => {
          applied = action("theme", { mode, css });
          check(applied.body && applied.applied, "Theme CSS did not load");
          return applied;
        });
        if (!applied?.applied) continue;
        if (enabled("C1")) {
          record(results, key + " C1 stroke pixels", () => strokes(key));
          record(results, key + " C1 default, dash and hover pixels", () => appearanceChecks(key));
        }
        if (enabled("C2")) record(results, key + " C2 palette pixels", () => paletteChecks(key, mode));
        if (enabled("F2")) record(results, key + " F2 mindmap pixels", () => mapChecks(key));
      }
    }
    check(testedThemes > 0, "No theme modes matched --theme=" + selectedTheme);
  } finally {
    try {
      action("cleanup");
    } finally {
      fs.writeFileSync(path.join(output, "report.json"), JSON.stringify(report, null, 2));
      console.log("Pixel verification artifacts written to " + output);
    }
  }
  if (failed) process.exitCode = 1;
}
main();
