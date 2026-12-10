import { createRequire } from 'node:module';
import { setTimeout as sleep } from 'node:timers/promises';
import { Worker } from 'node:worker_threads';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { CompileError, Program } from '@cuda-typescript/core';

import { type MetalNative, MetalBackend, NATIVE_ERROR_CODES } from '../src/index.js';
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

  afterAll(() => {
    device?.dispose();
  });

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

// WBS 10.5a follow-up: the addon's own error paths, on the real addon. Each call must
// throw an addon-shaped error (`api`, `code`), never crash, and create nothing.
describe.runIf(availability.available)(`Metal addon error paths${skipReason}`, () => {
  let native: MetalNative;
  let deviceHandle = 0;
  let queue = 0;
  let pipeline = 0;
  let buffer = 0;
  let liveBefore = 0;

  beforeAll(async () => {
    native = loadMetalNative();
    deviceHandle = native.openDevice(0);
    queue = native.newCommandQueue(deviceHandle, 4);
    buffer = native.newBuffer(deviceHandle, 16);
    ({ handle: pipeline } = await native.compilePipeline(
      deviceHandle,
      'kernel void noop(device uint* x [[buffer(0)]]) {}',
      'noop',
    ));
    liveBefore = native.liveHandleCount();
  }, TIMEOUT_MS);

  afterAll(() => {
    for (const handle of [pipeline, buffer, queue, deviceHandle]) native.release(handle);
  });

  /** Runs `call`, expects an addon error with `fields`, and no handle created or lost. */
  const expectNativeError = (call: () => unknown, fields: Record<string, unknown>): void => {
    let thrown: unknown;
    try {
      call();
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(Error);
    expect(thrown).toMatchObject(fields);
    expect(native.liveHandleCount()).toBe(liveBefore);
  };

  const dispatch = (
    args: readonly (number | Uint8Array)[],
    block: readonly [number, number, number] = [1, 1, 1],
  ) => {
    native.dispatch(queue, pipeline, args, [1, 1, 1], block, 0, 1);
  };

  it('rejects a handle of the wrong kind', () => {
    expectNativeError(() => native.deviceName(buffer), {
      api: 'MTLDevice.name',
      code: NATIVE_ERROR_CODES.invalidHandle,
    });
    expectNativeError(
      () => {
        native.bufferWrite(deviceHandle, 0, new Uint8Array(4));
      },
      {
        code: NATIVE_ERROR_CODES.invalidHandle,
      },
    );
    expectNativeError(() => native.newBuffer(queue, 4), {
      api: 'newBufferWithLength:options:',
      code: NATIVE_ERROR_CODES.invalidHandle,
    });
    expectNativeError(
      () => {
        dispatch([deviceHandle]);
      },
      {
        code: NATIVE_ERROR_CODES.invalidHandle,
      },
    );
  });

  it('rejects releasing an unknown handle, or a non-handle', () => {
    expectNativeError(
      () => {
        native.release(0x7fff_ffff);
      },
      {
        api: 'release',
        code: NATIVE_ERROR_CODES.invalidHandle,
      },
    );
    expectNativeError(
      () => {
        native.release(0);
      },
      {
        api: 'release',
        code: NATIVE_ERROR_CODES.invalidArgument,
      },
    );
  });

  it('rejects a copy outside the buffer', () => {
    expectNativeError(
      () => {
        native.bufferWrite(buffer, 8, new Uint8Array(16));
      },
      {
        api: 'MTLBuffer.contents (write)',
        code: NATIVE_ERROR_CODES.outOfRange,
      },
    );
    expectNativeError(
      () => {
        native.bufferRead(buffer, 17, new Uint8Array(0));
      },
      {
        api: 'MTLBuffer.contents (read)',
        code: NATIVE_ERROR_CODES.outOfRange,
      },
    );
  });

  it('rejects more than 31 kernel arguments', () => {
    const args = Array.from({ length: 32 }, () => new Uint8Array(4));
    expectNativeError(
      () => {
        dispatch(args);
      },
      {
        api: 'dispatchThreadgroups:threadsPerThreadgroup:',
        code: NATIVE_ERROR_CODES.outOfRange,
        message: expect.stringContaining('more than 31') as string,
      },
    );
  });

  it('rejects inline bytes over 4 KiB, or empty', () => {
    for (const length of [4097, 0]) {
      expectNativeError(
        () => {
          dispatch([new Uint8Array(length)]);
        },
        {
          code: NATIVE_ERROR_CODES.outOfRange,
          message: expect.stringContaining('1 to 4096 bytes') as string,
        },
      );
    }
  });

  it('rejects buffer-handle arguments that are not integer handles', () => {
    for (const handle of [buffer + 0.5, -1, 0, 2 ** 32, Number.NaN]) {
      expectNativeError(
        () => {
          dispatch([handle]);
        },
        {
          code: NATIVE_ERROR_CODES.invalidArgument,
          message: expect.stringContaining('must be a buffer handle') as string,
        },
      );
    }
  });

  it('checks each block dimension before multiplying them', () => {
    // 2^22 cubed is 2^66, which wraps a 64-bit product to 0 and passed the old check.
    expectNativeError(
      () => {
        dispatch([buffer], [2 ** 22, 2 ** 22, 2 ** 22]);
      },
      {
        code: NATIVE_ERROR_CODES.outOfRange,
        message: expect.stringContaining('block[0] exceeds') as string,
      },
    );
    expectNativeError(
      () => {
        dispatch([buffer], [1, 1, 2 ** 31]);
      },
      {
        code: NATIVE_ERROR_CODES.outOfRange,
        message: expect.stringContaining('block[2] exceeds') as string,
      },
    );
  });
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
