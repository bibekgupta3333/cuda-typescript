/**
 * Packaging tests (WBS 10.11): proves that what `pnpm publish` would upload
 * installs and imports in a clean project, on any OS, with or without a GPU.
 *
 * For every published (non-private) package in `packages/`:
 *  1. `pnpm pack` it (pnpm rewrites `workspace:*` to real versions here);
 *  2. lint the tarball with publint (strict) and arethetypeswrong;
 *  3. check that no `workspace:` specifier survived and that internal
 *     dependencies match the version that was packed;
 *  4. `npm install` it alone into a fresh project outside the repository and
 *     check that every internal package came from a tarball, not the registry;
 *  5. import every entry point in plain Node (ESM, default conditions, so the
 *     dev-only `@cuda-typescript/source` condition can't mask a broken `dist/`).
 *
 * Run `pnpm build` first (`pnpm test:packaging` does). Set
 * `CUDA_TS_KEEP_PACKAGING_DIR=1` to keep the temporary directory for debugging.
 */
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { publint } from 'publint';
import { formatMessage } from 'publint/utils';

/** Condition that points workspace tooling at `src/`; never shipped in a tarball, so never resolved by consumers. */
const SOURCE_CONDITION = '@cuda-typescript/source';
const DEPENDENCY_FIELDS = ['dependencies', 'optionalDependencies', 'peerDependencies'] as const;
const REPO_ROOT = resolve(import.meta.dirname, '..');
const IS_WINDOWS = process.platform === 'win32';
/** Written into the consumer project: imports `argv[2]` as a consumer would and requires some exports. */
const IMPORT_CHECK = 'import-check.mjs';
const IMPORT_CHECK_SOURCE = [
  'const specifier = process.argv[2];',
  'const namespace = await import(specifier);',
  'if (Object.keys(namespace).length === 0) throw new Error(`${specifier} has no exports`);',
  '',
].join('\n');

interface Manifest {
  readonly name: string;
  readonly version: string;
  readonly private?: boolean;
  readonly exports?: unknown;
  readonly dependencies?: Readonly<Record<string, string>>;
  readonly optionalDependencies?: Readonly<Record<string, string>>;
  readonly peerDependencies?: Readonly<Record<string, string>>;
}

interface WorkspacePackage {
  readonly dir: string;
  readonly manifest: Manifest;
}

interface PackedPackage {
  readonly name: string;
  readonly version: string;
  readonly tarball: string;
}

// ---- Pure helpers ---------------------------------------------------------

/** Every file target in an `exports` map, except the dev-only source condition. */
const exportTargets = (exports: unknown): readonly string[] => {
  if (typeof exports === 'string') return [exports];
  if (exports === null || typeof exports !== 'object') return [];
  return Object.entries(exports).flatMap(([key, value]) =>
    key === SOURCE_CONDITION ? [] : exportTargets(value),
  );
};

/** Bare specifiers for every non-pattern subpath export (`.` → `name`, `./x` → `name/x`). */
const entrySpecifiers = (manifest: Manifest): readonly string[] => {
  const { exports, name } = manifest;
  const keys = exports !== null && typeof exports === 'object' ? Object.keys(exports) : [];
  if (!keys.some((key) => key.startsWith('.'))) return [name];
  return keys
    .filter((subpath) => !subpath.includes('*') && subpath !== './package.json')
    .map((subpath) => (subpath === '.' ? name : `${name}${subpath.slice(1)}`));
};

/** Problems with internal dependency specifiers in a packed manifest. */
const internalDependencyProblems = (
  manifest: Manifest,
  packedVersions: ReadonlyMap<string, string>,
): readonly string[] =>
  DEPENDENCY_FIELDS.flatMap((field) =>
    Object.entries(manifest[field] ?? {}).flatMap(([dep, spec]) => {
      if (spec.startsWith('workspace:'))
        return [`${field}.${dep} is still "${spec}" in the tarball`];
      const packed = packedVersions.get(dep);
      // pnpm rewrites workspace:*, workspace:^ and workspace:~ to these forms.
      if (packed !== undefined && ![packed, `^${packed}`, `~${packed}`].includes(spec)) {
        return [`${field}.${dep} is "${spec}" but the packed version is ${packed}`];
      }
      return [];
    }),
  );

