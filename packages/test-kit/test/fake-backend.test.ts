// Behavior of the fake backend beyond the shared suite: its options, simulated
// failures, deferred release and accounting.
import {
  BackendUnavailableError,
  type Buffer,
  CompileError,
  DisposedError,
  LaunchError,
  Program,
} from '@cuda-typescript/core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { FakeBuffer, FREED_MEMORY_BYTE } from '../src/fake/fake-buffer.js';
import { FakeDevice } from '../src/fake/fake-device.js';
import { FakeHandle } from '../src/fake/fake-handle.js';
import {
  BUILTIN_KERNELS,
  FakeBackend,
  FakeGpuError,
  FakeNativeError,
  SUITE_PROGRAMS,
} from '../src/index.js';

const u32 = (value: number) => ({ type: 'u32', value }) as const;

/** Resources a test created, disposed after it so none is reported as leaked. */
const owned: Disposable[] = [];
const keep = <T extends Disposable>(resource: T): T => {
  owned.push(resource);
  return resource;
};
afterEach(() => {
  owned
    .splice(0)
    .reverse()
    .forEach((resource) => {
      resource[Symbol.dispose]();
    });
});

const setup = (backend = new FakeBackend()) => {
  backend.devices().forEach(keep);
  const device = backend.device(0);
  const stream = keep(device.createStream());
  return { backend, device, stream };
};

const readU32 = async (buffer: Buffer): Promise<number> =>
  (await buffer.read(new Uint32Array(1)))[0] ?? Number.NaN;

describe('FakeBackend options', () => {
  it('defaults to one available cuda-cpp device named fake', async () => {
    const backend = new FakeBackend();
    expect(backend.name).toBe('fake');
    expect(backend.kernelLanguage).toBe('cuda-cpp');
    await expect(backend.isAvailable()).resolves.toEqual({ available: true });
    expect(backend.devices().map(keep)).toHaveLength(1);
  });

  it('takes a name, kernel language and device count', () => {
    const backend = new FakeBackend({ name: 'other', kernelLanguage: 'msl', deviceCount: 3 });
    expect(backend.name).toBe('other');
    expect(backend.kernelLanguage).toBe('msl');
    const ordinals = backend
      .devices()
      .map((device) => (device instanceof FakeDevice ? keep(device).ordinal : Number.NaN));
    expect(ordinals).toEqual([0, 1, 2]);
  });

  it('compiles the program source of its kernel language', async () => {
    const msl = new FakeBackend({ kernelLanguage: 'msl' });
    msl.devices().forEach(keep);
    const kernel = keep(
      await msl.device(0).compile(new Program({ metal: 'affine' }, { entryPoint: 'affine' })),
    );
    expect(kernel.entryPoint).toBe('affine');
  });

  it('reports an unavailable reason and throws BackendUnavailableError from devices()', async () => {
    const backend = new FakeBackend({ name: 'off', unavailableReason: 'testing' });
    await expect(backend.isAvailable()).resolves.toEqual({ available: false, reason: 'testing' });
    const error: unknown = (() => {
      try {
        backend.devices();
      } catch (thrown) {
        return thrown;
      }
      return undefined;
    })();
    expect(error).toBeInstanceOf(BackendUnavailableError);
    expect(error).toMatchObject({ reasons: { off: 'testing' } });
  });

  it.each([
    [{ deviceCount: 0 }, /deviceCount/],
    [{ deviceCount: 1.5 }, /deviceCount/],
    [{ memoryBytes: -1 }, /memoryBytes/],
    [{ spinIterationsPerMs: 0 }, /spinIterationsPerMs/],
    [{ spinIterationsPerMs: Number.NaN }, /spinIterationsPerMs/],
  ])('rejects %o with RangeError', (options, message) => {
    expect(() => new FakeBackend(options)).toThrow(RangeError);
    expect(() => new FakeBackend(options)).toThrow(message);
  });
});

