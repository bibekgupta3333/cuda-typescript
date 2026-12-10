import { existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

import { afterEach, describe, expect, it } from 'vitest';

import { NodeToolchain } from '../src/node-toolchain.ts';
import type { PackagingToolchain } from '../src/packaging-suite.ts';
import {
  EXIT,
  KEEP_DIR_VARIABLE,
  nodeToolchain,
  runPackagingTests,
} from '../src/run-packaging-tests.ts';
import { FakeToolchain, RecordingOutput } from './support/fake-toolchain.ts';

/** Records the scratch directory each run was given. */
class ToolchainFactory {
  public readonly workDirs: string[] = [];

  readonly #toolchain: PackagingToolchain;

  constructor(toolchain: PackagingToolchain) {
    this.#toolchain = toolchain;
  }

  public readonly create = (workDir: string): PackagingToolchain => {
    this.workDirs.push(workDir);
    return this.#toolchain;
  };
}

const kept: string[] = [];

afterEach(() => {
  kept.splice(0).forEach((dir) => {
    rmSync(dir, { recursive: true, force: true });
  });
});

describe('runPackagingTests', () => {
  it('returns ok, prints a pass line and deletes the scratch directory', async () => {
    const factory = new ToolchainFactory(new FakeToolchain());
    const output = new RecordingOutput();

    expect(await runPackagingTests(output, {}, factory.create)).toBe(EXIT.ok);

    expect(output.errors).toEqual([]);
    expect(output.logs.at(-1)).toBe('Packaging tests passed.');
    const [workDir] = factory.workDirs;
    expect(workDir?.startsWith(tmpdir())).toBe(true);
    expect(existsSync(workDir ?? '')).toBe(false);
  });

  it('prints one FAIL line per problem and returns failed', async () => {
    const toolchain = new FakeToolchain();
    toolchain.importErrors.set('umbrella', new Error('boom'));
    const output = new RecordingOutput();

    expect(await runPackagingTests(output, {}, new ToolchainFactory(toolchain).create)).toBe(
      EXIT.failed,
    );

    expect(output.errors).toEqual([
      'FAIL umbrella: import("umbrella") failed: boom',
      'Packaging tests failed: 1 problem(s).',
    ]);
  });

  it('returns crashed when a step cannot run, and still cleans up', async () => {
    const toolchain = new FakeToolchain();
    toolchain.pack = () => {
      throw new Error('pnpm pack failed');
    };
    const factory = new ToolchainFactory(toolchain);
    const output = new RecordingOutput();

    expect(await runPackagingTests(output, {}, factory.create)).toBe(EXIT.crashed);

    expect(output.errors).toEqual(['Packaging tests could not run: Error: pnpm pack failed']);
    expect(existsSync(factory.workDirs[0] ?? '')).toBe(false);
  });

  it(`keeps the scratch directory when ${KEEP_DIR_VARIABLE} is set`, async () => {
    const factory = new ToolchainFactory(new FakeToolchain());
    const output = new RecordingOutput();

    await runPackagingTests(output, { [KEEP_DIR_VARIABLE]: '1' }, factory.create);

    const workDir = factory.workDirs[0] ?? '';
    kept.push(workDir);
    expect(existsSync(workDir)).toBe(true);
    expect(output.logs.at(-1)).toBe(`Kept ${workDir}`);
  });
});

describe('nodeToolchain', () => {
  it('builds the real toolchain for a scratch directory', () => {
    expect(nodeToolchain(tmpdir())).toBeInstanceOf(NodeToolchain);
  });
});
