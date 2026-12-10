import { readdirSync, statSync } from 'node:fs';

import type { FileSystemProbe } from './file-system-probe.js';

/** {@link FileSystemProbe} backed by `node:fs`. */
export class NodeFileSystemProbe implements FileSystemProbe {
  public isFile(path: string): boolean {
    try {
      return statSync(path, { throwIfNoEntry: false })?.isFile() ?? false;
    } catch {
      // Permission errors mean "not usable here"; the caller reports the miss.
      return false;
    }
  }

  public listDirectory(dir: string): readonly string[] {
    try {
      return readdirSync(dir);
    } catch {
      // A missing or unreadable directory just contributes no candidates.
      return [];
    }
  }
}