describe('FakeBackend simulated memory and handles', () => {
  it('counts live handles and allocated bytes, and frees them on dispose', () => {
    const { backend, device, stream } = setup();
    expect(backend.liveHandleCount).toBe(2);
    const buffer = keep(device.allocate(100));
    expect(backend.liveHandleCount).toBe(3);
    expect(backend.allocatedBytes).toBe(100);
    buffer.dispose();
    stream.dispose();
    device.dispose();
    expect(backend.liveHandleCount).toBe(0);
    expect(backend.allocatedBytes).toBe(0);
  });

  it('fails an allocation beyond its memory with FakeGpuError and creates nothing', () => {
    const { backend, device } = setup(new FakeBackend({ memoryBytes: 64 }));
    using kept = keep(device.allocate(60));
    expect(() => keep(device.allocate(8))).toThrow(FakeGpuError);
    expect(() => keep(device.allocate(8))).toThrow(
      expect.objectContaining({ code: 'FAKE_OUT_OF_MEMORY' }) as Error,
    );
    expect(backend.allocatedBytes).toBe(kept.byteLength);
  });

  it('defers freeing a buffer until its last launch completes', async () => {
    const { backend, device, stream } = setup(new FakeBackend({ spinIterationsPerMs: 1000 }));
    const kernel = keep(await device.compile(SUITE_PROGRAMS.spin));
    const buffer = keep(device.allocate(4));
    await buffer.write(new Uint32Array([1]));
    stream.launch(kernel, { grid: 1, block: 1 }, buffer, u32(20_000));
    buffer.dispose();
    expect(backend.allocatedBytes).toBe(4);
    await stream.synchronize();
    expect(backend.allocatedBytes).toBe(0);
    kernel.dispose();
    stream.dispose();
  });

  it('leaks the handle of an injected release failure', () => {
    const { backend, device } = setup();
    const buffer = keep(device.allocate(4));
    expect(backend.failNextRelease('X')).toBe('X');
    const emitWarning = vi.spyOn(process, 'emitWarning').mockImplementation(() => undefined);
    try {
      buffer.dispose();
      expect(emitWarning.mock.calls.map(([warning]) => warning)).toEqual([
        expect.objectContaining({ cause: expect.any(FakeNativeError) as unknown }),
      ]);
    } finally {
      emitWarning.mockRestore();
    }
    expect(backend.allocatedBytes).toBe(4);
  });
});

describe('FakeHandle', () => {
  it('frees once, after the last hold', () => {
    let frees = 0;
    const handle = new FakeHandle(() => {
      frees += 1;
    });
    handle.hold();
    handle.release();
    expect(handle.freed).toBe(false);
    handle.unhold();
    handle.release();
    expect(handle.freed).toBe(true);
    expect(frees).toBe(1);
  });

  it('poisons freed buffer memory', async () => {
    const { device } = setup();
    const buffer = keep(device.allocate(4));
    if (!(buffer instanceof FakeBuffer)) throw new TypeError('not a FakeBuffer');
    // Reach the memory through a launch reservation, then let it go.
    const memory = buffer.acquire();
    buffer.releaseAfter(Promise.resolve());
    buffer.dispose();
    await new Promise((resolve) => setImmediate(resolve));
    expect(memory.getUint8(0)).toBe(FREED_MEMORY_BYTE);
  });
});

describe('FakeStream', () => {
  it('reports a kernel that accesses memory outside a buffer at the next synchronize, once', async () => {
    const { device, stream } = setup();
    const kernel = keep(await device.compile(SUITE_PROGRAMS.vectorAdd));
    const [a, b, c] = [
      keep(device.allocate(4)),
      keep(device.allocate(4)),
      keep(device.allocate(4)),
    ];
    stream.launch(kernel, { grid: 1, block: 8 }, a, b, c, u32(8));
    await expect(stream.synchronize()).rejects.toMatchObject({
      name: 'FakeGpuError',
      code: 'FAKE_ILLEGAL_ADDRESS',
      api: 'vectorAdd',
    });
    await expect(stream.synchronize()).resolves.toBeUndefined();
  });

  it('rejects arguments that do not match the built-in signature with LaunchError', async () => {
    const { device, stream } = setup();
    const kernel = keep(await device.compile(SUITE_PROGRAMS.affine));
    const x = keep(device.allocate(4));
    expect(() => {
      stream.launch(kernel, { grid: 1, block: 1 }, x, u32(1));
    }).toThrow(LaunchError);
    expect(() => {
      stream.launch(kernel, { grid: 1, block: 1 }, x, u32(1), { type: 'i32', value: 1 });
    }).toThrow(/affine takes \(buffer, u32, u32\), got \(buffer, u32, i32\)/);
  });

  it('rejects a copy ordered on a foreign or disposed stream', async () => {
    const { device, stream } = setup();
    const other = setup();
    const buffer = keep(device.allocate(4));
    await expect(buffer.read(new Uint8Array(4), { stream: other.stream })).rejects.toThrow(
      TypeError,
    );
    stream.dispose();
    await expect(buffer.write(new Uint8Array(4), { stream })).rejects.toBeInstanceOf(DisposedError);
  });

  it('rejects a copy of something that is not an ArrayBufferView with TypeError', async () => {
    const { device } = setup();
    const buffer = keep(device.allocate(4));
    await expect(buffer.write([1, 2] as unknown as Uint8Array)).rejects.toThrow(TypeError);
  });
});

