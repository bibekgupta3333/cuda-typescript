import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { GitDocumentSource } from '../src/git-document-source.ts';
import { EXIT, runLinkCheck } from '../src/run-link-check.ts';
import type { Output } from '../src/run-link-check.ts';

/** Collects what `runLinkCheck` prints. */
class RecordingOutput implements Output {
  public readonly logs: string[] = [];
  public readonly errors: string[] = [];

  public log(message: string): void {
    this.logs.push(message);
  }

  public error(message: string): void {
    this.errors.push(message);
  }
}

const ENTRY_POINT = fileURLToPath(new URL('../src/main.ts', import.meta.url));

let root: string;

const write = (path: string, text: string): void => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
};

const git = (...args: string[]): void => {
  execFileSync('git', args, { cwd: root, stdio: 'pipe' });
};

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'check-links-'));
  git('init', '--quiet');
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('GitDocumentSource', () => {
  it('lists tracked and untracked files, skipping ignored and deleted ones', () => {
    write('.gitignore', 'ignored.md\n');
    write('tracked.md', '# T');
    write('docs/ünïcode name.md', '# U');
    write('deleted.md', '# D');
    git('add', '.');
    write('untracked.md', '# N');
    write('ignored.md', '# I');
    unlinkSync(join(root, 'deleted.md'));

    expect(new GitDocumentSource(root).listFiles().toSorted()).toEqual([
      '.gitignore',
      'docs/ünïcode name.md',
      'tracked.md',
      'untracked.md',
    ]);
  });

  it('reads a file as UTF-8', () => {
    write('a.md', '# Café');
    expect(new GitDocumentSource(root).readFile('a.md')).toBe('# Café');
  });

  it('throws outside a git repository', () => {
    rmSync(join(root, '.git'), { recursive: true, force: true });
    expect(() => new GitDocumentSource(root).listFiles()).toThrow();
  });
});

describe('runLinkCheck', () => {
  it('succeeds when every link resolves', () => {
    write('README.md', '# Readme\n[docs](docs/a.md#a)');
    write('docs/a.md', '# A');
    const output = new RecordingOutput();

    expect(runLinkCheck(root, output)).toBe(EXIT.ok);
    expect(output.errors).toEqual([]);
    expect(output.logs).toEqual(['check-links: all relative links and anchors resolve']);
  });

  it('prints each broken link and fails', () => {
    write('README.md', '# Readme\n\n[docs](docs/missing.md)\n[here](#nowhere)');
    const output = new RecordingOutput();

    expect(runLinkCheck(root, output)).toBe(EXIT.broken);
    expect(output.errors).toEqual([
      'README.md:3: docs/missing.md: docs/missing.md does not exist',
      'README.md:4: #nowhere: no heading #nowhere in README.md',
      'check-links: 2 broken link(s)',
    ]);
  });

  it('reports a repository it cannot read with a distinct exit code', () => {
    rmSync(join(root, '.git'), { recursive: true, force: true });
    const output = new RecordingOutput();

    expect(runLinkCheck(root, output)).toBe(EXIT.failed);
    expect(output.errors).toHaveLength(1);
    expect(output.errors[0]).toMatch(/^check-links: could not read the repository: /);
  });
});

describe('main.ts entry point', () => {
  /** Runs the real entry file in a child Node, as `pnpm check:links` does. */
  const runEntryPoint = (): { status: number | null; stdout: string; stderr: string } => {
    const result = spawnSync(process.execPath, [ENTRY_POINT], { cwd: root, encoding: 'utf8' });
    return { status: result.status, stdout: result.stdout, stderr: result.stderr };
  };

  it('runs the check when executed, not only when imported', () => {
    write('README.md', '# Readme\n[docs](docs/a.md)');
    write('docs/a.md', '# A');

    const { status, stdout } = runEntryPoint();
    expect(stdout).toContain('check-links: all relative links and anchors resolve');
    expect(status).toBe(EXIT.ok);
  });

  it('exits non-zero on a broken link', () => {
    write('README.md', '[docs](docs/missing.md)');

    const { status, stderr } = runEntryPoint();
    expect(stderr).toContain('README.md:1: docs/missing.md: docs/missing.md does not exist');
    expect(status).toBe(EXIT.broken);
  });
});
