import { createRequire } from 'node:module';

import type { KoffiLibrary, KoffiTypeRegistry } from '../driver/koffi-driver-binding.js';
import { Pathfinder, type LoadedLibrary } from '../pathfinder/pathfinder.js';
import { bindNvrtc, declareNvrtcTypes } from './koffi-nvrtc-binding.js';
import type { NvrtcApi } from './nvrtc-api.js';

type KoffiModule = KoffiTypeRegistry & { load(path: string): KoffiLibrary };

/**
 * Loads `libnvrtc` / `nvrtc64_*.dll` with koffi and binds the NVRTC subset.
 * Hardware adapter (WBS 10.15): no logic here, and covered only by `pnpm test:hw:cuda`.
 * koffi is required lazily so importing this package never loads native code.
 *
 * @throws {LibraryNotFoundError} if NVRTC isn't found
 * @throws {BackendUnavailableError} if NVRTC is too old to bind
 */
export const loadNvrtc = (pathfinder: Pathfinder = new Pathfinder()): LoadedLibrary<NvrtcApi> => {
  const koffi = createRequire(import.meta.url)('koffi') as KoffiModule;
  declareNvrtcTypes(koffi);
  const loaded = pathfinder.load('nvrtc', (path) => koffi.load(path));
  return { ...loaded, handle: bindNvrtc(loaded.handle) };
};
