import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  Buffer,
  DeviceLostError,
  DisposedError,
  GpuResourceWarning,
  Kernel,
  LaunchError,
  type KernelArg,
} from '@cuda-typescript/core';
import { causeChain } from '@cuda-typescript/test-kit';

import {
  COMMAND_BUFFER_ERROR,
  COMMAND_BUFFER_STATUS,
  MetalError,
  NATIVE_ERROR_CODES,
} from '../src/index.js';
import { MAX_COMMAND_BUFFERS_IN_FLIGHT } from '../src/runtime/metal-runtime.js';
import { FAULT_CODES, injectedError, nativeError } from './support/fake-metal-native.js';
import { fakeBackend, flush, VECTOR_ADD } from './support/setup.js';

/** A device with a compiled kernel, a stream and a buffer; disposes them all. */
const setup = async () => {
  const context = fakeBackend();
  const kernel = await context.device.compile(VECTOR_ADD);
  const stream = context.device.createStream();
  const a = context.device.allocate(16);
  const n: KernelArg = { type: 'u32', value: 4 };
  return {
    ...context,
    kernel,
    stream,
    a,
    n,
    [Symbol.dispose]: () => {
      for (const resource of [a, stream, kernel, context]) resource[Symbol.dispose]();
    },
  };
};

const lostRecord = {
  status: COMMAND_BUFFER_STATUS.error,
  errorCode: COMMAND_BUFFER_ERROR.pageFault,
  errorDomain: 'MTLCommandBufferErrorDomain',
  errorMessage: 'page fault',
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('MetalStream.launch', () => {
  it('encodes one dispatch with buffer handles, packed scalars and the normalized config', async () => {
    using context = await setup();
    const { native, kernel, stream, a, n } = context;
    stream.launch(kernel, { grid: 2, block: [2], sharedMemoryBytes: 32 }, a, n);
    expect(native.dispatches).toHaveLength(1);
    const [dispatch] = native.dispatches;
    expect(dispatch).toMatchObject({ grid: [2, 1, 1], block: [2, 1, 1], sharedMemoryBytes: 32 });
    expect(typeof dispatch?.args[0]).toBe('number');
    expect([...(dispatch?.args[1] as Uint8Array)]).toEqual([4, 0, 0, 0]);
    native.complete();
    await stream.synchronize();
  });

  it('validates its arguments before encoding anything', async () => {
    using context = await setup();
    const { native, device, kernel, stream, a } = context;
    using foreignKernel = new (class extends Kernel {
      public readonly entryPoint = 'k';
      protected releaseNative(): void {
        // A test double owns no native handle.
      }
    })();
    using foreignBuffer = new (class extends Buffer {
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

  it('refuses launches on a disposed kernel or stream', async () => {
    using context = await setup();
    const { device, kernel, stream } = context;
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
    using context = await setup();
    const { native, kernel, stream, a } = context;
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
    using context = await setup();
    const { native, device, kernel, stream } = context;
    using fill = device.allocate(4);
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
    native.completeAll();
    await flush();
  });
});

describe('MetalStream.synchronize', () => {
  it('resolves without keeping the process alive when nothing is outstanding', async () => {
    using context = await setup();
    await expect(context.stream.synchronize()).resolves.toBeUndefined();
    expect(context.native.keepAliveCalls).toEqual([]);
  });

  it('waits for completion, keeping the process alive only meanwhile', async () => {
    using context = await setup();
    const { native, kernel, stream, a } = context;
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
    using context = await setup();
    const { native, kernel, stream, a } = context;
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

// WBS 10.5a: every native failure MetalStream handles: encoding, completion, the
// keep-alive channel and release.
describe('MetalStream native failures', () => {
  it.each(FAULT_CODES)(
    'throws LaunchError synchronously when encoding fails (%s), and frees the slot and handles',
    async (code) => {
      using context = await setup();
      const { native, kernel, stream, a } = context;
      const injected = injectedError('dispatchThreadgroups:threadsPerThreadgroup:', code);
      native.failNext('dispatch', injected);
      let thrown: unknown;
      try {
        stream.launch(kernel, { grid: 1, block: 1 }, a);
      } catch (error) {
        thrown = error;
      }
      expect(thrown).toBeInstanceOf(LaunchError);
      expect(thrown).toMatchObject({
        api: 'dispatchThreadgroups:threadsPerThreadgroup:',
        code,
        cause: injected,
      });
      expect(native.inFlight).toHaveLength(0);
      // Nothing is outstanding: synchronize neither waits nor reports the throw again.
      await expect(stream.synchronize()).resolves.toBeUndefined();
      expect(native.keepAliveCalls).toEqual([]);
      // The slot and the handle holds were given back.
      stream.launch(kernel, { grid: 1, block: 1 }, a);
      expect(native.inFlight).toHaveLength(1);
      native.complete();
      await expect(stream.synchronize()).resolves.toBeUndefined();
      const live = native.liveHandleCount();
      a.dispose();
      expect(native.liveHandleCount()).toBe(live - 1);
    },
  );

  it('reports a queued launch that fails to encode through synchronize', async () => {
    using context = await setup();
    const { native, kernel, stream, a } = context;
    for (let i = 0; i <= MAX_COMMAND_BUFFERS_IN_FLIGHT; i += 1) {
      stream.launch(kernel, { grid: 1, block: 1 }, a);
    }
    const injected = nativeError({
      api: 'commandBuffer',
      code: NATIVE_ERROR_CODES.nilResult,
      message: 'nil',
    });
    native.failNext('dispatch', injected);
    const done = stream.synchronize().catch((thrown: unknown) => thrown);
    native.completeAll();
    await flush();
    const error = await done;
    expect(error).toBeInstanceOf(LaunchError);
    expect(error).toMatchObject({ api: 'commandBuffer', cause: injected });
    native.faults.assertAllFired();
  });

  it.each(Object.entries(COMMAND_BUFFER_ERROR).filter(([, code]) => code !== 0))(
    'rejects synchronize for a command buffer that failed with %s (%i)',
    async (name, code) => {
      using context = await setup();
      const { native, kernel, stream, a } = context;
      stream.launch(kernel, { grid: 1, block: 1 }, a);
      native.complete({ ...lostRecord, errorCode: code, errorMessage: name });
      const error: unknown = await stream.synchronize().catch((thrown: unknown) => thrown);
      const lost = ['timeout', 'pageFault', 'accessRevoked', 'deviceRemoved'].includes(name);
      expect(error).toBeInstanceOf(lost ? DeviceLostError : MetalError);
      expect(error).toMatchObject({
        api: 'MTLCommandBuffer',
        code,
        message: `Command buffer failed: ${name}`,
      });
    },
  );

  it('rejects synchronize for an unexpected command-buffer status', async () => {
    using context = await setup();
    const { native, kernel, stream, a } = context;
    stream.launch(kernel, { grid: 1, block: 1 }, a);
    native.complete({ status: 3 });
    await expect(stream.synchronize()).rejects.toMatchObject({
      name: 'MetalError',
      code: 3,
    });
  });

  it('leaves the wait pending when a completion never arrives (no timeout before WBS 2.9)', async () => {
    using context = await setup();
    const { native, kernel, stream, a } = context;
    stream.launch(kernel, { grid: 1, block: 1 }, a);
    stream.launch(kernel, { grid: 1, block: 1 }, a);
    const [lost] = native.inFlight;
    native.drop(lost?.id);
    let settled = false;
    void stream.synchronize().finally(() => {
      settled = true;
    });
    native.completeAll();
    await flush();
    // The other launch completed, but the lost one keeps the wait (and the process) alive.
    expect(settled).toBe(false);
    expect(native.keepAliveCalls).toEqual([true]);
    // A late record for the lost submission still settles it.
    native.post({
      id: lost?.id ?? 0,
      status: COMMAND_BUFFER_STATUS.completed,
      errorCode: 0,
      errorDomain: '',
      errorMessage: '',
      gpuStartTime: 0,
      gpuEndTime: 0,
    });
    await flush();
    expect(settled).toBe(true);
    expect(native.keepAliveCalls).toEqual([true, false]);
  });

  it.each(FAULT_CODES)(
    'rejects synchronize with MetalError when the keep-alive ref fails (%s)',
    async (code) => {
      using context = await setup();
      const { native, kernel, stream, a } = context;
      stream.launch(kernel, { grid: 1, block: 1 }, a);
      const injected = injectedError('setKeepAlive', code);
      native.failNext('setKeepAlive', injected);
      const error: unknown = await stream.synchronize().catch((thrown: unknown) => thrown);
      expect(error).toBeInstanceOf(MetalError);
      expect(error).toMatchObject({ api: 'setKeepAlive', code, cause: injected });
      // The launch itself is unaffected; the next synchronize waits for it.
      const done = stream.synchronize();
      native.complete();
      await expect(done).resolves.toBeUndefined();
      expect(native.keepAliveCalls).toEqual([true, false]);
    },
  );

  it('warns, and keeps the result, when the keep-alive unref fails', async () => {
    const warn = vi.spyOn(process, 'emitWarning').mockImplementation(() => undefined);
    using context = await setup();
    const { native, kernel, stream, a } = context;
    stream.launch(kernel, { grid: 1, block: 1 }, a);
    const done = stream.synchronize();
    await flush();
    const injected = injectedError('setKeepAlive', NATIVE_ERROR_CODES.objcException);
    native.failNext('setKeepAlive', injected);
    native.complete(lostRecord);
    await expect(done).rejects.toBeInstanceOf(DeviceLostError);
    const [warning] = warn.mock.calls[0] ?? [];
    expect(causeChain(warning)).toContain(injected);
  });

  it.each([
    ['Stream', 'stream'],
    ['Kernel', 'kernel'],
  ] as const)('warns when the %s handle fails to release', async (resource, key) => {
    const warn = vi.spyOn(process, 'emitWarning').mockImplementation(() => undefined);
    using context = await setup();
    const injected = injectedError('release', NATIVE_ERROR_CODES.invalidHandle);
    context.native.failNext('release', injected);
    const live = context.native.liveHandleCount();
    context[key].dispose();
    const [warning] = warn.mock.calls[0] ?? [];
    expect(warning).toBeInstanceOf(GpuResourceWarning);
    expect(warning).toMatchObject({ resource, cause: injected });
    expect(context.native.liveHandleCount()).toBe(live);
  });

  it('warns when a deferred release fails after a queued launch is encoded', async () => {
    const warn = vi.spyOn(process, 'emitWarning').mockImplementation(() => undefined);
    using context = await setup();
    const { native, device, kernel, stream, a } = context;
    for (let i = 0; i < MAX_COMMAND_BUFFERS_IN_FLIGHT; i += 1) {
      stream.launch(kernel, { grid: 1, block: 1 }, a);
    }
    const queued = device.allocate(4);
    stream.launch(kernel, { grid: 1, block: 1 }, queued);
    queued.dispose();
    const injected = injectedError('release', NATIVE_ERROR_CODES.invalidHandle);
    native.failNext('release', injected);
    native.complete();
    await flush();
    const [warning] = warn.mock.calls[0] ?? [];
    expect(warning).toMatchObject({
      code: 'GPU_RESOURCE_RELEASE_FAILED',
      resource: 'Buffer',
      message: expect.stringContaining('deferred release failed') as string,
      cause: injected,
    });
    native.completeAll();
    await stream.synchronize();
  });
});
