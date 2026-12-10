// Property-based tests (WBS 2.4, 10.3). A failure prints its seed and path; replay it
// with FC_SEED and FC_PATH (docs/guides/testing.md#property-based-tests).
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  type LaunchConfig,
  type LaunchLimits,
  MAX_LAUNCH_DIMENSION,
  normalizeDim3,
  normalizeLaunchConfig,
  type PackedScalarArg,
  packKernelArgs,
} from '@cuda-typescript/core';
import {
  arbDim3,
  arbDimension,
  arbLaunchConfigWithin,
  arbLaunchLimits,
  arbSafeInteger,
  arbScalarArg,
  assertProperty,
} from '@cuda-typescript/test-kit';

import { FakeBuffer } from './support/fake-backend.js';

const asArray = (dim: number | readonly number[]): readonly number[] =>
  typeof dim === 'number' ? [dim] : dim;

/** Any number that is not a valid launch dimension. */
const arbInvalidDimension = fc.oneof(
  fc.double().filter((value) => !Number.isInteger(value) || value < 1),
  arbSafeInteger(MAX_LAUNCH_DIMENSION + 1, Number.MAX_SAFE_INTEGER),
  fc.constantFrom(2 ** 60, Number.MAX_VALUE),
);

/** The oracle: does a normalized config fit the limits? Written independently of core. */
const fits = (
  config: { grid: readonly number[]; block: readonly number[]; sharedMemoryBytes: number },
  limits: LaunchLimits,
): boolean =>
  config.block.every((value, i) => value <= (limits.maxBlockDim[i] ?? 0)) &&
  config.block.reduce((a, b) => a * b, 1) <= limits.maxThreadsPerBlock &&
  config.grid.every((value, i) => value <= (limits.maxGridDim[i] ?? 0)) &&
  config.sharedMemoryBytes <= limits.maxSharedMemoryBytes;

describe('normalizeDim3 properties', () => {
  it('keeps the given dimensions, fills the rest with 1, and freezes the result', () => {
    assertProperty(
      fc.property(arbDim3(), (dim) => {
        const parts = asArray(dim);
        const result = normalizeDim3(dim);
        expect(result).toEqual([...parts, 1, 1].slice(0, 3));
        expect(Object.isFrozen(result)).toBe(true);
      }),
    );
  });

  it('is idempotent', () => {
    assertProperty(
      fc.property(arbDim3(), (dim) => {
        const once = normalizeDim3(dim);
        expect(normalizeDim3(once)).toEqual(once);
      }),
    );
  });

  it('rejects any dimension that is not an integer from 1 to 2^32 - 1 with RangeError', () => {
    assertProperty(
      fc.property(fc.nat(2), arbInvalidDimension, arbDimension(), (axis, invalid, valid) => {
        const dim = [valid, valid, valid];
        dim[axis] = invalid;
        expect(() => normalizeDim3(dim as [number, number, number], 'grid')).toThrow(
          new RegExp(`^grid\\.${['x', 'y', 'z'][axis] ?? ''} must be`),
        );
        expect(() => normalizeDim3(dim as [number, number, number])).toThrow(RangeError);
      }),
    );
  });
});

describe('normalizeLaunchConfig properties', () => {
  it('accepts every configuration within the limits, unchanged by the limit check', () => {
    assertProperty(
      fc.property(
        arbLaunchLimits().chain((limits) =>
          fc.tuple(fc.constant(limits), arbLaunchConfigWithin(limits)),
        ),
        ([limits, config]) => {
          expect(normalizeLaunchConfig(config, limits)).toEqual(normalizeLaunchConfig(config));
        },
      ),
    );
  });

  it('throws RangeError exactly when a value exceeds a limit', () => {
    const arbConfig: fc.Arbitrary<LaunchConfig> = fc.record({
      grid: arbDim3(),
      block: arbDim3(8192),
      sharedMemoryBytes: arbSafeInteger(0, 2 ** 32 - 1),
    });
    assertProperty(
      fc.property(arbLaunchLimits(), arbConfig, (limits, config) => {
        const normalized = normalizeLaunchConfig(config);
        if (fits(normalized, limits)) {
          expect(normalizeLaunchConfig(config, limits)).toEqual(normalized);
        } else {
          expect(() => normalizeLaunchConfig(config, limits)).toThrow(RangeError);
        }
      }),
    );
  });

  it('never accepts a configuration the oracle rejects (targeted near the limits)', () => {
    // Bump one value of a fitting configuration just past its limit.
    assertProperty(
      fc.property(
        arbLaunchLimits().chain((limits) =>
          fc.tuple(fc.constant(limits), arbLaunchConfigWithin(limits), fc.nat(3)),
        ),
        ([limits, config, field]) => {
          const n = normalizeLaunchConfig(config);
          const grid: [number, number, number] = [...n.grid];
          const block: [number, number, number] = [...n.block];
          let { sharedMemoryBytes } = n;
          if (field === 0) block[0] = limits.maxBlockDim[0] + 1;
          if (field === 1)
            block[2] = Math.floor(limits.maxThreadsPerBlock / (block[0] * block[1])) + 1;
          if (field === 2) grid[1] = limits.maxGridDim[1] + 1;
          if (field === 3) sharedMemoryBytes = limits.maxSharedMemoryBytes + 1;
          fc.pre(grid[1] <= MAX_LAUNCH_DIMENSION);
          fc.pre(sharedMemoryBytes <= 2 ** 32 - 1);
          expect(() => normalizeLaunchConfig({ grid, block, sharedMemoryBytes }, limits)).toThrow(
            RangeError,
          );
        },
      ),
    );
  });
});

