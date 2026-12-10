import { BackendUnavailableError } from '@cuda-typescript/core';

import { symbolOf } from '../driver/driver-declarations.js';
import type { KoffiLibrary, KoffiTypeRegistry } from '../driver/koffi-driver-binding.js';
import type { NvrtcApi } from './nvrtc-api.js';
import { NVRTC_DECLARATIONS, NVRTC_TYPES, type NvrtcDeclaration } from './nvrtc-declarations.js';

/** A function bound by koffi: callable directly, or through `async(...args, callback)`. */
export interface KoffiFunction {
  (...args: unknown[]): unknown;
  /** Runs the call on a libuv worker thread and calls `callback` on the JS thread. */
  async(...args: unknown[]): void;
}

/** koffi keeps one global type namespace per module instance; declare into each once. */
const declared = new WeakSet<KoffiTypeRegistry>();

/** Declares the NVRTC types ({@link NVRTC_TYPES}) in a koffi instance. Idempotent. */
export const declareNvrtcTypes = (koffi: KoffiTypeRegistry): void => {
  if (declared.has(koffi)) return;
  for (const [name, type] of Object.entries(NVRTC_TYPES.aliases)) koffi.alias(name, type);
  for (const [name, struct] of Object.entries(NVRTC_TYPES.handles)) {
    koffi.pointer(name, koffi.opaque(struct));
  }
  declared.add(koffi);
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

const bindOne = (library: KoffiLibrary, declaration: NvrtcDeclaration): unknown => {
  try {
    const fn = library.func(declaration.signature) as KoffiFunction;
    return declaration.async ? promisify(fn) : fn;
  } catch (cause) {
    throw new BackendUnavailableError(
      `NVRTC has no usable ${symbolOf(declaration)}; NVRTC from CUDA 12 or newer is required.`,
      { api: symbolOf(declaration), cause },
    );
  }
};

/**
 * Binds every {@link NVRTC_DECLARATIONS} entry in a loaded `libnvrtc`. Entries marked
 * `async` (only `nvrtcCompileProgram`) return a `Promise` and run on a libuv worker
 * thread. Call {@link declareNvrtcTypes} first.
 *
 * @throws {BackendUnavailableError} if the library lacks a symbol (an NVRTC older than
 *   CUDA 12); `cause` is koffi's error.
 */
export const bindNvrtc = (library: KoffiLibrary): NvrtcApi => {
  const bound = Object.entries(NVRTC_DECLARATIONS).map(
    ([method, declaration]) => [method, bindOne(library, declaration)] as const,
  );
  // koffi builds each function from its signature, so the shapes match NvrtcApi by
  // construction; the declaration table test checks names and arities.
  return Object.freeze(Object.fromEntries(bound)) as unknown as NvrtcApi;
};