describe('FakeDevice.compile', () => {
  it('rejects a compile of a device disposed meanwhile, and releases the kernel', async () => {
    const { backend, device } = setup();
    const compiling = device.compile(SUITE_PROGRAMS.affine);
    device.dispose();
    await expect(compiling).rejects.toBeInstanceOf(DisposedError);
    expect(backend.liveHandleCount).toBe(1); // the stream from setup
  });

  it('releases the kernel of an abandoned compile once it finishes', async () => {
    const { backend, device } = setup();
    const controller = new AbortController();
    const compiling = device.compile(SUITE_PROGRAMS.affine, { signal: controller.signal });
    controller.abort();
    await expect(compiling).rejects.toMatchObject({ name: 'AbortError' });
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));
    expect(backend.liveHandleCount).toBe(2);
  });

  it('names its built-in kernels in the log of an unknown entry point', async () => {
    const { device } = setup();
    const program = new Program({ cuda: 'void other() {}' }, { entryPoint: 'other' });
    const error: unknown = await device.compile(program).catch((thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(CompileError);
    expect((error as CompileError).log).toContain([...BUILTIN_KERNELS.keys()].join(', '));
  });

  it('does not treat Object.prototype members as kernels', async () => {
    const { device } = setup();
    const program = new Program({ cuda: 'toString' }, { entryPoint: 'toString' });
    await expect(device.compile(program)).rejects.toBeInstanceOf(CompileError);
  });
});

describe('built-in kernels', () => {
  it('reject arguments of the wrong kind (unreachable through a checked launch)', () => {
    const affine = BUILTIN_KERNELS.get('affine');
    const echo = BUILTIN_KERNELS.get('echoScalars');
    const memory = new DataView(new ArrayBuffer(20));
    expect(() => affine?.run(1, [1, 1, 1])).toThrow(/buffer/);
    expect(() => affine?.run(1, [memory, 1n, 1])).toThrow(/number/);
    expect(() => echo?.run(1, [memory, 1, 1, 1, 1])).toThrow(/bigint/);
  });

  it('decode f64 scalars', async () => {
    const { decodeScalar } = await import('../src/fake/builtin-kernels.js');
    const bytes = new Uint8Array(new Float64Array([0.1]).buffer);
    expect(decodeScalar({ kind: 'scalar', index: 0, type: 'f64', bytes })).toBe(0.1);
  });
});

describe('waits on a busy fake stream', () => {
  it('a timed-out write still lands once the stream is idle', async () => {
    const { device, stream } = setup(new FakeBackend({ spinIterationsPerMs: 1000 }));
    const kernel = keep(await device.compile(SUITE_PROGRAMS.spin));
    const busy = keep(device.allocate(4));
    const target = keep(device.allocate(4));
    stream.launch(kernel, { grid: 1, block: 1 }, busy, u32(20_000));
    await expect(
      target.write(new Uint32Array([9]), { stream, timeoutMs: 1 }),
    ).rejects.toMatchObject({
      name: 'TimeoutError',
    });
    await stream.synchronize();
    await new Promise((resolve) => setImmediate(resolve));
    expect(await readU32(target)).toBe(9);
  });
});
