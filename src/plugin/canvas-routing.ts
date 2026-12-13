import { WorkspaceLeaf, type App, type ViewState } from "obsidian";

// Only the explicit native command is exempt, not a future request for the same file.
const nativeRequests = new WeakSet<ViewState>();

export async function openNativeCanvas(leaf: WorkspaceLeaf, path: string) {
  const request = { type: "canvas", state: { file: path }, active: true };
  nativeRequests.add(request);
  try {
    await leaf.setViewState(request);
  } finally {
    nativeRequests.delete(request);
  }
}

export function matchesFolder(path: string, folders: readonly string[]) {
  if (!path.endsWith(".canvas") || path.startsWith("/") || /(^|\/)\.{1,2}(\/|$)/.test(path)) return false;
  return folders.some(folder => folder === "/" ||
    (folder.length > 0 && path.startsWith(folder.replace(/\/+$/, "") + "/")));
}

// file-open is too late: closing the native view can already rewrite the file.
// The public method is not an official routing hook. Keep this adapter reversible,
// forward the original receiver and all arguments, and never retry via native.
export function installCanvasRouting(app: App, type: string, folders: () => readonly string[]) {
  type SetState = (this: WorkspaceLeaf, ...args: Parameters<WorkspaceLeaf["setViewState"]>) => Promise<void>;
  const target: { setViewState: SetState } = WorkspaceLeaf.prototype;
  const previous = target.setViewState;
  if (typeof previous !== "function") throw Error("WorkspaceLeaf.setViewState unavailable");
  let route: ((leaf: WorkspaceLeaf, state: ViewState) => ViewState) | undefined = (leaf, state) => {
    const path = state.state?.file;
    if (state.type !== "canvas" || typeof path !== "string" || nativeRequests.has(state) ||
        leaf.view?.app !== app || !matchesFolder(path, folders())) return state;
    return { ...state, type };
  };
  function routed(this: WorkspaceLeaf, ...args: Parameters<WorkspaceLeaf["setViewState"]>) {
    if (route) args[0] = route(this, args[0]);
    return previous.apply(this, args);
  }
  target.setViewState = routed;
  return () => {
    // A later plugin may have wrapped us. Leave its method intact and become transparent.
    route = undefined;
    if (target.setViewState === routed) target.setViewState = previous;
  };
}