describe('packKernelArgs properties', () => {
  const decode = (packed: PackedScalarArg): number | bigint => {
    const view = new DataView(packed.bytes.buffer);
    switch (packed.type) {
      case 'i32':
        return view.getInt32(0, true);
      case 'u32':
        return view.getUint32(0, true);
      case 'f32':
        return view.getFloat32(0, true);
      case 'f64':
        return view.getFloat64(0, true);
      case 'u64':
        return view.getBigUint64(0, true);
    }
  };

  it('round-trips every valid scalar through its little-endian bytes', () => {
    assertProperty(
      fc.property(fc.array(arbScalarArg(), { maxLength: 8 }), (args) => {
        const packed = packKernelArgs(args);
        expect(packed).toHaveLength(args.length);
        packed.forEach((descriptor, index) => {
          const arg = args[index];
          if (arg === undefined) throw new Error('missing argument');
          expect(descriptor).toMatchObject({ kind: 'scalar', index, type: arg.type });
          const scalar = descriptor as PackedScalarArg;
          expect(scalar.bytes.byteLength).toBe(arg.type === 'f64' || arg.type === 'u64' ? 8 : 4);
          expect(Object.is(decode(scalar), arg.value)).toBe(true);
        });
      }),
    );
  });

  it('keeps buffers in place among scalars', () => {
    const buffer = new FakeBuffer(4);
    assertProperty(
      fc.property(
        fc.array(fc.oneof(arbScalarArg(), fc.constant(buffer)), { maxLength: 8 }),
        (args) => {
          packKernelArgs(args).forEach((descriptor, index) => {
            expect(descriptor.index).toBe(index);
            expect(descriptor.kind === 'buffer').toBe(args[index] === buffer);
          });
        },
      ),
    );
  });

  it('rounds any f32-representable double to Math.fround and rejects f32 overflow', () => {
    assertProperty(
      fc.property(fc.double(), (value) => {
        const overflows = Number.isFinite(value) && !Number.isFinite(Math.fround(value));
        if (overflows) {
          expect(() => packKernelArgs([{ type: 'f32', value }])).toThrow(RangeError);
        } else {
          const packed = packKernelArgs([{ type: 'f32', value }])[0] as PackedScalarArg;
          expect(Object.is(decode(packed), Math.fround(value))).toBe(true);
        }
      }),
    );
  });

  it('rejects integers outside the i32 and u32 ranges, and non-integers, with RangeError', () => {
    const outside = fc.oneof(
      arbSafeInteger(Number.MIN_SAFE_INTEGER, -(2 ** 31) - 1).map((value) => ({
        type: 'i32' as const,
        value,
      })),
      arbSafeInteger(2 ** 31, Number.MAX_SAFE_INTEGER).map((value) => ({
        type: 'i32' as const,
        value,
      })),
      arbSafeInteger(Number.MIN_SAFE_INTEGER, -1).map((value) => ({ type: 'u32' as const, value })),
      arbSafeInteger(2 ** 32, Number.MAX_SAFE_INTEGER).map((value) => ({
        type: 'u32' as const,
        value,
      })),
      fc
        .tuple(fc.constantFrom('i32' as const, 'u32' as const), fc.double())
        .filter(([, value]) => !Number.isInteger(value))
        .map(([type, value]) => ({ type, value })),
    );
    assertProperty(
      fc.property(outside, (arg) => {
        expect(() => packKernelArgs([arg])).toThrow(RangeError);
      }),
    );
  });

  it('rejects bigints outside the u64 range with RangeError', () => {
    const outside = fc.oneof(fc.bigInt({ max: -1n }), fc.bigInt({ min: 2n ** 64n }));
    assertProperty(
      fc.property(outside, (value) => {
        expect(() => packKernelArgs([{ type: 'u64', value }])).toThrow(RangeError);
      }),
    );
  });
});
