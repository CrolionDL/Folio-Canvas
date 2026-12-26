/**
 * The canvas can take the light or the dark look on its own, apart from the rest of Obsidian.
 *
 * The board's host always carries `data-folio-mode` ("light" or "dark"): the plugin's own styles read
 * that, never `body.theme-dark`. When the canvas is set to the mode Obsidian is not in, the host also
 * takes Obsidian's theme class. Obsidian sets only the base colours on `.theme-light`/`.theme-dark` and
 * derives the rest (`--background-primary`, `--text-normal`, …) on `body`, where they are computed
 * once; so the derived declarations are repeated on the host (as its own custom properties), where
 * they follow its class.
 */
export type CanvasTheme = "system" | "light" | "dark";
export type ThemeMode = "light" | "dark";

const SCOPE = "fc-theme-scope";
const cache = new WeakMap<Document, { sheets: number, declarations: [string, string][] }>();
/** The properties each scoped host was given, so they can be taken off again. */
const given = new WeakMap<HTMLElement, string[]>();

function isStyleRule(rule: CSSRule): rule is CSSStyleRule {
  // Popout windows have their own CSSStyleRule, so test the shape, not the class.
  return "selectorText" in rule && "style" in rule;
}

/** The custom properties `body` derives from the theme's base colours. */
function derivedDeclarations(doc: Document) {
  const base = new Set<string>();
  const body = new Map<string, string>();
  for (const sheet of Array.from(doc.styleSheets)) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue;
    }
    for (const rule of Array.from(rules)) {
      if (!isStyleRule(rule)) continue;
      const selectors = rule.selectorText.split(",").map((s) => s.trim());
      const themed = selectors.some((s) => s === ".theme-light" || s === ".theme-dark");
      if (!themed && !selectors.includes("body")) continue;
      for (let i = 0; i < rule.style.length; i++) {
        const name = rule.style.item(i);
        if (!name.startsWith("--")) continue;
        if (themed) base.add(name);
        else body.set(name, rule.style.getPropertyValue(name).trim());
      }
    }
  }
  // Keep what depends on a base colour, directly or through another derived property.
  const copy = new Set<string>();
  for (let changed = true; changed;) {
    changed = false;
    for (const [name, value] of body) {
      if (copy.has(name) || base.has(name)) continue;
      const refs = Array.from(value.matchAll(/var\(\s*(--[\w-]+)/g), (m) => m[1]);
      if (refs.some((ref) => base.has(ref) || copy.has(ref))) {
        copy.add(name);
        changed = true;
      }
    }
  }
  return Array.from(copy, (name): [string, string] => [name, body.get(name) ?? ""]);
}

/** The derived declarations for a document, read again when its stylesheets change. */
function declarationsFor(doc: Document) {
  const sheets = doc.styleSheets.length;
  let entry = cache.get(doc);
  if (!entry || entry.sheets !== sheets) cache.set(doc, entry = { sheets, declarations: derivedDeclarations(doc) });
  return entry.declarations;
}

function unscope(host: HTMLElement) {
  for (const name of given.get(host) ?? []) host.style.removeProperty(name);
  given.delete(host);
}

/** The mode Obsidian shows. */
function obsidianMode(doc: Document): ThemeMode {
  return doc.body.classList.contains("theme-dark") ? "dark" : "light";
}

/** Puts the canvas theme on the board's host; returns the mode it shows. */
function applyCanvasTheme(host: HTMLElement, theme: unknown): ThemeMode {
  const doc = host.ownerDocument;
  const obsidian = obsidianMode(doc);
  const mode: ThemeMode = theme === "light" || theme === "dark" ? theme : obsidian;
  const scoped = mode !== obsidian;
  if (host.dataset.folioMode !== mode) host.dataset.folioMode = mode;
  host.classList.toggle(SCOPE, scoped);
  host.classList.toggle("theme-dark", scoped && mode === "dark");
  host.classList.toggle("theme-light", scoped && mode === "light");
  if (!scoped) {
    unscope(host);
    return mode;
  }
  const declarations = declarationsFor(doc);
  const names = new Set(declarations.map(([name]) => name));
  for (const name of given.get(host) ?? []) if (!names.has(name)) host.style.removeProperty(name);
  for (const [name, value] of declarations) if (host.style.getPropertyValue(name) !== value) host.style.setProperty(name, value);
  given.set(host, [...names]);
  return mode;
}

/** Takes the canvas theme off a host the board leaves. */
function clearCanvasTheme(host: HTMLElement) {
  delete host.dataset.folioMode;
  host.classList.remove(SCOPE, "theme-dark", "theme-light");
  unscope(host);
}

/** The mode the canvas around `el` shows, else Obsidian's. */
function modeOf(el: Element): ThemeMode {
  const mode = el.closest<HTMLElement>("[data-folio-mode]")?.dataset.folioMode;
  return mode === "dark" || mode === "light" ? mode : obsidianMode(el.ownerDocument);
}

/** Gives a menu or bar mounted outside the canvas the theme and colours of the canvas around `from`. */
function dressFromCanvas(el: HTMLElement, from: Element) {
  applyCanvasTheme(el, modeOf(from));
  const colors = from.closest<HTMLElement>("[data-folio-colors]")?.dataset.folioColors;
  if (colors) el.dataset.folioColors = colors;
  const menus = from.closest<HTMLElement>("[data-folio-menus]")?.dataset.folioMenus;
  if (menus) el.dataset.folioMenus = menus;
}

export { applyCanvasTheme, clearCanvasTheme, dressFromCanvas, modeOf };
