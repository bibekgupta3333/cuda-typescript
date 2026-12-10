import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { PackagingSuite } from '../src/packaging-suite.ts';
import { FakeToolchain, RecordingOutput, UMBRELLA } from './support/fake-toolchain.ts';

const run = async (
  toolchain: FakeToolchain,
): Promise<{ failures: readonly string[]; output: RecordingOutput }> => {
  const output = new RecordingOutput();
  const failures = await new PackagingSuite(toolchain, output).run();
  return { failures, output };
};

describe('PackagingSuite', () => {
  it('packs, installs and imports every package when everything passes', async () => {
    const toolchain = new FakeToolchain();
    const { failures, output } = await run(toolchain);
    expect(failures).toEqual([]);
    expect(toolchain.installed).toEqual(['@x/core', 'umbrella']);
    expect(toolchain.imported).toEqual(['@x/core', 'umbrella']);
    expect(output.logs).toContain('packed @x/core@1.0.0');
    expect(output.logs).toContain('imported umbrella');
  });

  it('fails when there is nothing to publish', async () => {
    const toolchain = new FakeToolchain();
    toolchain.packages = [];
    expect((await run(toolchain)).failures).toEqual([
      'no published packages found under packages/',
    ]);
  });

  it('reports publint, attw and workspace-rewrite problems and skips installing', async () => {
    const toolchain = new FakeToolchain();
    toolchain.publintProblems.set('@x/core', [
      'error: pkg.exports["."].default is ./dist/index.js but the file does not exist.',
    ]);
    toolchain.attwProblems.set('@x/core', ['no types found']);
    toolchain.packedManifests.set('umbrella', {
      ...UMBRELLA,
      dependencies: { '@x/core': 'workspace:*' },
    });
    const { failures } = await run(toolchain);
    expect(failures).toEqual([
      '@x/core: publint: error: pkg.exports["."].default is ./dist/index.js but the file does not exist.',
      '@x/core: arethetypeswrong: no types found',
      'umbrella: dependencies.@x/core is still "workspace:*" in the tarball',
    ]);
    expect(toolchain.installed).toEqual([]);
  });

  it('reports an npm install failure and still checks the other packages', async () => {
    const toolchain = new FakeToolchain();
    toolchain.installErrors.set('@x/core', new Error('EBADPLATFORM'));
    const { failures } = await run(toolchain);
    expect(failures).toEqual(['@x/core: npm install failed: EBADPLATFORM']);
    expect(toolchain.imported).toEqual(['umbrella']);
  });

  it('reports internal packages installed from the registry', async () => {
    const toolchain = new FakeToolchain();
    toolchain.lockEntries.set('umbrella', {
      'node_modules/@x/core': { resolved: 'https://registry.example/core.tgz' },
    });
    expect((await run(toolchain)).failures).toEqual([
      'umbrella: node_modules/@x/core came from https://registry.example/core.tgz, not a tarball',
    ]);
  });

  it('reports exports targets missing from the installed package, ignoring the source condition', async () => {
    const toolchain = new FakeToolchain();
    toolchain.missingFiles.add(
      join('/consumers/@x/core', 'node_modules', '@x', 'core', './dist/index.d.ts'),
    );
    toolchain.missingFiles.add(
      join('/consumers/@x/core', 'node_modules', '@x', 'core', './src/index.ts'),
    );
    expect((await run(toolchain)).failures).toEqual([
      '@x/core: exports target ./dist/index.d.ts is not in the tarball (check "files")',
    ]);
  });

  it('reports a failed import', async () => {
    const toolchain = new FakeToolchain();
    toolchain.importErrors.set('umbrella', new Error("Cannot find package '@x/metal'"));
    expect((await run(toolchain)).failures).toEqual([
      `umbrella: import("umbrella") failed: Cannot find package '@x/metal'`,
    ]);
  });

  it('reports only the failures of the current run when run again', async () => {
    const toolchain = new FakeToolchain();
    toolchain.importErrors.set('umbrella', new Error('boom'));
    const suite = new PackagingSuite(toolchain, new RecordingOutput());
    expect(await suite.run()).toHaveLength(1);
    toolchain.importErrors.clear();
    expect(await suite.run()).toEqual([]);
  });
});
