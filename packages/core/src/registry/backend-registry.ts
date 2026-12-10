import type { Availability, Backend } from '../contracts/backend.js';
import { BackendUnavailableError } from '../errors/backend-unavailable-error.js';
import { messageOf } from '../internal/message-of.js';
import { BACKEND_ENV_VAR, type EnvironmentSource, backendOverride } from './environment.js';

/** Options for {@link BackendRegistry}. */
export interface BackendRegistryOptions {
  /**
   * Where {@link BACKEND_ENV_VAR} is read from, on every `select()`. Defaults to
   * `process.env`.
   */
  readonly env?: EnvironmentSource;
}

/** Options for {@link BackendRegistry.register}. */
export interface BackendRegistration {
  /** A finite number; higher is tried first. Equal priorities keep registration order. */
  readonly priority: number;
}

/** Options for {@link BackendRegistry.select}. */
export interface BackendSelectOptions {
  /** Select this backend only, with no fallback. `CUDA_TS_BACKEND` takes precedence. */
  readonly name?: string;
}

interface Entry {
  readonly backend: Backend;
  readonly priority: number;
}

/** A settled probe: the availability plus the error `isAvailable()` threw, if it did. */
interface Probe {
  readonly availability: Availability;
  readonly thrown?: { readonly error: unknown };
}

/**
 * Knows the registered backends and picks the one to use.
 *
 * Selection order: the `CUDA_TS_BACKEND` environment override, then an explicit
 * name, then the highest priority backend whose `isAvailable()` resolves
 * `{ available: true }`. A forced or named backend never falls back to another.
 *
 * Probes are lazy and cached: `isAvailable()` runs the first time a backend is
 * considered, at most once per backend, and lower-priority backends are not probed
 * once one is available. A probe that throws or rejects counts as unavailable, with
 * the error recorded as the reason.
 */
export class BackendRegistry {
  readonly #env: EnvironmentSource;
  readonly #entries = new Map<string, Entry>();
  readonly #probes = new Map<string, Promise<Probe>>();

  constructor(options: BackendRegistryOptions = {}) {
    this.#env = options.env ?? process.env;
  }

  /**
   * Adds a backend under its {@link Backend.name}. Does not probe it.
   *
   * @throws RangeError if the name is empty or has whitespace, is already registered,
   *   or `priority` is not a finite number.
   */
  public register(backend: Backend, options: BackendRegistration): void {
    const { name } = backend;
    if (!/^\S+$/u.test(name)) {
      throw new RangeError(`Backend name must be non-empty without whitespace: "${name}"`);
    }
    if (this.#entries.has(name)) {
      throw new RangeError(`Backend "${name}" is already registered`);
    }
    if (!Number.isFinite(options.priority)) {
      throw new RangeError(
        `Backend "${name}" priority must be a finite number: ${String(options.priority)}`,
      );
    }
    this.#entries.set(name, { backend, priority: options.priority });
  }

  /** The registered backend names, in the order `select()` tries them. */
  public names(): readonly string[] {
    return this.#ordered().map(({ backend }) => backend.name);
  }

  /** The backend registered under `name`, or `undefined`. Does not probe it. */
  public get(name: string): Backend | undefined {
    return this.#entries.get(name)?.backend;
  }

