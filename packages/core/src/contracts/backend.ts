import type { Device } from './device.js';
import type { KernelLanguage } from './program.js';

/**
 * Names of the backends this library ships. {@link Backend.name} is a `string`, so
 * other backends (test fakes, third-party backends) can register their own names;
 * the shipped backends use these values.
 *
 * @experimental Draft contract (WBS W1).
 */
export type BackendName = 'cuda' | 'metal';

/**
 * Result of {@link Backend.isAvailable}: available, or why not.
 *
 * @experimental Draft contract (WBS W1).
 */
export type Availability =
  { readonly available: true } | { readonly available: false; readonly reason: string };

/**
 * A GPU platform (CUDA or Metal) and its devices. Strategy: code depends on this
 * contract, never on a specific backend.
 *
 * @experimental Draft contract (WBS W1); finalized in WBS 2.1.
 */
export abstract class Backend {
  /**
   * The backend's unique name: its key in the `BackendRegistry` and the value
   * `CUDA_TS_BACKEND` selects. Shipped backends use a {@link BackendName}.
   */
  public abstract readonly name: string;
  /** The kernel language this backend compiles; picks the source from a `Program`. */
  public abstract readonly kernelLanguage: KernelLanguage;

  /**
   * The device with the given ordinal.
   *
   * @throws RangeError if `ordinal` is not an integer in `[0, devices().length)`.
   * @throws {@link BackendUnavailableError} if the backend can't run on this host.
   */
  public device(ordinal: number): Device {
    const devices = this.devices();
    const device = Number.isInteger(ordinal) ? devices[ordinal] : undefined;
    if (device === undefined) {
      throw new RangeError(
        `Device ordinal ${String(ordinal)} is out of range: ${this.name} has ${String(devices.length)} device(s)`,
      );
    }
    return device;
  }

  /**
   * Probes whether the backend can run on this host. Never throws: a failed probe
   * resolves `{ available: false, reason }`.
   */
  public abstract isAvailable(): Promise<Availability>;

  /**
   * The devices of this backend, ordered by ordinal.
   *
   * @throws {@link BackendUnavailableError} if the backend can't run on this host.
   */
  public abstract devices(): readonly Device[];
}
