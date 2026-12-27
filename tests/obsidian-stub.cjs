// What "obsidian" resolves to in the Node unit tests (the package ships only type declarations).
// Unit tests run the platform-neutral modules; Platform reports a non-Mac host so shortcut labels are stable.
exports.apiVersion = "1.15.0";
exports.Platform = { isMacOS: false };
// The host language, Obsidian's own default unless a test sets `language` to another code.
exports.language = "en";
exports.getLanguage = () => exports.language;

// Minimum host surface to load the plugin entry point without an Obsidian process.
// Test cases supply workspace, vault and view behavior explicitly.
exports.View = class View {};
exports.FileView = class FileView extends exports.View {};
exports.Plugin = class Plugin {
  register(cleanup) { (this.cleanup ??= []).push(cleanup); }
};
exports.WorkspaceLeaf = class WorkspaceLeaf {
  async setViewState(state, extra) { this.changes.push([state, extra]); }
};
exports.PluginSettingTab = class PluginSettingTab { containerEl = { addClass() {} }; };
exports.FuzzySuggestModal = class FuzzySuggestModal {};
exports.Modal = class Modal {};
exports.TFile = class TFile {};
exports.TFolder = class TFolder {};
exports.Scope = class Scope {};
exports.MarkdownRenderer = {};
exports.Menu = class Menu {};
exports.Notice = class Notice {};
exports.addIcon = () => {};
exports.requestUrl = () => { throw Error("Unexpected network request"); };
exports.htmlToMarkdown = () => { throw Error("Unexpected DOM call"); };
exports.normalizePath = () => { throw Error("Unexpected path normalization"); };
exports.setIcon = () => { throw Error("Unexpected DOM call"); };
