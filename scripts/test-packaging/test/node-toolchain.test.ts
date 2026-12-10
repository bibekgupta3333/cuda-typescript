import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { CommandRunner } from '../src/command-runner.ts';
import type { Runner } from '../src/command-runner.ts';
import { IMPORT_CHECK, NodeToolchain } from '../src/node-toolchain.ts';

interface Call {
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly env?: NodeJS.ProcessEnv;
}

/** Records every call; `respond` decides the output (or throws). */
class FakeRunner implements Runner {
  public readonly calls: Call[] = [];
  public respond: (call: Call) => string = () => '';

  public packageManager(command: 'pnpm' | 'npm', args: readonly string[], cwd: string): string {
    return this.#record({ command, args, cwd });
  }

  public node(args: readonly string[], cwd: string, env: NodeJS.ProcessEnv): string {
    return this.#record({ command: 'node', args, cwd, env });
  }

  #record(call: Call): string {
    this.calls.push(call);
    return this.respond(call);
  }
}

let root: string;
let runner: FakeRunner;
let toolchain: NodeToolchain;

const writeJson = (path: string, value: unknown): void => {
  writeFileSync(path, JSON.stringify(value));
};

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'packaging-toolchain-test-'));
  runner = new FakeRunner();
  toolchain = new NodeToolchain({
    repoRoot: join(root, 'repo'),
    workDir: join(root, 'work'),
    runner,
    toolsDir: '/tools',
  });
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('NodeToolchain.publishedPackages', () => {
  it('lists packages with a package.json that are not private', () => {
    const packages = join(root, 'repo', 'packages');
    for (const [dir, manifest] of [
      ['core', { name: '@x/core', version: '1.0.0' }],
      ['test-kit', { name: '@x/test-kit', version: '1.0.0', private: true }],
    ] as const) {
      mkdirSync(join(packages, dir), { recursive: true });
      writeJson(join(packages, dir, 'package.json'), manifest);
    }
    mkdirSync(join(packages, 'empty'));
    writeFileSync(join(packages, 'README.md'), '');
    expect(toolchain.publishedPackages()).toEqual([
      { dir: join(packages, 'core'), manifest: { name: '@x/core', version: '1.0.0' } },
    ]);
  });
});

describe('NodeToolchain.pack', () => {
  it('runs pnpm pack into the work directory and returns the tarball path', () => {
    runner.respond = () => JSON.stringify({ filename: '/work/tarballs/x-core-1.0.0.tgz' });
    const packed = toolchain.pack({
      dir: '/repo/packages/core',
      manifest: { name: '@x/core', version: '1.0.0' },
    });
    expect(packed).toEqual({
      name: '@x/core',
      version: '1.0.0',
      tarball: resolve('/repo/packages/core', '/work/tarballs/x-core-1.0.0.tgz'),
    });
    expect(runner.calls).toEqual([
      {
        command: 'pnpm',
        args: ['pack', '--json', '--pack-destination', join(root, 'work', 'tarballs')],
        cwd: '/repo/packages/core',
      },
    ]);
  });
});

describe('NodeToolchain.attw', () => {
  const pkg = { name: '@x/core', version: '1.0.0', tarball: '/t/core.tgz' };

  it('runs attw with the esm-only profile from the tools package and passes', () => {
    runner.respond = () => 'No problems found';
    expect(toolchain.attw(pkg)).toEqual([]);
    expect(runner.calls[0]).toEqual({
      command: 'pnpm',
      args: ['exec', 'attw', '/t/core.tgz', '--profile', 'esm-only', '--format', 'ascii'],
      cwd: '/tools',
    });
  });

  it('fails a package without types, which attw itself lets through', () => {
    runner.respond = () => 'This package does not contain types.';
    expect(toolchain.attw(pkg)).toEqual(['no types found']);
  });

  it('reports attw failures', () => {
    runner.respond = () => {
      throw new Error('Import failed to resolve');
    };
    expect(toolchain.attw(pkg)).toEqual(['Import failed to resolve']);
  });
});

describe('NodeToolchain.install', () => {
  it('writes a consumer project, runs npm install without scripts and reads the lockfile', () => {
    const lock = { packages: { 'node_modules/@x/core': { resolved: 'file:/t/core.tgz' } } };
    runner.respond = ({ cwd }) => {
      writeJson(join(cwd, 'package-lock.json'), lock);
      return '';
    };
    const packed = [{ name: '@x/core', version: '1.0.0', tarball: '/t/core.tgz' }];
    const project = toolchain.install({ name: '@x/core', version: '1.0.0' }, packed);

    expect(project).toEqual({ dir: join(root, 'work', 'consumers', '@x__core'), lock });
    expect(runner.calls).toEqual([
      {
        command: 'npm',
        args: ['install', '--no-audit', '--no-fund', '--ignore-scripts'],
        cwd: project.dir,
      },
    ]);
    const consumer = JSON.parse(readFileSync(join(project.dir, 'package.json'), 'utf8')) as object;
    expect(consumer).toMatchObject({ dependencies: { '@x/core': 'file:/t/core.tgz' } });
    expect(toolchain.fileExists(join(project.dir, IMPORT_CHECK))).toBe(true);
    expect(toolchain.fileExists(join(project.dir, 'missing.js'))).toBe(false);
  });
});

describe('NodeToolchain.importEntry', () => {
  it('runs the import check in the project with NODE_OPTIONS cleared', () => {
    toolchain.importEntry('/consumer', '@x/core');
    expect(runner.calls[0]).toMatchObject({
      command: 'node',
      args: [IMPORT_CHECK, '@x/core'],
      cwd: '/consumer',
    });
    expect(runner.calls[0]?.env?.NODE_OPTIONS).toBe('');
  });
});

describe('NodeToolchain.publint', () => {
  it('lints a real tarball and returns its manifest and problems', async () => {
    const fixture = join(root, 'fixture');
    mkdirSync(fixture);
    writeJson(join(fixture, 'package.json'), {
      name: 'packaging-fixture',
      version: '1.0.0',
      type: 'module',
      exports: { '.': './missing.js' },
    });
    const output = new CommandRunner().packageManager(
      'npm',
      ['pack', '--json', '--pack-destination', root],
      fixture,
    );
    const [{ filename }] = JSON.parse(output) as [{ filename: string }];

    const result = await toolchain.publint({
      name: 'packaging-fixture',
      version: '1.0.0',
      tarball: join(root, filename),
    });

    expect(result.manifest.name).toBe('packaging-fixture');
    expect(result.problems).toEqual([
      expect.stringMatching(/^error: .*missing\.js.*does not exist/),
    ]);
  });
});
