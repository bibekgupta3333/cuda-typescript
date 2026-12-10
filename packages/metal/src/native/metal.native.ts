import { createRequire } from 'node:module';

import type { MetalNative } from './metal-native-api.js';

/**
 * Loads the Objective-C++ addon built by `pnpm build:native`.
 * Hardware adapter (WBS 10.15): no logic here, and covered only by `pnpm test:hw:metal`.
 * The addon is required lazily, so importing this package never loads native code.
 *
 * @throws Error if the addon isn't built or can't load on this host.
 */
export const loadMetalNative = (): MetalNative =>
  createRequire(import.meta.url)('../../native/build/Release/metal_addon.node') as MetalNative;
