import { afterAll, describe, expect, it } from 'vitest';

import {
  type Backend,
  Buffer,
  Device,
  DisposedError,
  Kernel,
  type KernelArg,
  NativeResource,
  Program,
  Stream,
  UnsupportedKernelLanguageError,
} from '@cuda-typescript/core';

import {
  type CpuKernel,
  FakeBackend,
  type FakeBuffer,
  FakeDevice,
} from './support/fake-backend.js';

/** CPU stand-in for the vectorAdd kernel: c[i] = a[i] + b[i] for i < n. */
const vectorAdd: CpuKernel = (config, args) => {
  const [a, b, c, n] = args as [FakeBuffer, FakeBuffer, FakeBuffer, { value: number }];
  const view = (buffer: FakeBuffer): Float32Array =>
    new Float32Array(buffer.bytes.buffer, 0, n.value);
  const [x, y, out] = [view(a), view(b), view(c)];
  const threads = config.grid[0] * config.block[0];
  Array.from({ length: Math.min(threads, n.value) }, (_, i) => i).forEach((i) => {
    out[i] = (x[i] ?? 0) + (y[i] ?? 0);
  });
};

const MSL = 'kernel void vectorAdd() {}';

describe('Backend.device', () => {
  const devices = [new FakeDevice(), new FakeDevice()];
  const backend = new FakeBackend(devices);

  afterAll(() => {
    devices.forEach((device) => {
      device.dispose();
    });
  });

  it('returns the device at each ordinal', () => {
    expect(backend.device(0)).toBe(devices[0]);
    expect(backend.device(1)).toBe(devices[1]);
  });

  it.each([2, -1, 0.5, Number.NaN])('throws RangeError for ordinal %d', (ordinal) => {
    expect(() => backend.device(ordinal)).toThrow(RangeError);
  });

  it('says how many devices exist', () => {
    expect(() => backend.device(2)).toThrow(
      'Device ordinal 2 is out of range: metal has 2 device(s)',
    );
  });

  it('throws RangeError for every ordinal when there are no devices', () => {
    expect(() => new FakeBackend([]).device(0)).toThrow(RangeError);
  });
});

describe('draft contracts', () => {
  it('runs vectorAdd end to end through the contracts', async () => {
    const backend: Backend = new FakeBackend([new FakeDevice(new Map([['vectorAdd', vectorAdd]]))]);
    expect(await backend.isAvailable()).toEqual({ available: true });

    const n = 1000;
    const bytes = n * Float32Array.BYTES_PER_ELEMENT;
    using device = backend.device(0);
    using stream = device.createStream();
    using a = device.allocate(bytes);
    using b = device.allocate(bytes);
    using c = device.allocate(bytes);
    using kernel = await device.compile(new Program({ metal: MSL }, { entryPoint: 'vectorAdd' }));

    const x = Float32Array.from({ length: n }, (_, i) => i);
    const y = Float32Array.from({ length: n }, (_, i) => 2 * i);
    await a.write(x);
    await b.write(y);
    const args: KernelArg[] = [a, b, c, { type: 'u32', value: n }];
    stream.launch(kernel, { grid: Math.ceil(n / 256), block: 256 }, ...args);
    await stream.synchronize();
    const result = await c.read(new Float32Array(n));

    expect(kernel.entryPoint).toBe('vectorAdd');
    expect(result).toEqual(Float32Array.from({ length: n }, (_, i) => 3 * i));
  });

  it('reports an unavailable backend without throwing', async () => {
    expect(await new FakeBackend([]).isAvailable()).toEqual({
      available: false,
      reason: 'no devices',
    });
  });

  it('passes the program source lookup error through compile()', async () => {
    using device = new FakeDevice();
    await expect(
      device.compile(new Program({ cuda: 'x' }, { entryPoint: 'vectorAdd' })),
    ).rejects.toThrow(UnsupportedKernelLanguageError);
  });

  it('makes every resource an idempotently disposable NativeResource', async () => {
    const device = new FakeDevice(new Map([['k', vectorAdd]]));
    const resources = [
      [Stream, device.createStream()],
      [Buffer, device.allocate(4)],
      [Kernel, await device.compile(new Program({ metal: MSL }, { entryPoint: 'k' }))],
      [Device, device],
    ] as const;
    resources.forEach(([contract, resource]) => {
      expect(resource).toBeInstanceOf(contract);
      expect(resource).toBeInstanceOf(NativeResource);
      resource.dispose();
      expect(resource.disposed).toBe(true);
      expect(() => {
        resource.dispose();
      }).not.toThrow();
    });
  });

  it('refuses work on disposed resources with DisposedError', async () => {
    const device = new FakeDevice();
    const stream = device.createStream();
    const buffer = device.allocate(4);
    stream.dispose();
    buffer.dispose();
    await expect(stream.synchronize()).rejects.toThrow('Stream has been disposed');
    await expect(buffer.write(new Uint8Array(4))).rejects.toThrow(DisposedError);
    await expect(buffer.read(new Uint8Array(4))).rejects.toThrow('Buffer has been disposed');
    device.dispose();
    expect(() => device.allocate(4)).toThrow('Device has been disposed');
    await expect(device.compile(new Program({ metal: MSL }, { entryPoint: 'k' }))).rejects.toThrow(
      'Device has been disposed',
    );
  });
});
