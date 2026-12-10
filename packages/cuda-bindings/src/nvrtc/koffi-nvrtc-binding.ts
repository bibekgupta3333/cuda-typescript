import {
  bindTable,
  declareTypes,
  type KoffiLibrary,
  type KoffiTypeRegistry,
} from '../koffi/koffi-binding.js';
import type { NvrtcApi } from './nvrtc-api.js';
import { NVRTC_DECLARATIONS, NVRTC_TYPES, type NvrtcDeclaration } from './nvrtc-declarations.js';

/** A function bound by koffi: callable directly, or through `async(...args, callback)`. */
export interface KoffiFunction {
  (...args: unknown[]): unknown;
  /** Runs the call on a libuv worker thread and calls `callback` on the JS thread. */
  async(...args: unknown[]): void;
}

/** Declares the NVRTC types ({@link NVRTC_TYPES}) in a koffi instance. Idempotent. */
export const declareNvrtcTypes = (koffi: KoffiTypeRegistry): void => {
  declareTypes(koffi, NVRTC_TYPES);
};

/** Wraps koffi's callback-style async call in a `Promise` of the raw result. */
const promisify =
  (fn: KoffiFunction) =>
  (...args: unknown[]): Promise<unknown> =>
    new Promise((resolve, reject) => {
      fn.async(...args, (error: unknown, result: unknown) => {
        if (error === null || error === undefined) resolve(result);
        else
          reject(
            error instanceof Error ? error : new Error('koffi async call failed', { cause: error }),
          );
      });
    });

/**
 * Binds every {@link NVRTC_DECLARATIONS} entry in a loaded `libnvrtc`. Entries marked
 * `async` (only `nvrtcCompileProgram`) return a `Promise` and run on a libuv worker
 * thread. Call {@link declareNvrtcTypes} first.
 *
 * @throws {BackendUnavailableError} if the library lacks a symbol (an unsupported,
 *   too-old NVRTC); `cause` is koffi's error, unchanged.
 */
export const bindNvrtc = (library: KoffiLibrary): NvrtcApi =>
  // koffi builds each function from its signature, so the shapes match NvrtcApi by
  // construction; the declaration table test checks names and arities.
  bindTable<NvrtcDeclaration>(library, NVRTC_DECLARATIONS, {
    missingSymbol: (symbol) => `NVRTC has no usable ${symbol}; a supported NVRTC is required.`,
    wrap: (fn, declaration) => (declaration.async ? promisify(fn as KoffiFunction) : fn),
  }) as unknown as NvrtcApi;
