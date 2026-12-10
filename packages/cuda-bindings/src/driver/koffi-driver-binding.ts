import { BackendUnavailableError } from '@cuda-typescript/core';

import type { CudaDriverApi } from './cuda-driver-api.js';
import { DRIVER_DECLARATIONS, DRIVER_TYPES, symbolOf } from './driver-declarations.js';

/** The part of the koffi module that declares types. */
export interface KoffiTypeRegistry {
  alias(name: string, type: string): unknown;
  opaque(name: string): unknown;
  pointer(name: string, type: unknown): unknown;
  proto(definition: string): unknown;
}

/** A library loaded by `koffi.load`. */
export interface KoffiLibrary {
  func(signature: string): unknown;
}

/** koffi keeps one global type namespace per module instance; declare into each once. */
const declared = new WeakSet<KoffiTypeRegistry>();

/** Declares the Driver API types ({@link DRIVER_TYPES}) in a koffi instance. Idempotent. */
export const declareDriverTypes = (koffi: KoffiTypeRegistry): void => {
  if (declared.has(koffi)) return;
  for (const [name, type] of Object.entries(DRIVER_TYPES.aliases)) koffi.alias(name, type);
  for (const [name, struct] of Object.entries(DRIVER_TYPES.handles)) {
    koffi.pointer(name, koffi.opaque(struct));
  }
  for (const prototype of DRIVER_TYPES.prototypes) koffi.proto(prototype);
  declared.add(koffi);
};

/**
 * Binds every {@link DRIVER_DECLARATIONS} entry in a loaded `libcuda`. Call
 * {@link declareDriverTypes} first.
 *
 * @throws {BackendUnavailableError} if the driver lacks a symbol (a driver older than
 *   CUDA 12); `cause` is koffi's error.
 */
export const bindDriver = (library: KoffiLibrary): CudaDriverApi => {
  const bound = Object.entries(DRIVER_DECLARATIONS).map(([method, declaration]) => {
    try {
      return [method, library.func(declaration.signature)] as const;
    } catch (cause) {
      // `cause` is koffi's own error, unchanged.
      const symbol = symbolOf(declaration);
      throw new BackendUnavailableError(
        `The CUDA driver has no usable ${symbol}; a driver for CUDA 12 or newer is required.`,
        { api: symbol, cause },
      );
    }
  });
  // koffi builds each function from its signature, so the shapes match CudaDriverApi
  // by construction; the declaration table test checks names and arities.
  return Object.freeze(Object.fromEntries(bound)) as unknown as CudaDriverApi;
};
