import { t } from "../i18n/index.ts";
import { FuzzySuggestModal, TFolder } from "obsidian";

/** Picks a vault folder by name. */
class FolderPicker extends FuzzySuggestModal<TFolder> {
  declare choose: (folder: TFolder) => void;
  constructor(app: import("obsidian").App, choose: (folder:TFolder)=>void) {
    super(app);
    this.choose = choose;
    this.setPlaceholder(t("settings.chooseAFolder"));
  }
  getItems() {
    return this.app.vault.getAllLoadedFiles().filter((f) => f instanceof TFolder);
  }
  getItemText(folder: TFolder) {
    return folder.isRoot() ? t("settings.root") : folder.path;
  }
  onChooseItem(folder: TFolder) {
    this.choose(folder);
  }
}

export { FolderPicker };
