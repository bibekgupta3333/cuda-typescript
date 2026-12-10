import {
  expandSitePackages,
  libraryCandidates,
  sitePackagesSearches,
  type Environment,
  type LibraryCandidate,
  type SearchStep,
} from './candidates.js';
import type { FileSystemProbe } from './file-system-probe.js';
import { LibraryNotFoundError, type LibrarySearchAttempt } from './library-not-found-error.js';
import { NodeFileSystemProbe } from './node-file-system-probe.js';
import type { NvidiaLibrary } from './nvidia-libraries.js';

/** Options for {@link Pathfinder}. Every field defaults to the current process. */
export interface PathfinderOptions {
  /** File-system access. Default: `node:fs`. */
  readonly probe?: FileSystemProbe;
  /** Default: `process.platform`. */
  readonly platform?: NodeJS.Platform;
  /** Default: `process.arch`. */
  readonly arch?: string;
  /** Default: `process.env`. */
  readonly env?: Environment;
  /** Extra Python `site-packages` directories, searched before the detected ones. */
  readonly sitePackages?: readonly string[];
  /** A path (absolute) or file name (for the OS loader) per library, tried before any search. */
  readonly overrides?: Readonly<Partial<Record<NvidiaLibrary, string>>>;
}

/**
 * Opens a library by absolute path or bare file name and returns its handle
 * (for example `koffi.load`). Throws if the library can't be loaded.
 */
export type LibraryOpener<T> = (path: string) => T;

/** A loaded library: where it was found and the handle the opener returned. */
export interface LoadedLibrary<T> {
  readonly library: NvidiaLibrary;
  /** The absolute path, or the bare name the OS loader resolved. */
  readonly path: string;
  readonly via: SearchStep;
  readonly handle: T;
}

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/**
 * Finds and loads the NVIDIA libraries at run time (WBS 3.1), the equivalent of
 * cuda-python's `cuda.pathfinder.load_nvidia_dynamic_lib`. Candidate order is
 * documented on {@link libraryCandidates}.
 *
 * Handles returned by {@link Pathfinder.load} must never be unloaded: other code
 * may still call into the library (cuda-python issue #1011).
 */
export class Pathfinder {
  readonly #probe: FileSystemProbe;
  readonly #platform: NodeJS.Platform;
  readonly #arch: string;
  readonly #env: Environment;
  readonly #sitePackages: readonly string[];
  readonly #overrides: Readonly<Partial<Record<NvidiaLibrary, string>>>;

  constructor(options: PathfinderOptions = {}) {
    this.#probe = options.probe ?? new NodeFileSystemProbe();
    this.#platform = options.platform ?? process.platform;
    this.#arch = options.arch ?? process.arch;
    this.#env = options.env ?? process.env;
    this.#sitePackages = options.sitePackages ?? [];
    this.#overrides = options.overrides ?? {};
  }

  /** `platform/arch` this pathfinder searches for, for example `linux/x64`. */
  public get target(): string {
    return `${this.#platform}/${this.#arch}`;
  }

  /** Every place {@link Pathfinder.load} would try for `library`, in order. Lists directories but loads nothing. */
  public candidates(library: NvidiaLibrary): readonly LibraryCandidate[] {
    return libraryCandidates(library, {
      platform: this.#platform,
      arch: this.#arch,
      env: this.#env,
      sitePackagesDirs: this.#sitePackagesDirs(),
      override: this.#overrides[library],
    });
  }

  /**
   * Loads `library` from the first candidate that exists and opens. A candidate
   * that exists but fails to open is recorded and the search continues.
   *
   * @throws {LibraryNotFoundError} if no candidate loads. The message lists every
   *   candidate with its outcome; `cause` is an `AggregateError` of the opener's errors.
   */
  public load<T>(library: NvidiaLibrary, open: LibraryOpener<T>): LoadedLibrary<T> {
    const attempts: LibrarySearchAttempt[] = [];
    const failures: unknown[] = [];
    for (const candidate of this.candidates(library)) {
      if (candidate.kind === 'file' && !this.#probe.isFile(candidate.path)) {
        attempts.push({ candidate, outcome: 'not found' });
        continue;
      }
      try {
        const handle = open(candidate.path);
        return { library, path: candidate.path, via: candidate.via, handle };
      } catch (error) {
        failures.push(error);
        attempts.push({ candidate, outcome: `load failed: ${errorMessage(error)}` });
      }
    }
    throw new LibraryNotFoundError({
      library,
      target: this.target,
      attempts,
      ...(failures.length > 0
        ? { cause: new AggregateError(failures, `${library}: every load attempt failed`) }
        : {}),
    });
  }

  #sitePackagesDirs(): readonly string[] {
    const detected = sitePackagesSearches(this.#platform, this.#env).flatMap((search) =>
      expandSitePackages(
        search,
        this.#platform,
        search.kind === 'versioned' ? this.#probe.listDirectory(search.parent) : [],
      ),
    );
    return [...this.#sitePackages, ...detected];
  }
}
