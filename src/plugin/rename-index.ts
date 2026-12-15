import { TFile, TFolder } from "obsidian";
import type { TAbstractFile, Vault } from "obsidian";
import type { References } from "../core/references.ts";
import { priorNames, type PriorNames } from "./prior-names.ts";

/** A canvas's references as read, kept while the file is known to be unchanged. */
interface Summary {
  generation: number;
  stamp: string;
  references: References;
}

// A short link names a file by its file name, or a Markdown note without ".md".
function bare(name: string) {
  return /\.md$/i.test(name) ? name.slice(0, -3) : name;
}
function fileName(path: string) {
  return path.slice(path.lastIndexOf("/") + 1);
}
function stamp(file: TFile) {
  return file.stat ? file.stat.mtime + ":" + file.stat.size : "";
}

/**
 * What rename maintenance remembers between renames, in memory only and each part built on
 * first use: the canvases in the vault; files by short name, only once a rename has a canvas to
 * update; and each canvas's references from its last read, dropped when the file changes.
 * Vault events keep the first two in step with the file list. A file found missing on use
 * rebuilds the names from the file list, and a deleted folder drops both until next use.
 */
export class RenameIndex {
  private canvases: Set<TFile> | null = null;
  private names: Map<string, TFile | TFile[]> | null = null;
  private readonly summaries = new Map<TFile, Summary>();
  private readonly generations = new WeakMap<TFile, number>();

  private readonly vault: Vault;
  constructor(vault: Vault) {
    this.vault = vault;
  }

  private add(file: TFile, name: string) {
    const names = this.names as Map<string, TFile | TFile[]>;
    const key = bare(name);
    const entry = names.get(key);
    if (!entry) names.set(key, file);
    else if (entry !== file && !(Array.isArray(entry) && entry.includes(file)))
      names.set(key, Array.isArray(entry) ? [...entry, file] : [entry, file]);
  }
  private remove(file: TFile, name: string) {
    const names = this.names as Map<string, TFile | TFile[]>;
    const key = bare(name);
    const entry = names.get(key);
    if (entry === file) names.delete(key);
    else if (Array.isArray(entry) && entry.includes(file)) {
      const rest = entry.filter(f => f !== file);
      names.set(key, rest.length === 1 ? rest[0] : rest);
    }
  }

  /** Whether the vault has a canvas. Lists the canvases on first use. */
  hasCanvas() {
    this.canvases ??= new Set(this.vault.getFiles().filter(f => f.extension === "canvas"));
    return this.canvases.size > 0;
  }

  /**
   * The short names of `file` before it became `path`, as {@link priorNames} would answer from
   * the file list. Builds the names on first use.
   */
  priorNames(file: TFile, oldPath: string, path: string): PriorNames {
    if (!this.names) return this.rebuild(oldPath, path);
    const names = this.names;
    const wanted = [fileName(oldPath)];
    if (bare(wanted[0]) !== wanted[0]) wanted.push(bare(wanted[0]));
    const index = new Map<string, string | null>();
    for (const key of wanted) {
      // The renamed file had this name. Others: a file named `key` is listed under bare(key),
      // one named `key`.md under `key`.
      index.set(key, oldPath);
      for (const list of new Set([names.get(key), names.get(bare(key))])) {
        for (const f of Array.isArray(list) ? list : list ? [list] : []) {
          if (f === file) continue;
          if (this.vault.getAbstractFileByPath(f.path) !== f) return this.rebuild(oldPath, path);
          const name = f.name;
          if (name === key || bare(name) === key) index.set(key, null);
        }
      }
    }
    return name => index.get(name);
  }
  private rebuild(oldPath: string, path: string): PriorNames {
    const files = this.vault.getFiles();
    this.names = new Map();
    for (const f of files) this.add(f, f.name);
    return priorNames(files, oldPath, path, false);
  }

  created(file: TAbstractFile) {
    if (!(file instanceof TFile)) return;
    if (file.extension === "canvas") this.canvases?.add(file);
    if (this.names) this.add(file, file.name);
  }
  deleted(file: TAbstractFile) {
    if (file instanceof TFile) {
      this.summaries.delete(file);
      this.canvases?.delete(file);
      if (this.names) this.remove(file, file.name);
    } else if (file instanceof TFolder) {
      // The host also reports each file inside; list again rather than rely on it.
      this.canvases = this.names = null;
      for (const f of this.summaries.keys())
        if (this.vault.getAbstractFileByPath(f.path) !== f) this.summaries.delete(f);
    }
  }
  modified(file: TAbstractFile) {
    if (file instanceof TFile) this.generations.set(file, this.generation(file) + 1);
  }
  /** Call first when handling a rename. Folders keep their files' names. */
  renamed(file: TAbstractFile, oldPath: string) {
    if (!(file instanceof TFile)) return;
    this.modified(file);
    if (file.extension === "canvas") this.canvases?.add(file);
    else this.canvases?.delete(file);
    if (!this.names) return;
    this.remove(file, fileName(oldPath));
    this.add(file, file.name);
  }

  generation(file: TFile) {
    return this.generations.get(file) ?? 0;
  }
  /** The references read from `file`, unless it changed since. */
  references(file: TFile): References | undefined {
    const summary = this.summaries.get(file);
    if (!summary || summary.generation !== this.generation(file) || summary.stamp !== stamp(file)) return;
    return summary.references;
  }
  /** Remembers what `file` held when `generation` and `fileStamp` were current. */
  remember(file: TFile, generation: number, fileStamp: string, references: References) {
    this.summaries.set(file, { generation, stamp: fileStamp, references });
  }
  stamp(file: TFile) {
    return stamp(file);
  }
}