// ---- Process runner ----------------------------------------------------------

/** Runs child processes synchronously and throws with their output when they fail. */
class CommandRunner {
  /** pnpm and npm are `.cmd` shims on Windows, which only start through a shell. */
  public packageManager(command: 'pnpm' | 'npm', args: readonly string[], cwd: string): string {
    const quoted = IS_WINDOWS ? args.map((arg) => (/\s/.test(arg) ? `"${arg}"` : arg)) : args;
    return this.#spawn(command, quoted, { cwd, env: process.env, shell: IS_WINDOWS });
  }

  /** Runs the current Node binary directly (no shell), with an explicit environment. */
  public node(args: readonly string[], cwd: string, env: NodeJS.ProcessEnv): string {
    return this.#spawn(process.execPath, args, { cwd, env, shell: false });
  }

  #spawn(
    command: string,
    args: readonly string[],
    options: { readonly cwd: string; readonly env: NodeJS.ProcessEnv; readonly shell: boolean },
  ): string {
    const { cwd } = options;
    const result = spawnSync(command, args, { ...options, encoding: 'utf8' });
    if (result.error !== undefined) throw result.error;
    if (result.status !== 0) {
      throw new Error(
        `${command} ${args.join(' ')} failed in ${cwd} (exit ${String(result.status)}):\n${result.stdout}${result.stderr}`,
      );
    }
    return result.stdout;
  }
}

// ---- The suite ----------------------------------------------------------------

class PackagingSuite {
  readonly #runner = new CommandRunner();
  readonly #failures: string[] = [];
  readonly #workDir = mkdtempSync(join(tmpdir(), 'cuda-ts-packaging-'));

  public async run(): Promise<boolean> {
    try {
      const packages = this.#publishedPackages();
      const packed = packages.map((pkg) => this.#pack(pkg));
      const versions = new Map(packed.map((pkg) => [pkg.name, pkg.version]));
      const manifests = await Promise.all(packed.map((pkg) => this.#lint(pkg, versions)));
      if (this.#failures.length > 0) return false; // installing a broken tarball only adds noise
      manifests.forEach((manifest) => {
        try {
          this.#checkInstalled(this.#install(manifest, packed), manifest);
        } catch (error) {
          this.#fail(`${manifest.name}: npm install failed: ${(error as Error).message}`);
        }
      });
      return this.#failures.length === 0;
    } finally {
      if (process.env.CUDA_TS_KEEP_PACKAGING_DIR === undefined)
        rmSync(this.#workDir, { recursive: true, force: true });
      else console.log(`Kept ${this.#workDir}`);
    }
  }

  public report(): void {
    this.#failures.forEach((failure) => {
      console.error(`FAIL ${failure}`);
    });
  }

  #fail(message: string): void {
    this.#failures.push(message);
  }

  #publishedPackages(): readonly WorkspacePackage[] {
    const root = join(REPO_ROOT, 'packages');
    const packages = readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && existsSync(join(root, entry.name, 'package.json')))
      .map((entry) => {
        const dir = join(root, entry.name);
        return {
          dir,
          manifest: JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as Manifest,
        };
      })
      .filter((pkg) => pkg.manifest.private !== true);
    if (packages.length === 0) throw new Error('No published packages found under packages/.');
    return packages;
  }

