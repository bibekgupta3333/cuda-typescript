import type { Manifest, PackedPackage } from '../../src/manifest.ts';
import type {
  InstalledProject,
  PackagingToolchain,
  WorkspacePackage,
} from '../../src/packaging-suite.ts';
import type { ConsoleOutput } from '../../src/run-packaging-tests.ts';

/** Test doubles shared by the suite and command tests. */
export const CORE: Manifest = {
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
export const UMBRELLA: Manifest = {
  name: 'umbrella',
  version: '1.0.0',
  exports: { '.': './dist/index.js' },
  dependencies: { '@x/core': '1.0.0' },
};

/** A toolchain whose every step passes unless a test overrides it. */
export class FakeToolchain implements PackagingToolchain {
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

/** Collects what the suite and the command print. */
export class RecordingOutput implements ConsoleOutput {
  public readonly logs: string[] = [];
  public readonly errors: string[] = [];

  public log(message: string): void {
    this.logs.push(message);
  }

  public error(message: string): void {
    this.errors.push(message);
  }
}
