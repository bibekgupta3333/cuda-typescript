// The shared backend suite (WBS 2.6) against MetalBackend on the real addon and GPU.
// It skips with the reason where Metal is unavailable (Linux, Windows, no addon build).
import { describeBackendSuite } from '@cuda-typescript/test-kit';
import { describe, expect, it } from 'vitest';

import { type MetalNative, MetalBackend } from '../src/index.js';
import { loadMetalNative } from '../src/native/metal.native.js';
import { ReleaseFaults } from './support/release-faults.js';

const faults = new ReleaseFaults();
let native: MetalNative | undefined;

/** The real addon, wrapped once so every backend in this file shares one runtime. */
const loadNative = (): MetalNative => {
  native ??= faults.wrap(loadMetalNative());
  return native;
};

const createBackend = (): MetalBackend => new MetalBackend({ loadNative });

// Under `pnpm test:hw:metal` a skipped suite is a failure, not a pass.
const { env } = import.meta as ImportMeta & { readonly env: { readonly MODE: string } };
describe.runIf(env.MODE === 'hw-metal')('Metal hardware run of the shared suite', () => {
  it('has the backend under the suite available', async () => {
    await expect(createBackend().isAvailable()).resolves.toEqual({ available: true });
  });
});

await describeBackendSuite({
  label: 'metal',
  createBackend,
  faults: { failNextRelease: () => faults.failNextRelease() },
  gaps: {
    // MetalStream, MetalBuffer and MetalDevice accept WaitOptions but ignore them.
    waitOptions: 'WBS 2.9',
  },
  // The paravirtual GPU of GitHub's macOS runners is far slower than Apple Silicon.
  testTimeoutMs: 60_000,
});
