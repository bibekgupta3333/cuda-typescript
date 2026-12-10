// Type-level tests (WBS 10.2) for the draft contracts (WBS W1). Vitest type-checks this
// file without running it; each `@ts-expect-error` must flag real invalid usage.
import { describe, expectTypeOf, it } from 'vitest';

import {
  type Availability,
  Backend,
  type BackendName,
  BackendRegistry,
  type Buffer,
  type CopyOptions,
  type Device,
  type Dim3,
  type EnvironmentSource,
  type Kernel,
  type KernelArg,
  type KernelLanguage,
  type KernelSource,
  type LaunchConfig,
  type NativeResource,
  type NormalizedDim3,
  type NormalizedLaunchConfig,
  Program,
  type ScalarArg,
  type ScalarType,
  type Stream,
  type WaitOptions,
  normalizeDim3,
  normalizeLaunchConfig,
} from '@cuda-typescript/core';

declare const backend: Backend;
declare const device: Device;
declare const stream: Stream;
declare const buffer: Buffer;
declare const kernel: Kernel;

describe('Program and KernelSource', () => {
  it('accepts one or both dialects', () => {
    expectTypeOf({ metal: '' }).toExtend<KernelSource>();
    expectTypeOf({ cuda: '' }).toExtend<KernelSource>();
    expectTypeOf({ cuda: '', metal: '' }).toExtend<KernelSource>();
  });

  it('rejects a source with no dialect', () => {
    expectTypeOf({}).not.toExtend<KernelSource>();
    // @ts-expect-error at least one dialect is required
    new Program({}, { entryPoint: 'k' });
  });

  it('requires an entry point', () => {
    // @ts-expect-error options with the entry point are required
    new Program({ metal: '' });
    // @ts-expect-error entryPoint must be a string
    new Program({ metal: '' }, { entryPoint: 1 });
  });

  it('returns source by kernel language only', () => {
    expectTypeOf<Program['sourceFor']>().parameter(0).toEqualTypeOf<KernelLanguage>();
    expectTypeOf<Program['languages']>().toEqualTypeOf<readonly KernelLanguage[]>();
    // @ts-expect-error dialect keys are not kernel languages
    new Program({ metal: '' }, { entryPoint: 'k' }).sourceFor('metal');
  });
});

describe('kernel arguments', () => {
  it('accepts buffers and typed scalars', () => {
    expectTypeOf(buffer).toExtend<KernelArg>();
    expectTypeOf({ type: 'u32', value: 1 } as const).toExtend<KernelArg>();
    expectTypeOf({ type: 'u64', value: 1n } as const).toExtend<KernelArg>();
    expectTypeOf<ScalarType>().toEqualTypeOf<'i32' | 'u32' | 'f32' | 'f64' | 'u64'>();
  });

  it('rejects wrong value types and unknown scalar types', () => {
    expectTypeOf({ type: 'u64', value: 1 } as const).not.toExtend<ScalarArg>();
    expectTypeOf({ type: 'f32', value: 1n } as const).not.toExtend<ScalarArg>();
    expectTypeOf({ type: 'i8', value: 1 } as const).not.toExtend<ScalarArg>();
    expectTypeOf(new Float32Array(1)).not.toExtend<KernelArg>();
    expectTypeOf(1).not.toExtend<KernelArg>();
  });

  it('types launch arguments', () => {
    stream.launch(kernel, { grid: 1, block: 256 }, buffer, { type: 'f32', value: 2 });
    // @ts-expect-error a bare number is not a kernel argument
    stream.launch(kernel, { grid: 1, block: 256 }, 2);
    // @ts-expect-error a host array is not a kernel argument; allocate and write a Buffer
    stream.launch(kernel, { grid: 1, block: 256 }, new Float32Array(4));
    // @ts-expect-error the launch config is required
    stream.launch(kernel);
  });
});

describe('launch configuration', () => {
  it('accepts a count or a 1 to 3 tuple', () => {
    expectTypeOf(8).toExtend<Dim3>();
    expectTypeOf<[8, 4]>().toExtend<Dim3>();
    expectTypeOf<[8, 4, 2]>().toExtend<Dim3>();
    expectTypeOf<[]>().not.toExtend<Dim3>();
    expectTypeOf<[1, 1, 1, 1]>().not.toExtend<Dim3>();
    expectTypeOf({ x: 1 }).not.toExtend<Dim3>();
  });

  it('requires grid and block', () => {
    expectTypeOf({ grid: 1 }).not.toExtend<LaunchConfig>();
    expectTypeOf({ grid: 1, block: [32, 8] as const }).toExtend<LaunchConfig>();
  });

  it('normalizes to fixed shapes', () => {
    expectTypeOf(normalizeDim3).returns.toEqualTypeOf<NormalizedDim3>();
    expectTypeOf(normalizeLaunchConfig).returns.toEqualTypeOf<NormalizedLaunchConfig>();
    expectTypeOf<NormalizedDim3>().toEqualTypeOf<readonly [x: number, y: number, z: number]>();
  });
});

describe('async contract', () => {
  it('returns Promises for everything that waits on the GPU', () => {
    expectTypeOf(stream.synchronize()).toEqualTypeOf<Promise<void>>();
    expectTypeOf(buffer.write(new Uint8Array(1))).toEqualTypeOf<Promise<void>>();
    expectTypeOf(buffer.read(new Float32Array(1))).toEqualTypeOf<
      Promise<Float32Array<ArrayBuffer>>
    >();
    expectTypeOf(device.compile(new Program({ metal: '' }, { entryPoint: 'k' }))).toEqualTypeOf<
      Promise<Kernel>
    >();
    expectTypeOf(backend.isAvailable()).resolves.toExtend<{ available: boolean }>();
  });

  it('takes wait and copy options', () => {
    expectTypeOf<Stream['synchronize']>().parameter(0).toEqualTypeOf<WaitOptions | undefined>();
    expectTypeOf<CopyOptions>().toExtend<WaitOptions>();
    // @ts-expect-error timeoutMs is a number of milliseconds
    void stream.synchronize({ timeoutMs: '5s' });
  });
});

describe('factories, not constructors', () => {
  it('keeps resource contracts abstract and disposable', () => {
    expectTypeOf(device).toExtend<NativeResource>();
    expectTypeOf(device).toExtend<Disposable>();
    expectTypeOf(backend.device(0)).toEqualTypeOf<Device>();
    expectTypeOf(device.allocate(4)).toEqualTypeOf<Buffer>();
    expectTypeOf(device.createStream()).toEqualTypeOf<Stream>();
    // @ts-expect-error abstract contracts can't be constructed
    new Backend();
  });
});

describe('BackendRegistry', () => {
  it('keys backends by any string name and selects asynchronously', () => {
    expectTypeOf<Backend['name']>().toEqualTypeOf<string>();
    expectTypeOf<BackendName>().toExtend<Backend['name']>();
    const registry = new BackendRegistry({ env: { CUDA_TS_BACKEND: 'metal' } });
    expectTypeOf(registry.select()).toEqualTypeOf<Promise<Backend>>();
    expectTypeOf(registry.availability('metal')).toEqualTypeOf<Promise<Availability>>();
    expectTypeOf(process.env).toExtend<EnvironmentSource>();
    // @ts-expect-error a priority is required
    registry.register(backend, {});
    // @ts-expect-error environment values are strings
    new BackendRegistry({ env: { CUDA_TS_BACKEND: 1 } });
  });
});
