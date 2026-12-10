import {
  bindTable,
  declareTypes,
  type KoffiLibrary,
  type KoffiTypeRegistry,
} from '../koffi/koffi-binding.js';
import type { CudaDriverApi } from './cuda-driver-api.js';
import { DRIVER_DECLARATIONS, DRIVER_TYPES } from './driver-declarations.js';

export type { KoffiLibrary, KoffiTypeRegistry } from '../koffi/koffi-binding.js';

/** Declares the Driver API types ({@link DRIVER_TYPES}) in a koffi instance. Idempotent. */
export const declareDriverTypes = (koffi: KoffiTypeRegistry): void => {
  declareTypes(koffi, DRIVER_TYPES);
};

/**
 * Binds every {@link DRIVER_DECLARATIONS} entry in a loaded `libcuda`. Call
 * {@link declareDriverTypes} first.
 *
 * @throws {BackendUnavailableError} if the driver lacks a symbol (a driver older than
 *   CUDA 12); `cause` is koffi's error, unchanged.
 */
export const bindDriver = (library: KoffiLibrary): CudaDriverApi =>
  // koffi builds each function from its signature, so the shapes match CudaDriverApi by
  // construction; the declaration table test checks names and arities.
  bindTable(library, DRIVER_DECLARATIONS, {
    missingSymbol: (symbol) =>
      `The CUDA driver has no usable ${symbol}; a driver for CUDA 12 or newer is required.`,
  }) as unknown as CudaDriverApi;
