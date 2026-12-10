import { createRequire } from 'node:module';

import { Pathfinder, type LoadedLibrary } from '../pathfinder/pathfinder.js';
import type { CudaDriverApi } from './cuda-driver-api.js';
import {
  bindDriver,
  declareDriverTypes,
  type KoffiLibrary,
  type KoffiTypeRegistry,
} from './koffi-driver-binding.js';

type KoffiModule = KoffiTypeRegistry & { load(path: string): KoffiLibrary };

/**
 * Loads `libcuda` / `nvcuda.dll` with koffi and binds the Driver API subset.
 * Hardware adapter (WBS 10.15): no logic here, and covered only by `pnpm test:hw:cuda`.
 * koffi is required lazily so importing this package never loads native code.
 *
 * @throws {LibraryNotFoundError} if the driver library isn't found
 * @throws {BackendUnavailableError} if the driver is too old to bind
 */
export const loadCudaDriver = (
  pathfinder: Pathfinder = new Pathfinder(),
): LoadedLibrary<CudaDriverApi> => {
  const koffi = createRequire(import.meta.url)('koffi') as KoffiModule;
  declareDriverTypes(koffi);
  const loaded = pathfinder.load('cuda', (path) => koffi.load(path));
  return { ...loaded, handle: bindDriver(loaded.handle) };
};
