import {
  type Availability,
  Backend,
  BackendUnavailableError,
  type Device,
} from '@cuda-typescript/core';

import { toMetalError } from './errors/native-errors.js';
import type { MetalNative } from './native/metal-native-api.js';
import { loadMetalNative } from './native/metal.native.js';
import { MetalDevice } from './resources/metal-device.js';
import { MetalRuntime } from './runtime/metal-runtime.js';
import type { RetainedHandle } from './runtime/retained-handle.js';

/**
 * Options for {@link MetalBackend}. Tests inject a fake native module here.
 *
 * @experimental Walking skeleton (WBS W2).
 */
export interface MetalBackendOptions {
  /** Loads the native addon. Defaults to the real loader; called at most once. */
  readonly loadNative?: () => MetalNative;
  /** The host platform. Defaults to `process.platform`. */
  readonly platform?: NodeJS.Platform;
}

/**
 * One runtime per loaded addon: the addon accepts a single `init` per environment,
 * and every backend instance in that environment shares its devices' completion channel.
 */
const RUNTIMES = new WeakMap<MetalNative, MetalRuntime>();

/** What probing the host found: a runtime, or why there is none. */
type Probe =
  | { readonly runtime: MetalRuntime; readonly deviceCount: number }
  | { readonly reason: string; readonly cause?: unknown };

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/**
 * The Metal backend (Apple Silicon): devices, buffers, MSL kernels and streams
 * through the Objective-C++ addon in `native/`.
 *
 * Importing this package never loads native code. {@link MetalBackend.isAvailable}
 * reports why the backend can't run: not macOS, the addon isn't built, or no device.
 *
 * @experimental Walking skeleton (WBS W2); finalized in WBS 4.6.
 */
export class MetalBackend extends Backend {
  public readonly name = 'metal' as const;
  public readonly kernelLanguage = 'msl' as const;
  readonly #loadNative: () => MetalNative;
  readonly #platform: NodeJS.Platform;
  #probe: Probe | undefined;
  #devices: readonly Device[] | undefined;

  constructor(options: MetalBackendOptions = {}) {
    super();
    this.#loadNative = options.loadNative ?? loadMetalNative;
    this.#platform = options.platform ?? process.platform;
  }

  public isAvailable(): Promise<Availability> {
    // Probing is synchronous and never throws; run it in a microtask anyway, so this
    // method can never throw synchronously.
    return Promise.resolve().then((): Availability => {
      const probe = this.#probeOnce();
      return 'reason' in probe ? { available: false, reason: probe.reason } : { available: true };
    });
  }

  public devices(): readonly Device[] {
    if (this.#devices !== undefined) return this.#devices;
    const probe = this.#probeOnce();
    if ('reason' in probe) {
      throw new BackendUnavailableError(`Metal backend unavailable: ${probe.reason}`, {
        reasons: { metal: probe.reason },
        ...('cause' in probe ? { cause: probe.cause } : {}),
      });
    }
    const { runtime, deviceCount } = probe;
    const devices: MetalDevice[] = [];
    try {
      for (let ordinal = 0; ordinal < deviceCount; ordinal += 1) {
        const handle = runtime.retain(runtime.native.openDevice(ordinal), 'Device');
        devices.push(new MetalDevice(runtime, handle, this.#deviceName(runtime, handle)));
      }
    } catch (error) {
      // Roll back: no device list is half-created.
      for (const device of devices) device.dispose();
      throw toMetalError(error, 'MTLCopyAllDevices');
    }
    this.#devices = Object.freeze(devices);
    return this.#devices;
  }

  /**
   * The device's name. On failure, releases the handle (nothing owns it yet) and throws
   * the native error; a failed release then is only a warning, so it can't replace it.
   */
  #deviceName(runtime: MetalRuntime, handle: RetainedHandle): string {
    try {
      return runtime.native.deviceName(handle.value);
    } catch (error) {
      handle.releaseOrWarn();
      throw error;
    }
  }

  #probeOnce(): Probe {
    this.#probe ??= this.#runProbe();
    return this.#probe;
  }

  #runProbe(): Probe {
    if (this.#platform !== 'darwin') {
      return { reason: `Metal needs macOS; this host is ${this.#platform}` };
    }
    let native: MetalNative;
    try {
      native = this.#loadNative();
    } catch (error) {
      return {
        reason: `the Metal addon is not built or failed to load (${messageOf(error)}); run \`pnpm build:native\` on macOS`,
        cause: error,
      };
    }
    try {
      let runtime = RUNTIMES.get(native);
      if (runtime === undefined) {
        runtime = new MetalRuntime(native);
        RUNTIMES.set(native, runtime);
      }
      const deviceCount = native.deviceCount();
      if (deviceCount === 0) return { reason: 'no Metal device found' };
      return { runtime, deviceCount };
    } catch (error) {
      return { reason: `the Metal addon failed to start (${messageOf(error)})`, cause: error };
    }
  }
}
