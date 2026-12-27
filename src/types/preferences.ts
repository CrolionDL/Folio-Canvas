import type { LanguageSetting } from "../i18n/index.ts";

export interface Preferences {
  /** Interface language: "auto" follows Obsidian. */
  language: LanguageSetting;
  /** "folio": the official light and dark colours; "theme": take them from the Obsidian theme. */
  colorScheme: "folio" | "theme";
  /** Toolbars, menus and panels: "violet" (Obsidian's accent when colorScheme is "theme") or "neutral" greys. */
  menuColors: "violet" | "neutral";
  /** The canvas's own light or dark look; "system" shows the mode Obsidian shows. */
  canvasTheme: import("../board/theme-scope.ts").CanvasTheme;
  grid: string;
  snap: boolean;
  gridSize: number;
  background: string;
  doubleClick: string;
  pasteText: string;
  blankDrag: string;
  hiddenTools: string[] | null;
  cardDefaults: import("../cards/defaults.ts").CardDefaults;
  fontSize: number;
  edgeRoute: string;
  arrangeGap: number;
  toolbarSide: string;
  toolbarSize: string;
  toolOrder: string[];
  shortcuts: Record<string, string>;
  folders: string[];
  connectHover: boolean;
  dropEmptyText: boolean;
  /** Read a new link card's page for its title, summary and cover. */
  linkPreview: boolean;
  /** Paste spreadsheet cells into notes with their first row as the header, in place of Obsidian's own conversion. */
  sheetPaste: boolean;
}
