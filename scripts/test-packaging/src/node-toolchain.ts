import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { publint } from 'publint';
import { formatMessage } from 'publint/utils';

import type { Runner } from './command-runner.ts';
import { consumerManifest } from './manifest.ts';
import type { Lockfile, Manifest, PackedPackage } from './manifest.ts';
import type { InstalledProject, PackagingToolchain, WorkspacePackage } from './packaging-suite.ts';

/** Written into each consumer project: imports `argv[2]` as a consumer would and requires some exports. */
export const IMPORT_CHECK = 'import-check.mjs';
const IMPORT_CHECK_SOURCE = [
  'const specifier = process.argv[2];',
  'const namespace = await import(specifier);',
  'if (Object.keys(namespace).length === 0) throw new Error(`${specifier} has no exports`);',
  '',
].join('\n');

/** What `NodeToolchain` needs: the repository, a scratch directory and a process runner. */
export interface NodeToolchainOptions {
  readonly repoRoot: string;
  /** Scratch directory for tarballs and consumer projects (the caller deletes it). */
  readonly workDir: string;
  readonly runner: Runner;
  /** Where `pnpm exec attw` runs: the package that depends on `@arethetypeswrong/cli`. */
  readonly toolsDir: string;
}

/** The real toolchain: pnpm, npm, publint, arethetypeswrong and Node on this machine. */
export class NodeToolchain implements PackagingToolchain {
  readonly #options: NodeToolchainOptions;

  constructor(options: NodeToolchainOptions) {
    this.#options = options;
  }

  public publishedPackages(): readonly WorkspacePackage[] {
    const root = join(this.#options.repoRoot, 'packages');
    return readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && existsSync(join(root, entry.name, 'package.json')))
      .map((entry) => {
        const dir = join(root, entry.name);
        return {
          dir,
          manifest: JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as Manifest,
        };
      })
      .filter((pkg) => pkg.manifest.private !== true);
  }

  /** `pnpm pack`, which rewrites `workspace:` specifiers the way `pnpm publish` does. */
  public pack(pkg: WorkspacePackage): PackedPackage {
    const destination = join(this.#options.workDir, 'tarballs');
    mkdirSync(destination, { recursive: true });
    const output = this.#options.runner.packageManager(
      'pnpm',
      ['pack', '--json', '--pack-destination', destination],
      pkg.dir,
    );
    const { filename } = JSON.parse(output) as { filename: string };
    return {
      name: pkg.manifest.name,
      version: pkg.manifest.version,
      tarball: resolve(pkg.dir, filename),
    };
  }

  public async publint(
    pkg: PackedPackage,
  ): Promise<{ readonly problems: readonly string[]; readonly manifest: Manifest }> {
    const bytes = readFileSync(pkg.tarball);
    const tarball = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    const { messages, pkg: manifest } = await publint({ pack: { tarball }, strict: true });
    const problems = messages.map(
      (message) =>
        `${message.type}: ${formatMessage(message, manifest, { color: false }) ?? message.code}`,
    );
    return { problems, manifest: manifest as Manifest };
  }

  /**
   * arethetypeswrong with the `esm-only` profile: the packages are ESM-only and
   * need Node 24+, so `node10` and CommonJS-from-`node16` resolution are out of
   * scope. attw exits 0 for a package with no types at all, so that is checked here.
   */
  public attw(pkg: PackedPackage): readonly string[] {
    try {
      const output = this.#options.runner.packageManager(
        'pnpm',
        ['exec', 'attw', pkg.tarball, '--profile', 'esm-only', '--format', 'ascii'],
        this.#options.toolsDir,
      );
      return output.includes('does not contain types') ? ['no types found'] : [];
    } catch (error) {
      return [(error as Error).message];
    }
  }

  /**
   * Installs the package alone into a fresh project outside the repository, so
   * no workspace `node_modules` or hoisted sibling can satisfy an import. Install
   * scripts are skipped: importing must never need a native addon (Metal, WBS
   * 4.x) or a compiler.
   */
  public install(manifest: Manifest, packed: readonly PackedPackage[]): InstalledProject {
    const dir = join(this.#options.workDir, 'consumers', manifest.name.replace('/', '__'));
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify(consumerManifest(manifest.name, packed), null, 2),
    );
    writeFileSync(join(dir, IMPORT_CHECK), IMPORT_CHECK_SOURCE);
    this.#options.runner.packageManager(
      'npm',
      ['install', '--no-audit', '--no-fund', '--ignore-scripts'],
      dir,
    );
    const lock = JSON.parse(readFileSync(join(dir, 'package-lock.json'), 'utf8')) as Lockfile;
    return { dir, lock };
  }

  public fileExists(path: string): boolean {
    return existsSync(path);
  }

  /** Default conditions only: `NODE_OPTIONS` is cleared so no inherited `--conditions` applies. */
  public importEntry(projectDir: string, specifier: string): void {
    this.#options.runner.node([IMPORT_CHECK, specifier], projectDir, {
      ...process.env,
      NODE_OPTIONS: '',
    });
  }
}
