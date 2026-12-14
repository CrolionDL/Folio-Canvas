import type { LanguageSetting } from "../i18n/index.ts";

export interface Preferences {
  /** Interface language: "auto" follows Obsidian. */
  language: LanguageSetting;
  grid: string;
  snap: boolean;
  gridSize: number;
  background: string;
  doubleClick: string;
  pasteText: string;
  blankDrag: string;
  hiddenTools: string[] | null;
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
}
