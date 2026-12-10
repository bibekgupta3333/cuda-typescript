import { describe, expect, it } from 'vitest';

import {
  Buffer,
  DeviceLostError,
  DisposedError,
  Kernel,
  LaunchError,
  type KernelArg,
} from '@cuda-typescript/core';

import { COMMAND_BUFFER_ERROR, COMMAND_BUFFER_STATUS, MetalError } from '../src/index.js';
import { MAX_COMMAND_BUFFERS_IN_FLIGHT } from '../src/runtime/metal-runtime.js';
import { nativeError } from './support/fake-metal-native.js';
import { fakeBackend, flush, VECTOR_ADD } from './support/setup.js';

const setup = async () => {
  const context = fakeBackend();
  const kernel = await context.device.compile(VECTOR_ADD);
  const stream = context.device.createStream();
  const a = context.device.allocate(16);
  const n: KernelArg = { type: 'u32', value: 4 };
  return { ...context, kernel, stream, a, n };
};

const lostRecord = {
  status: COMMAND_BUFFER_STATUS.error,
  errorCode: COMMAND_BUFFER_ERROR.pageFault,
  errorDomain: 'MTLCommandBufferErrorDomain',
  errorMessage: 'page fault',
};

describe('MetalStream.launch', () => {
  it('encodes one dispatch with buffer handles, packed scalars and the normalized config', async () => {
    const { native, kernel, stream, a, n } = await setup();
    stream.launch(kernel, { grid: 2, block: [2], sharedMemoryBytes: 32 }, a, n);
    expect(native.dispatches).toHaveLength(1);
    const [dispatch] = native.dispatches;
    expect(dispatch).toMatchObject({ grid: [2, 1, 1], block: [2, 1, 1], sharedMemoryBytes: 32 });
    expect(typeof dispatch?.args[0]).toBe('number');
    expect([...(dispatch?.args[1] as Uint8Array)]).toEqual([4, 0, 0, 0]);
  });

  it('validates its arguments before encoding anything', async () => {
    const { native, device, kernel, stream, a } = await setup();
    const foreignKernel = new (class extends Kernel {
      public readonly entryPoint = 'k';
      protected releaseNative(): void {
        // A test double owns no native handle.
      }
    })();
    const foreignBuffer = new (class extends Buffer {
      public readonly byteLength = 4;
      public write(): Promise<void> {
        return Promise.resolve();
      }
      public read<T extends ArrayBufferView>(dst: T): Promise<T> {
        return Promise.resolve(dst);
      }
      protected releaseNative(): void {
        // A test double owns no native handle.
      }
    })();
    expect(() => {
      stream.launch(foreignKernel, { grid: 1, block: 1 });
    }).toThrow(TypeError);
    expect(() => {
      stream.launch(kernel, { grid: 1, block: 1 }, foreignBuffer);
    }).toThrow(TypeError);
    expect(() => {
      stream.launch(kernel, { grid: 0, block: 1 });
    }).toThrow(RangeError);
    expect(() => {
      stream.launch(kernel, { grid: 1, block: [1024, 2] });
    }).toThrow(/above the limit of 1024 \(maxThreadsPerBlock\)/);
    expect(() => {
      stream.launch(kernel, { grid: 1, block: 1, sharedMemoryBytes: 32769 });
    }).toThrow(/maxSharedMemoryBytes/);
    expect(() => {
      stream.launch(kernel, { grid: 1, block: 1 }, { type: 'u32', value: -1 });
    }).toThrow(RangeError);
    expect(() => {
      stream.launch(kernel, { grid: 1, block: 1 }, { type: 'f64', value: 1 });
    }).toThrow(LaunchError);
    const disposed = device.allocate(4);
    disposed.dispose();
    expect(() => {
      stream.launch(kernel, { grid: 1, block: 1 }, a, disposed);
    }).toThrow(DisposedError);
    expect(native.dispatches).toHaveLength(0);
  });

  it('throws LaunchError synchronously when encoding fails, and frees the slot', async () => {
    const { native, kernel, stream, a } = await setup();
    const cause = nativeError({
      api: 'dispatchThreadgroups:threadsPerThreadgroup:',
      code: 'ERR_METAL_OUT_OF_RANGE',
      message: 'too much threadgroup memory',
    });
    native.failNext('dispatch', cause);
    let thrown: unknown;
    try {
      stream.launch(kernel, { grid: 1, block: 1 }, a);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(LaunchError);
    expect(thrown).toMatchObject({ code: 'ERR_METAL_OUT_OF_RANGE', cause });
    stream.launch(kernel, { grid: 1, block: 1 }, a);
    expect(native.inFlight).toHaveLength(1);
    native.complete();
    await expect(stream.synchronize()).resolves.toBeUndefined();
  });

  it('refuses launches on a disposed kernel or stream', async () => {
    const { device, kernel, stream } = await setup();
    kernel.dispose();
    expect(() => {
      stream.launch(kernel, { grid: 1, block: 1 });
    }).toThrow(DisposedError);
    const other = device.createStream();
    other.dispose();
    expect(() => {
      other.launch(kernel, { grid: 1, block: 1 });
    }).toThrow(DisposedError);
    await expect(other.synchronize()).rejects.toBeInstanceOf(DisposedError);
  });
});

describe('MetalStream back-pressure', () => {
  it(`commits at most ${String(MAX_COMMAND_BUFFERS_IN_FLIGHT)} command buffers and queues the rest in order`, async () => {
    const { native, kernel, stream, a } = await setup();
    for (let i = 0; i < MAX_COMMAND_BUFFERS_IN_FLIGHT + 2; i += 1) {
      stream.launch(kernel, { grid: i + 1, block: 1 }, a);
    }
    expect(native.inFlight).toHaveLength(MAX_COMMAND_BUFFERS_IN_FLIGHT);
    native.complete();
    await flush();
    expect(native.inFlight).toHaveLength(MAX_COMMAND_BUFFERS_IN_FLIGHT);
    expect(native.dispatches.at(-1)?.grid).toEqual([MAX_COMMAND_BUFFERS_IN_FLIGHT + 1, 1, 1]);
    const done = stream.synchronize();
    for (let i = 0; i < 3; i += 1) {
      native.completeAll();
      await flush();
    }
    await expect(done).resolves.toBeUndefined();
    expect(native.dispatches).toHaveLength(MAX_COMMAND_BUFFERS_IN_FLIGHT + 2);
  });

  it('keeps the handles of a queued launch valid when its resources are disposed', async () => {
    const { native, device, kernel, stream } = await setup();
    const fill = device.allocate(4);
    for (let i = 0; i < MAX_COMMAND_BUFFERS_IN_FLIGHT; i += 1) {
      stream.launch(kernel, { grid: 1, block: 1 }, fill);
    }
    const queued = device.allocate(4);
    stream.launch(kernel, { grid: 1, block: 1 }, queued);
    const releasedBefore = native.released.length;
    queued.dispose();
    kernel.dispose();
    stream.dispose();
    expect(native.released).toHaveLength(releasedBefore);
    native.complete();
    await flush();
    // Encoded with live handles, then released.
    const last = native.dispatches.at(-1);
    expect(native.released.slice(releasedBefore).sort()).toEqual(
      [last?.queue, last?.pipeline, last?.args[0]].sort(),
    );
  });

  it('reports a queued launch that fails to encode through synchronize', async () => {
    const { native, kernel, stream, a } = await setup();
    for (let i = 0; i <= MAX_COMMAND_BUFFERS_IN_FLIGHT; i += 1) {
      stream.launch(kernel, { grid: 1, block: 1 }, a);
    }
    native.failNext(
      'dispatch',
      nativeError({ api: 'commandBuffer', code: 'ERR_METAL_NIL_RESULT', message: 'nil' }),
    );
    const done = expect(stream.synchronize()).rejects.toBeInstanceOf(LaunchError);
    native.completeAll();
    await flush();
    await done;
  });
});

describe('MetalStream.synchronize', () => {
  it('resolves without keeping the process alive when nothing is outstanding', async () => {
    const { native, stream } = await setup();
    await expect(stream.synchronize()).resolves.toBeUndefined();
    expect(native.keepAliveCalls).toEqual([]);
  });

  it('waits for completion, keeping the process alive only meanwhile', async () => {
    const { native, kernel, stream, a } = await setup();
    stream.launch(kernel, { grid: 1, block: 1 }, a);
    let settled = false;
    const done = stream.synchronize().then(() => {
      settled = true;
    });
    await flush();
    expect(settled).toBe(false);
    expect(native.keepAliveCalls).toEqual([true]);
    native.complete();
    await done;
    expect(native.keepAliveCalls).toEqual([true, false]);
  });

  it('rejects with the mapped command-buffer error once, then recovers', async () => {
    const { native, kernel, stream, a } = await setup();
    stream.launch(kernel, { grid: 1, block: 1 }, a);
    stream.launch(kernel, { grid: 1, block: 1 }, a);
    native.complete(lostRecord);
    native.complete({ ...lostRecord, errorCode: COMMAND_BUFFER_ERROR.internal });
    await expect(stream.synchronize()).rejects.toBeInstanceOf(DeviceLostError);
    await expect(stream.synchronize()).resolves.toBeUndefined();
    stream.launch(kernel, { grid: 1, block: 1 }, a);
    native.complete({ ...lostRecord, errorCode: COMMAND_BUFFER_ERROR.outOfMemory });
    await expect(stream.synchronize()).rejects.toBeInstanceOf(MetalError);
  });
});
