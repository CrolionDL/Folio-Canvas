import type { TFile } from "obsidian";

/**
 * Looks up a link's short name as the vault stood before a rename: the file it named, or null
 * when several files shared it. Names that never pointed into the renamed item answer undefined.
 */
export type PriorNames = (name: string) => string | null | undefined;

// Same test as /\.md$/i, without scanning the whole path.
function markdown(path: string) {
  const n = path.length;
  return n >= 3 && path.charCodeAt(n - 3) === 46 &&
    (path.charCodeAt(n - 2) | 32) === 109 && (path.charCodeAt(n - 1) | 32) === 100;
}

/**
 * The short-name index from just before `oldPath` became `path`, kept to the names of files that
 * were at or under `oldPath`. Only those names can resolve to a path the rename changes; any other
 * name resolves elsewhere, which relink leaves alone, so the full index would answer the same.
 * A short name is a file name, or a Markdown file name without ".md".
 * Call it while handling the rename event: `files` must be the vault as that event left it.
 */
export function priorNames(files: readonly TFile[], oldPath: string, path: string, folder: boolean): PriorNames {
  const moved = (p: string) => p === path || (folder && p.startsWith(path + "/"));
  const prior = (p: string) => moved(p) ? oldPath + p.slice(path.length) : p;
  // Wanted names grouped by length, so most files are ruled out without slicing their path.
  const wanted = new Map<number, Set<string>>();
  const want = (name: string) => {
    const group = wanted.get(name.length);
    if (group) group.add(name);
    else wanted.set(name.length, new Set([name]));
  };
  const names = (p: string) => {
    const name = p.slice(p.lastIndexOf("/") + 1);
    want(name);
    if (markdown(name)) want(name.slice(0, -3));
  };
  if (!folder) names(oldPath);
  else for (const f of files) {
    const p = prior(f.path);
    if (p === oldPath || p.startsWith(oldPath + "/")) names(p);
  }
  const index = new Map<string, string | null>();
  const record = (key: string, p: string) => index.set(key, index.has(key) ? null : p);
  // The name at `start` in `p`, `trim` characters short, if wanted.
  const find = (p: string, start: number, group: Set<string> | undefined, trim: number) => {
    if (!group) return;
    if (group.size > 4) {
      const key = p.slice(start, p.length - trim);
      if (group.has(key)) record(key, p);
    } else for (const key of group) if (p.startsWith(key, start)) record(key, p);
  };
  for (const f of files) {
    const p = prior(f.path);
    const start = p.lastIndexOf("/") + 1;
    const length = p.length - start;
    find(p, start, wanted.get(length), 0);
    if (markdown(p)) find(p, start, wanted.get(length - 3), 3);
  }
  return name => index.get(name);
}
