// A device-less fake backend with a scripted `isAvailable()`, for registry tests.
import { type Availability, Backend, type Device } from '@cuda-typescript/core';

/** What the fake's `isAvailable()` does: resolve, reject, or throw synchronously. */
export type ProbeScript = Availability | { readonly rejects: Error } | { readonly throws: unknown };

export class ProbeBackend extends Backend {
  public readonly name: string;
  public readonly kernelLanguage = 'msl';
  /** How many times `isAvailable()` was called. */
  public probes = 0;
  readonly #script: ProbeScript;

  constructor(name: string, script: ProbeScript = { available: true }) {
    super();
    this.name = name;
    this.#script = script;
  }

  public isAvailable(): Promise<Availability> {
    this.probes += 1;
    const script = this.#script;
    if ('throws' in script) throw script.throws;
    if ('rejects' in script) return Promise.reject(script.rejects);
    return Promise.resolve(script);
  }

  public devices(): readonly Device[] {
    return [];
  }
}

/** Shorthand for an unavailable fake. */
export const unavailable = (name: string, reason: string): ProbeBackend =>
  new ProbeBackend(name, { available: false, reason });