  /**
   * Whether the named backend can run on this host, probing it on first use. Never
   * rejects for a registered backend: a probe that throws resolves `{ available: false }`
   * with the error as the reason.
   *
   * @throws RangeError (as a rejection) if `name` is not registered.
   */
  public async availability(name: string): Promise<Availability> {
    const entry = this.#entries.get(name);
    if (entry === undefined) throw this.#unknownName(name);
    return (await this.#probe(entry.backend)).availability;
  }

  /**
   * Picks the backend to use (see the class description for the order).
   *
   * @throws {@link BackendUnavailableError} (as a rejection) with a reason per
   *   backend if no backend is usable, if `CUDA_TS_BACKEND` names an unregistered
   *   backend, or if the forced or named backend is unavailable.
   * @throws RangeError (as a rejection) if `options.name` is not registered.
   */
  public async select(options: BackendSelectOptions = {}): Promise<Backend> {
    const forced = backendOverride(this.#env);
    if (forced !== undefined) {
      // Say so when the override silently replaced an explicit request.
      const ignored =
        options.name === undefined || options.name === forced
          ? ''
          : ` (the explicit name "${options.name}" was ignored)`;
      const entry = this.#entries.get(forced);
      if (entry === undefined) {
        const reason = `not registered (registered: ${this.#namesText()})`;
        throw new BackendUnavailableError(
          `${BACKEND_ENV_VAR}=${forced} names an unknown backend: ${reason}${ignored}`,
          { reasons: { [forced]: reason } },
        );
      }
      return this.#selectOnly(entry.backend, `${BACKEND_ENV_VAR}=${forced}`, ignored);
    }
    if (options.name !== undefined) {
      const entry = this.#entries.get(options.name);
      if (entry === undefined) throw this.#unknownName(options.name);
      return this.#selectOnly(entry.backend, `Backend "${options.name}"`);
    }
    return this.#selectByPriority();
  }

  async #selectOnly(backend: Backend, requested: string, note = ''): Promise<Backend> {
    const { availability, thrown } = await this.#probe(backend);
    if (availability.available) return backend;
    throw new BackendUnavailableError(
      `${requested} is unavailable: ${availability.reason}${note}`,
      {
        reasons: { [backend.name]: availability.reason },
        ...(thrown === undefined ? {} : { cause: thrown.error }),
      },
    );
  }

  async #selectByPriority(): Promise<Backend> {
    // Pairs, not a mutated record: a backend may be named `__proto__`.
    const failures: (readonly [name: string, reason: string])[] = [];
    const errors: unknown[] = [];
    for (const { backend } of this.#ordered()) {
      // Sequential on purpose: lower-priority backends are only probed when needed.
      const { availability, thrown } = await this.#probe(backend);
      if (availability.available) return backend;
      failures.push([backend.name, availability.reason]);
      if (thrown !== undefined) errors.push(thrown.error);
    }
    const summary = failures.map(([name, reason]) => `${name}: ${reason}`).join('; ');
    throw new BackendUnavailableError(
      summary === '' ? 'No backend is registered' : `No usable backend (${summary})`,
      {
        reasons: Object.fromEntries(failures),
        ...(errors.length === 0
          ? {}
          : { cause: new AggregateError(errors, 'isAvailable() threw') }),
      },
    );
  }

  #probe(backend: Backend): Promise<Probe> {
    let probe = this.#probes.get(backend.name);
    if (probe === undefined) {
      probe = runProbe(backend);
      this.#probes.set(backend.name, probe);
    }
    return probe;
  }

  #ordered(): readonly Entry[] {
    // Map keeps registration order and toSorted is stable, so ties keep that order.
    return [...this.#entries.values()].toSorted((a, b) => b.priority - a.priority);
  }

  #namesText(): string {
    const names = this.names();
    return names.length === 0 ? 'none' : names.join(', ');
  }

  #unknownName(name: string): RangeError {
    return new RangeError(`Unknown backend "${name}" (registered: ${this.#namesText()})`);
  }
}

const runProbe = async (backend: Backend): Promise<Probe> => {
  try {
    return { availability: checkAvailability(await backend.isAvailable()) };
  } catch (error) {
    return {
      availability: { available: false, reason: `isAvailable() threw: ${messageOf(error)}` },
      thrown: { error },
    };
  }
};

/**
 * Accepts only a well-formed {@link Availability}; anything else (a buggy backend)
 * becomes unavailable with a reason that says what was wrong. Returns a fresh object.
 */
const checkAvailability = (value: unknown): Availability => {
  if (typeof value !== 'object' || value === null) {
    return invalid(`expected an object, got ${value === null ? 'null' : typeof value}`);
  }
  const { available, reason } = value as {
    readonly available?: unknown;
    readonly reason?: unknown;
  };
  if (available === true) return { available: true };
  if (available !== false) return invalid('`available` is not a boolean');
  if (typeof reason !== 'string') return invalid('`available` is false without a string `reason`');
  return { available: false, reason };
};

const invalid = (problem: string): Availability => ({
  available: false,
  reason: `isAvailable() returned an invalid result: ${problem}`,
});
