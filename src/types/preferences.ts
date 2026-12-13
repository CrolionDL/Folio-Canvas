export interface Preferences {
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
