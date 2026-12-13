import type { TFile, Vault } from "obsidian";
import { CanvasDocument } from "./document.ts";

type ConflictHandler = (local: string, original: TFile) => Promise<TFile>;

class FileSession {
  declare readonly vault: Vault;
  declare file: TFile;
  declare base: string;
  declare doc: CanvasDocument;
  declare readonly onConflict: ConflictHandler;
  declare queue: Promise<void>;

  constructor(vault: Vault, file: TFile, source: string, onConflict: ConflictHandler) {
    this.vault = vault;
    this.file = file;
    this.base = source;
    this.doc = new CanvasDocument(source);
    this.onConflict = onConflict;
    this.queue = Promise.resolve();
  }
  save(): Promise<void> {
    const run = async () => {
      const target = this.doc.source;
      if (target === this.base) return;
      let conflict = false;
      // Throw inside process to avoid even a no-op write to the external original.
      const marker = Error("conflict");
      try {
        await this.vault.process(this.file, (current) => {
          if (current !== this.base && current !== target) {
            conflict = true;
            throw marker;
          }
          return target;
        });
      } catch (error) {
        if (!conflict) throw error;
        const file = await this.onConflict(target, this.file);
        this.file = file;
      }
      this.base = target;
    };
    this.queue = this.queue.catch(() => {}).then(run);
    return this.queue;
  }
}
export { FileSession };
