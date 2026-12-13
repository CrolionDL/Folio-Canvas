import type { App } from "obsidian";
import type { Preferences } from "./preferences.ts";

/** Mounted views always belong to an Obsidian window, including pop-outs. */
export type ViewWindow = NonNullable<Document["defaultView"]>;
export type ViewDocument = Document & { defaultView: ViewWindow };

/** The view a Board lives in (CanvasView in plugin/canvas-view.ts). */
export interface BoardView {
  app: App;
  preferences?: Preferences;
  savePreferences?(): void;
  markdown(text: string, element: HTMLElement, path?: string): Promise<void>;
  scheduleSave(): void;
}
