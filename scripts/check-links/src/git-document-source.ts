import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { DocumentSource } from './types.ts';

/**
 * Reads a git working tree: tracked files plus untracked files that are not
 * ignored (so a new doc is checked before its first commit). Files deleted
 * from the working tree are left out. Throws if `root` is not in a git
 * repository or git is not installed.
 */
export class GitDocumentSource implements DocumentSource {
  readonly #root: string;

  /** @param root Directory of the working tree; paths are relative to it. */
  constructor(root: string) {
    this.#root = root;
  }

  public listFiles(): readonly string[] {
    const output = execFileSync(
      'git',
      ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
      { cwd: this.#root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: 'pipe' },
    );
    const files = output.split('\0').filter((path) => path !== '');
    return [...new Set(files)].filter((path) => existsSync(join(this.#root, path)));
  }

  public readFile(path: string): string {
    return readFileSync(join(this.#root, path), 'utf8');
  }
}
