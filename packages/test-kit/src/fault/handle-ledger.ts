import { HandleLeakError } from './handle-leak-error.js';

/** A handle a fake handed out and that hasn't been fully released. */
export interface LiveHandle<Kind extends string> {
  readonly kind: Kind;
  readonly handle: bigint;
  /** Outstanding references: creates and retains minus releases. */
  readonly references: number;
}

/** A release of a handle that wasn't live: a double free or a use-after-free. */
export interface InvalidRelease<Kind extends string> {
  readonly kind: Kind;
  readonly handle: bigint;
}

/** Options for {@link HandleLedger}. */
export interface HandleLedgerOptions {
  /** The first address {@link HandleLedger.mint} hands out (non-zero). Default `0x7f00_0000_1000n`. */
  readonly firstHandle?: bigint;
  /** The distance between minted addresses (positive). Default `0x100n`. */
  readonly stride?: bigint;
}

const keyOf = (kind: string, handle: bigint): string => `${kind}:${handle.toString(16)}`;

/**
 * Tracks the native handles a fake hands out, so a fault-injection test can prove that
 * nothing leaked and nothing was released twice (WBS 10.5a, 10.5b). Handles are
 * `bigint` addresses, as koffi returns pointers, and are never zero (NULL). Reference
 * counts model retain/release pairs such as a CUDA primary context.
 */
export class HandleLedger<Kind extends string> {
  readonly #live = new Map<string, { kind: Kind; handle: bigint; references: number }>();
  readonly #invalidReleases: InvalidRelease<Kind>[] = [];
  readonly #stride: bigint;
  #next: bigint;

  /** @throws {RangeError} if `firstHandle` or `stride` isn't positive */
  constructor(options: HandleLedgerOptions = {}) {
    const first = options.firstHandle ?? 0x7f00_0000_1000n;
    const stride = options.stride ?? 0x100n;
    if (first <= 0n || stride <= 0n) {
      throw new RangeError('firstHandle and stride must be positive (0 is NULL)');
    }
    this.#next = first;
    this.#stride = stride;
  }

  /** Releases of handles that weren't live, in order. */
  public get invalidReleases(): readonly InvalidRelease<Kind>[] {
    return this.#invalidReleases;
  }

  /** Hands out a new unique handle of `kind` with one reference. */
  public mint(kind: Kind): bigint {
    const handle = this.#next;
    this.#next += this.#stride;
    this.retain(kind, handle);
    return handle;
  }

  /** Adds a reference to `handle`, making it live if it wasn't. */
  public retain(kind: Kind, handle: bigint): void {
    const entry = this.#live.get(keyOf(kind, handle));
    if (entry === undefined) this.#live.set(keyOf(kind, handle), { kind, handle, references: 1 });
    else entry.references += 1;
  }

  /**
   * Drops one reference. Returns `false`, and records an invalid release, if the handle
   * wasn't live.
   */
  public release(kind: Kind, handle: bigint): boolean {
    const key = keyOf(kind, handle);
    const entry = this.#live.get(key);
    if (entry === undefined) {
      this.#invalidReleases.push(Object.freeze({ kind, handle }));
      return false;
    }
    entry.references -= 1;
    if (entry.references === 0) this.#live.delete(key);
    return true;
  }

  /** Whether `handle` has at least one reference. */
  public isLive(kind: Kind, handle: bigint): boolean {
    return this.#live.has(keyOf(kind, handle));
  }

  /** The live handles, optionally of one kind, in creation order. */
  public live(kind?: Kind): readonly LiveHandle<Kind>[] {
    return [...this.#live.values()]
      .filter((entry) => kind === undefined || entry.kind === kind)
      .map((entry) => Object.freeze({ ...entry }));
  }

  /**
   * @throws {HandleLeakError} if any handle is still live or any release was invalid
   */
  public assertClean(): void {
    const live = this.live();
    if (live.length > 0 || this.#invalidReleases.length > 0) {
      throw new HandleLeakError(live, this.#invalidReleases);
    }
  }
}
