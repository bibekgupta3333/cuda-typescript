import { describe, expectTypeOf, it } from 'vitest';

import type {
  CudaDriverApi,
  CUdeviceptr,
  CUevent,
  CUstream,
  HostPointer,
  Out,
} from '../src/index.js';

declare const cu: CudaDriverApi;
declare const device: CUdeviceptr;
declare const stream: CUstream;
declare const event: CUevent;
declare const pinned: HostPointer;

describe('CudaDriverApi types', () => {
  it('accepts only pinned host memory as an async copy source (ADR 0009)', () => {
    cu.cuMemcpyHtoDAsync(device, pinned, 16, stream);
    // @ts-expect-error pageable JS memory must go through pinned staging
    cu.cuMemcpyHtoDAsync(device, new Uint8Array(16), 16, stream);
    // @ts-expect-error an ArrayBuffer is pageable too
    cu.cuMemcpyDtoHAsync(new ArrayBuffer(16), device, 16, stream);
  });

  it('keeps handle kinds apart', () => {
    cu.cuStreamDestroy(stream);
    // @ts-expect-error an event is not a stream
    cu.cuStreamDestroy(event);
    // @ts-expect-error a plain bigint is not a branded handle
    cu.cuEventDestroy(123n);
  });

  it('types output parameters as a one-slot array', () => {
    expectTypeOf<Out<number>>().toEqualTypeOf<[number | null]>();
    const count: Out<number> = [null];
    cu.cuDeviceGetCount(count);
    // @ts-expect-error koffi needs an existing slot to write into
    cu.cuDeviceGetCount([]);
  });

  it('accepts null for the default stream', () => {
    cu.cuEventRecord(event, null);
  });
});
