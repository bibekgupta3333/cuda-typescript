import { createRequire } from 'node:module';
import { setTimeout as sleep } from 'node:timers/promises';
import { Worker } from 'node:worker_threads';

import { describe, expect, it } from 'vitest';

import { CompileError, Program } from '@cuda-typescript/core';

import { MetalBackend } from '../src/index.js';
import { loadMetalNative } from '../src/native/metal.native.js';
import { MAX_COMMAND_BUFFERS_IN_FLIGHT } from '../src/runtime/metal-runtime.js';
import { VECTOR_ADD } from './support/setup.js';

// Hardware tests: they run against the real addon and GPU, and skip with the reason
// when Metal is unavailable. Under `pnpm test:hw:metal` (Vitest mode `hw-metal`) an
// unavailable backend fails instead, because a skipped hardware run is not a pass.
const backend = new MetalBackend();
const availability = await backend.isAvailable();
// Vitest exposes its `--mode` as `import.meta.env.MODE`.
const { env } = import.meta as ImportMeta & { readonly env: { readonly MODE: string } };
const hardwareRun = env.MODE === 'hw-metal';
const skipReason = availability.available ? '' : ` (skipped: ${availability.reason})`;

// The paravirtual GPU of GitHub's macOS runners compiles and dispatches far slower
// than Apple Silicon (WBS 10.16), so the timeouts are generous.
const TIMEOUT_MS = 60_000;

describe.runIf(hardwareRun)('Metal hardware run', () => {
  it('has a Metal backend available', () => {
    expect(availability).toEqual({ available: true });
  });
});

describe.runIf(availability.available)(`Metal on real hardware${skipReason}`, () => {
  const device = availability.available ? backend.device(0) : undefined;
  const requireDevice = () => {
    if (device === undefined) throw new Error('unreachable: gated on availability');
    return device;
  };

  it(
    'allocates, writes, reads back and frees a buffer',
    async () => {
      const native = loadMetalNative();
      const before = native.liveHandleCount();
      const buffer = requireDevice().allocate(4096);
      expect(native.liveHandleCount()).toBe(before + 1);
      const src = new Uint32Array(1024).map((_, i) => i * 7 + 1);
      await buffer.write(src);
      const dst = await buffer.read(new Uint32Array(1024));
      expect(dst).toEqual(src);
      buffer.dispose();
      expect(native.liveHandleCount()).toBe(before);
    },
    TIMEOUT_MS,
  );

  it(
    'runs vectorAdd on 1M elements and matches the CPU result exactly',
    async () => {
      const n = 1 << 20;
      const blockSize = 256;
      const dev = requireDevice();
      const kernel = await dev.compile(VECTOR_ADD);
      const stream = dev.createStream();
      const a = new Float32Array(n).map(() => Math.random() * 1000 - 500);
      const b = new Float32Array(n).map(() => Math.random() * 1000 - 500);
      using bufA = dev.allocate(a.byteLength);
      using bufB = dev.allocate(b.byteLength);
      using bufC = dev.allocate(a.byteLength);
      await Promise.all([bufA.write(a), bufB.write(b)]);
      stream.launch(
        kernel,
        { grid: Math.ceil(n / blockSize), block: blockSize },
        bufA,
        bufB,
        bufC,
        { type: 'u32', value: n },
      );
      await stream.synchronize();
      const c = await bufC.read(new Float32Array(n));
      // IEEE single-precision addition is correctly rounded on the GPU as on the CPU.
      const mismatches = c.filter((value, i) => value !== Math.fround((a[i] ?? 0) + (b[i] ?? 0)));
      expect(mismatches.length).toBe(0);
      kernel.dispose();
      stream.dispose();
    },
    TIMEOUT_MS,
  );

  it(
    'queues launches beyond the command-queue size without blocking, in order',
    async () => {
      const dev = requireDevice();
      const increment = new Program(
        {
          metal: `kernel void increment(device uint* x [[buffer(0)]], uint i [[thread_position_in_grid]]) {
  if (i == 0) x[0] += 1;
}`,
        },
        { entryPoint: 'increment' },
      );
      const kernel = await dev.compile(increment);
      const stream = dev.createStream();
      using counter = dev.allocate(4);
      await counter.write(new Uint32Array([0]));
      const launches = MAX_COMMAND_BUFFERS_IN_FLIGHT * 3;
      for (let i = 0; i < launches; i += 1) stream.launch(kernel, { grid: 1, block: 1 }, counter);
      await stream.synchronize();
      expect(await counter.read(new Uint32Array(1))).toEqual(new Uint32Array([launches]));
      kernel.dispose();
      stream.dispose();
    },
    TIMEOUT_MS,
  );

  it(
    'rejects invalid MSL with CompileError carrying the compiler log',
    async () => {
      const broken = new Program({ metal: 'kernel void broken( {' }, { entryPoint: 'broken' });
      const error: unknown = await requireDevice()
        .compile(broken)
        .catch((thrown: unknown) => thrown);
      expect(error).toBeInstanceOf(CompileError);
      // MTLLibraryErrorCompileFailure (3); the NSError domain stays on the native cause.
      expect(error).toMatchObject({
        code: 3,
        api: 'newLibraryWithSource:options:error:',
        log: expect.stringContaining('error') as string,
        cause: expect.objectContaining({ domain: 'MTLLibraryErrorDomain' }) as unknown,
      });
    },
    TIMEOUT_MS,
  );

  it(
    'survives a worker terminated with command buffers in flight (S2 Q8 regression)',
    async () => {
      // Without RTLD_NODELETE pinning and the guarded completion post, Metal runs our
      // completed handlers after Node tore the worker down: SIGSEGV or SIGABRT (spike S2).
      const addonPath = createRequire(import.meta.url).resolve(
        '../native/build/Release/metal_addon.node',
      );
      const worker = new Worker(WORKER_SOURCE, { eval: true, workerData: { addonPath } });
      const committed = await new Promise<unknown>((resolve, reject) => {
        worker.once('message', resolve);
        worker.once('error', reject);
      });
      expect(committed).toBe('committed');
      await worker.terminate();
      // Let the in-flight command buffers complete into the torn-down environment.
      await sleep(1000);
      using buffer = requireDevice().allocate(4);
      await buffer.write(new Uint32Array([42]));
      expect(await buffer.read(new Uint32Array(1))).toEqual(new Uint32Array([42]));
    },
    TIMEOUT_MS,
  );
});

/** Worker body (CommonJS, `eval`): commits 16 slow command buffers, then reports. */
const WORKER_SOURCE = `
const { parentPort, workerData } = require('node:worker_threads');
const addon = require(workerData.addonPath);
addon.init(() => {});
const device = addon.openDevice(0);
const queue = addon.newCommandQueue(device, 64);
const buffer = addon.newBuffer(device, 4);
const source = \`kernel void spin(device float* x [[buffer(0)]], constant uint& n [[buffer(1)]]) {
  float v = x[0];
  for (uint k = 0; k < n; k++) v = metal::fma(v, 1.0001f, 0.5f);
  x[0] = v;
}\`;
addon.compilePipeline(device, source, 'spin').then((pipeline) => {
  const iterations = new Uint8Array(new Uint32Array([2000000]).buffer);
  for (let id = 1; id <= 16; id++) {
    addon.dispatch(queue, pipeline.handle, [buffer, iterations], [1, 1, 1], [1, 1, 1], 0, id);
  }
  parentPort.postMessage('committed');
});
`;
