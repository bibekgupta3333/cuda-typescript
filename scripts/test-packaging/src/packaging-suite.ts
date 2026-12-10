import { join } from 'node:path';

import {
  entrySpecifiers,
  exportTargets,
  internalDependencyProblems,
  registryInstalls,
} from './manifest.ts';
import type { Lockfile, Manifest, PackedPackage } from './manifest.ts';

/** A package under `packages/` with its source `package.json`. */
export interface WorkspacePackage {
  readonly dir: string;
  readonly manifest: Manifest;
}

/** A consumer project with one package installed. */
export interface InstalledProject {
  readonly dir: string;
  readonly lock: Lockfile;
}

/** The I/O the suite needs. `NodeToolchain` is the real one; tests pass a fake. */
export interface PackagingToolchain {
  /** Non-private packages under `packages/`. */
  publishedPackages(): readonly WorkspacePackage[];
  pack(pkg: WorkspacePackage): PackedPackage;
  /** publint problems for the tarball, and the `package.json` inside it. */
  publint(
    pkg: PackedPackage,
  ): Promise<{ readonly problems: readonly string[]; readonly manifest: Manifest }>;
  /** arethetypeswrong problems for the tarball (empty when it passes). */
  attw(pkg: PackedPackage): readonly string[];
  /** Installs `manifest`'s tarball alone into a fresh project; throws if npm fails. */
  install(manifest: Manifest, packed: readonly PackedPackage[]): InstalledProject;
  fileExists(path: string): boolean;
  /** Imports `specifier` from `projectDir` in a fresh Node process; throws if it fails. */
  importEntry(projectDir: string, specifier: string): void;
}

/** Where the suite writes progress: `console` in production, a fake in tests. */
export interface Output {
  log(message: string): void;
}

/**
 * Packaging tests (WBS 10.11): packs every published package, lints the
 * tarballs, then installs each one alone in a clean project and imports every
 * entry point. Collects every failure instead of stopping at the first one.
 */
export class PackagingSuite {
  readonly #toolchain: PackagingToolchain;
  readonly #output: Output;
  readonly #failures: string[] = [];

  constructor(toolchain: PackagingToolchain, output: Output) {
    this.#toolchain = toolchain;
    this.#output = output;
  }

  /** Runs every check; resolves to the failures (empty when everything passed). */
  public async run(): Promise<readonly string[]> {
    this.#failures.length = 0; // a second run reports only its own failures
    const packages = this.#toolchain.publishedPackages();
    if (packages.length === 0) return ['no published packages found under packages/'];
    const packed = packages.map((pkg) => {
      const tarball = this.#toolchain.pack(pkg);
      this.#output.log(`packed ${tarball.name}@${tarball.version}`);
      return tarball;
    });
    const versions = new Map(packed.map((pkg) => [pkg.name, pkg.version]));
    const manifests = await Promise.all(packed.map((pkg) => this.#lint(pkg, versions)));
    // Installing a tarball that already failed lint only adds noise.
    if (this.#failures.length === 0) {
      manifests.forEach((manifest) => {
        this.#installAndImport(manifest, packed);
      });
    }
    return [...this.#failures];
  }

  #fail(name: string, message: string): void {
    this.#failures.push(`${name}: ${message}`);
  }

  async #lint(pkg: PackedPackage, versions: ReadonlyMap<string, string>): Promise<Manifest> {
    const { problems, manifest } = await this.#toolchain.publint(pkg);
    problems.forEach((problem) => {
      this.#fail(pkg.name, `publint: ${problem}`);
    });
    this.#toolchain.attw(pkg).forEach((problem) => {
      this.#fail(pkg.name, `arethetypeswrong: ${problem}`);
    });
    internalDependencyProblems(manifest, versions).forEach((problem) => {
      this.#fail(pkg.name, problem);
    });
    return manifest;
  }

  #installAndImport(manifest: Manifest, packed: readonly PackedPackage[]): void {
    let project: InstalledProject;
    try {
      project = this.#toolchain.install(manifest, packed);
    } catch (error) {
      this.#fail(manifest.name, `npm install failed: ${(error as Error).message}`);
      return;
    }
    this.#output.log(`installed ${manifest.name}`);
    registryInstalls(project.lock, new Set(packed.map((pkg) => pkg.name))).forEach((problem) => {
      this.#fail(manifest.name, problem);
    });
    const installedDir = join(project.dir, 'node_modules', ...manifest.name.split('/'));
    exportTargets(manifest.exports)
      .filter((target) => !this.#toolchain.fileExists(join(installedDir, target)))
      .forEach((target) => {
        this.#fail(manifest.name, `exports target ${target} is not in the tarball (check "files")`);
      });
    entrySpecifiers(manifest).forEach((specifier) => {
      try {
        this.#toolchain.importEntry(project.dir, specifier);
        this.#output.log(`imported ${specifier}`);
      } catch (error) {
        this.#fail(manifest.name, `import("${specifier}") failed: ${(error as Error).message}`);
      }
    });
  }
}