  #pack(pkg: WorkspacePackage): PackedPackage {
    const destination = join(this.#workDir, 'tarballs');
    mkdirSync(destination, { recursive: true });
    const output = this.#runner.packageManager(
      'pnpm',
      ['pack', '--json', '--pack-destination', destination],
      pkg.dir,
    );
    const { filename } = JSON.parse(output) as { filename: string };
    console.log(`packed ${pkg.manifest.name}@${pkg.manifest.version}`);
    return {
      name: pkg.manifest.name,
      version: pkg.manifest.version,
      tarball: resolve(pkg.dir, filename),
    };
  }

  /** publint + arethetypeswrong on the tarball itself; returns the packed manifest. */
  async #lint(pkg: PackedPackage, versions: ReadonlyMap<string, string>): Promise<Manifest> {
    const bytes = readFileSync(pkg.tarball);
    const tarball = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    const { messages, pkg: manifest } = await publint({ pack: { tarball }, strict: true });
    const packed = manifest as Manifest;
    messages.forEach((message) => {
      this.#fail(
        `${pkg.name}: publint ${message.type}: ${formatMessage(message, manifest, { color: false }) ?? message.code}`,
      );
    });
    internalDependencyProblems(packed, versions).forEach((problem) => {
      this.#fail(`${pkg.name}: ${problem}`);
    });
    try {
      // Engines are node >=24 and the packages are ESM-only, so node10 and
      // CommonJS-from-node16 resolution are out of scope (attw "esm-only" profile).
      const output = this.#runner.packageManager(
        'pnpm',
        ['exec', 'attw', pkg.tarball, '--profile', 'esm-only', '--format', 'ascii'],
        REPO_ROOT,
      );
      // attw exits 0 for a package without any types; every package here must ship them.
      if (output.includes('does not contain types'))
        this.#fail(`${pkg.name}: arethetypeswrong: no types found`);
    } catch (error) {
      this.#fail(`${pkg.name}: arethetypeswrong: ${(error as Error).message}`);
    }
    return packed;
  }

  /**
   * Installs one package's tarball into a fresh project outside the repository,
   * so no workspace `node_modules` can satisfy an import. Each package gets its
   * own project, so an undeclared dependency can't be satisfied by a hoisted
   * sibling. `overrides` point internal dependencies at their tarballs (those
   * versions are not on the registry).
   *
   * Install scripts are skipped: a backend's native addon (Metal, WBS 4.x) must
   * never be needed just to import the package, and a GPU-less, compiler-less
   * machine is the worst case.
   */
  #install(manifest: Manifest, packed: readonly PackedPackage[]): string {
    const project = join(this.#workDir, 'consumers', manifest.name.replace('/', '__'));
    mkdirSync(project, { recursive: true });
    const overrides = Object.fromEntries(
      packed.map((pkg) => [pkg.name, `file:${pkg.tarball.replaceAll('\\', '/')}`]),
    );
    const consumer = {
      name: 'packaging-consumer',
      private: true,
      type: 'module',
      dependencies: { [manifest.name]: overrides[manifest.name] },
      overrides,
    };
    writeFileSync(join(project, 'package.json'), JSON.stringify(consumer, null, 2));
    writeFileSync(join(project, IMPORT_CHECK), IMPORT_CHECK_SOURCE);
    this.#runner.packageManager(
      'npm',
      ['install', '--no-audit', '--no-fund', '--ignore-scripts'],
      project,
    );
    const lock = JSON.parse(readFileSync(join(project, 'package-lock.json'), 'utf8')) as {
      packages: Record<string, { resolved?: string }>;
    };
    const internal = new Set(packed.map((pkg) => pkg.name));
    Object.entries(lock.packages)
      .filter(([path]) =>
        internal.has(path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length)),
      )
      .filter(([, entry]) => entry.resolved?.startsWith('file:') !== true)
      .forEach(([path, entry]) => {
        this.#fail(
          `${manifest.name}: ${path} came from ${entry.resolved ?? 'an unknown source'}, not a tarball`,
        );
      });
    console.log(`installed ${manifest.name} with npm`);
    return project;
  }

  #checkInstalled(project: string, manifest: Manifest): void {
    const installedDir = join(project, 'node_modules', ...manifest.name.split('/'));
    exportTargets(manifest.exports)
      .filter((target) => !existsSync(join(installedDir, target)))
      .forEach((target) => {
        this.#fail(
          `${manifest.name}: exports target ${target} is missing from the tarball (check "files")`,
        );
      });
    // A clean env: no inherited NODE_OPTIONS (for example --conditions) can change resolution.
    const env = { ...process.env, NODE_OPTIONS: '' };
    entrySpecifiers(manifest).forEach((specifier) => {
      try {
        this.#runner.node([IMPORT_CHECK, specifier], project, env);
        console.log(`imported ${specifier}`);
      } catch (error) {
        this.#fail(`import("${specifier}") failed: ${(error as Error).message}`);
      }
    });
  }
}

const suite = new PackagingSuite();
const passed = await suite.run();
suite.report();
console.log(passed ? 'Packaging tests passed.' : 'Packaging tests failed.');
process.exitCode = passed ? 0 : 1;
