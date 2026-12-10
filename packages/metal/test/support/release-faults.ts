import type { MetalNative } from '../../src/index.js';
import { NATIVE_ERROR_CODES } from '../../src/index.js';

/**
 * Wraps the real addon so the next `release` can be made to fail, for the shared
 * suite's failed-release cases on real hardware. Everything else goes to the addon
 * unchanged. The failed release leaks its handle, as a real failure would.
 *
 * Wrap the addon once per process: `MetalBackend` keys its runtime by the native
 * module, and the addon accepts one `init` per environment.
 */
export class ReleaseFaults {
  /** The code of the injected failure: what the addon throws for an unknown handle. */
  public static readonly CODE = NATIVE_ERROR_CODES.invalidHandle;
  #armed = false;

  /** Makes the next `release` through {@link ReleaseFaults.wrap} throw. */
  public failNextRelease(): string {
    this.#armed = true;
    return ReleaseFaults.CODE;
  }

  /** `native`, with `release` failing once after {@link ReleaseFaults.failNextRelease}. */
  public wrap(native: MetalNative): MetalNative {
    const release = (handle: number): void => {
      if (this.#armed) {
        this.#armed = false;
        throw Object.assign(new Error(`Injected release failure of handle ${String(handle)}`), {
          code: ReleaseFaults.CODE,
          api: 'release',
        });
      }
      native.release(handle);
    };
    // A plain object, not a Proxy: the addon's exports are non-configurable, read-only
    // properties, and a Proxy `get` trap may not return a different value for them.
    // They are also non-enumerable, hence getOwnPropertyNames.
    const methods = Object.getOwnPropertyNames(native).map((key) => {
      const value: unknown = Reflect.get(native, key);
      return [key, typeof value === 'function' ? value.bind(native) : value] as const;
    });
    return { ...Object.fromEntries(methods), release } as MetalNative;
  }
}
