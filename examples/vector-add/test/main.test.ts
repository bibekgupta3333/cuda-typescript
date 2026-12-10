import { describe, expect, it } from 'vitest';

import { BackendUnavailableError } from '@cuda-typescript/core';
import { MetalBackend } from '@cuda-typescript/metal';
import { assertClose, DEFAULT_TOLERANCES, vectorAdd } from '@cuda-typescript/test-kit';

import { main } from '../src/main.ts';

// Smoke test (WBS W3, 10.10): runs the example on the GPU and skips with the reason
// when Metal is unavailable. Under `pnpm test:hw:metal` (Vitest mode `hw-metal`) an
// unavailable backend fails instead, because a skipped hardware run is not a pass.
// WBS 2.8 replaces this inline gate with the test-kit helpers.
const availability = await new MetalBackend().isAvailable();
// Vitest exposes its `--mode` as `import.meta.env.MODE`.
const { env } = import.meta as ImportMeta & { readonly env: { readonly MODE: string } };
const hardwareRun = env.MODE === 'hw-metal';
const skipReason = availability.available ? '' : ` (skipped: ${availability.reason})`;

// The paravirtual GPU of GitHub's macOS runners is far slower than Apple Silicon (WBS 10.16).
const TIMEOUT_MS = 60_000;

describe.runIf(hardwareRun)('vector-add example, hardware run', () => {
  it('has a Metal backend available', () => {
    expect(availability).toEqual({ available: true });
  });
});

describe.runIf(availability.available)(`vector-add example on Metal${skipReason}`, () => {
  it(
    'adds 1M elements and matches the CPU reference',
    async () => {
      const result = await main();
      expect(result).toMatchObject({ backend: 'metal', elements: 1 << 20 });
      assertClose(result.c, vectorAdd(result.a, result.b), DEFAULT_TOLERANCES.vectorAdd.f32);
    },
    TIMEOUT_MS,
  );

  it(
    'handles a count that is not a multiple of the block size',
    async () => {
      // The last block runs past the end; the kernel's bound check must stop it.
      const result = await main({ elements: 1000, blockSize: 64 });
      assertClose(result.c, vectorAdd(result.a, result.b), DEFAULT_TOLERANCES.vectorAdd.f32);
    },
    TIMEOUT_MS,
  );

  it(
    'leaves the device of a backend passed in usable',
    async () => {
      const backend = new MetalBackend();
      await main({ backend, elements: 4096 });
      const device = backend.device(0);
      try {
        expect(device.disposed).toBe(false);
        // The buffer's scope closes before the device is disposed.
        using buffer = device.allocate(4);
        await buffer.write(new Uint32Array([7]));
        expect(await buffer.read(new Uint32Array(1))).toEqual(new Uint32Array([7]));
      } finally {
        device.dispose();
      }
    },
    TIMEOUT_MS,
  );

  it(
    'rejects a block size above the device limit with a RangeError',
    async () => {
      await expect(main({ elements: 4096, blockSize: 1 << 20 })).rejects.toThrow(RangeError);
    },
    TIMEOUT_MS,
  );
});

// These run on every host: they need no GPU.
describe('vector-add example without a GPU', () => {
  it('rejects with BackendUnavailableError and the reason when the backend is unavailable', async () => {
    const backend = new MetalBackend({ platform: 'linux' });
    await expect(main({ backend })).rejects.toThrow(BackendUnavailableError);
    await expect(main({ backend })).rejects.toThrow('Metal needs macOS; this host is linux');
  });

  it.each([0, -1, 1.5, 2 ** 32, Number.NaN])('rejects %s elements with a RangeError', async (n) => {
    await expect(main({ elements: n })).rejects.toThrow(RangeError);
  });

  it.each([0, -1, 1.5, Number.NaN])('rejects a block size of %s with a RangeError', async (n) => {
    await expect(main({ blockSize: n })).rejects.toThrow(/^blockSize must be an integer/);
    await expect(main({ blockSize: n })).rejects.toThrow(RangeError);
  });
});
