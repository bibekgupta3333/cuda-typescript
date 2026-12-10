import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import type { Manifest, PackedPackage } from '../src/manifest.ts';
import { PackagingSuite } from '../src/packaging-suite.ts';
import type {
  InstalledProject,
  Output,
  PackagingToolchain,
  WorkspacePackage,
} from '../src/packaging-suite.ts';

const CORE: Manifest = {
  name: '@x/core',
  version: '1.0.0',
  exports: {
    '.': {
      '@cuda-typescript/source': './src/index.ts',
      types: './dist/index.d.ts',
      default: './dist/index.js',
    },
  },
};
const UMBRELLA: Manifest = {
  name: 'umbrella',
  version: '1.0.0',
  exports: { '.': './dist/index.js' },
  dependencies: { '@x/core': '1.0.0' },
};

/** A toolchain whose every step passes unless a test overrides it. */
class FakeToolchain implements PackagingToolchain {
  public packages: readonly WorkspacePackage[] = [
    { dir: '/repo/packages/core', manifest: CORE },
    { dir: '/repo/packages/umbrella', manifest: UMBRELLA },
  ];
  /** Manifests "inside" the tarballs, by name (default: the source manifest). */
  public readonly packedManifests = new Map<string, Manifest>();
  public readonly publintProblems = new Map<string, readonly string[]>();
  public readonly attwProblems = new Map<string, readonly string[]>();
  public readonly installErrors = new Map<string, Error>();
  public readonly lockEntries = new Map<string, Record<string, { resolved?: string }>>();
  public readonly missingFiles = new Set<string>();
  public readonly importErrors = new Map<string, Error>();
  public readonly installed: string[] = [];
  public readonly imported: string[] = [];

  public publishedPackages(): readonly WorkspacePackage[] {
    return this.packages;
  }

  public pack(pkg: WorkspacePackage): PackedPackage {
    return {
      name: pkg.manifest.name,
      version: pkg.manifest.version,
      tarball: `/tmp/${pkg.manifest.name}.tgz`,
    };
  }

  public publint(
    pkg: PackedPackage,
  ): Promise<{ readonly problems: readonly string[]; readonly manifest: Manifest }> {
    const source = this.packages.find((candidate) => candidate.manifest.name === pkg.name);
    const manifest = this.packedManifests.get(pkg.name) ?? source?.manifest ?? CORE;
    return Promise.resolve({ problems: this.publintProblems.get(pkg.name) ?? [], manifest });
  }

  public attw(pkg: PackedPackage): readonly string[] {
    return this.attwProblems.get(pkg.name) ?? [];
  }

  public install(manifest: Manifest): InstalledProject {
    const error = this.installErrors.get(manifest.name);
    if (error !== undefined) throw error;
    this.installed.push(manifest.name);
    return {
      dir: `/consumers/${manifest.name}`,
      lock: { packages: this.lockEntries.get(manifest.name) ?? {} },
    };
  }

  public fileExists(path: string): boolean {
    return !this.missingFiles.has(path);
  }

  public importEntry(_projectDir: string, specifier: string): void {
    const error = this.importErrors.get(specifier);
    if (error !== undefined) throw error;
    this.imported.push(specifier);
  }
}

class RecordingOutput implements Output {
  public readonly logs: string[] = [];

  public log(message: string): void {
    this.logs.push(message);
  }
}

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
});
