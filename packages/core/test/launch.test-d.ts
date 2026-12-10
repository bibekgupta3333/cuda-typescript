// Type-level tests (WBS 10.2) for the launch helpers (WBS 2.4). Vitest type-checks this
// file without running it; each `@ts-expect-error` must flag real invalid usage.
import { describe, expectTypeOf, it } from 'vitest';

import {
  type Buffer,
  type KernelArg,
  type LaunchLimits,
  type NormalizedDim3,
  type NormalizedLaunchConfig,
  type PackedKernelArg,
  normalizeLaunchConfig,
  packKernelArgs,
  SCALAR_TYPES,
  type ScalarType,
} from '@cuda-typescript/core';

declare const limits: LaunchLimits;

describe('launch limits', () => {
  it('are optional and checked against a normalized shape', () => {
    expectTypeOf(
      normalizeLaunchConfig({ grid: 1, block: 1 }, limits),
    ).toEqualTypeOf<NormalizedLaunchConfig>();
    expectTypeOf<LaunchLimits['maxBlockDim']>().toEqualTypeOf<NormalizedDim3>();
    // @ts-expect-error limits take all three dimensions
    expectTypeOf({ ...limits, maxGridDim: [1, 1] as const }).toExtend<LaunchLimits>();
  });
});

describe('packKernelArgs', () => {
  it('takes kernel arguments and returns a read-only descriptor list', () => {
    expectTypeOf(packKernelArgs).parameter(0).toEqualTypeOf<readonly KernelArg[]>();
    expectTypeOf(packKernelArgs).returns.toEqualTypeOf<readonly PackedKernelArg[]>();
  });

  it('narrows descriptors by kind', () => {
    const [first] = packKernelArgs([]);
    if (first?.kind === 'buffer') expectTypeOf(first.buffer).toEqualTypeOf<Buffer>();
    if (first?.kind === 'scalar') {
      expectTypeOf(first.type).toEqualTypeOf<ScalarType>();
      expectTypeOf(first.bytes).toEqualTypeOf<Uint8Array<ArrayBuffer>>();
    }
  });

  it('lists exactly the scalar types', () => {
    expectTypeOf(SCALAR_TYPES).items.toEqualTypeOf<ScalarType>();
  });
});
