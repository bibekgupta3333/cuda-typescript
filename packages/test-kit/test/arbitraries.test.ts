import {
  MAX_LAUNCH_DIMENSION,
  normalizeDim3,
  normalizeLaunchConfig,
  packKernelArgs,
  SCALAR_TYPES,
} from '@cuda-typescript/core';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  arbByteSize,
  arbDim3,
  arbDimension,
  arbLaunchConfigWithin,
  arbLaunchLimits,
  arbNormalizedDim3,
  arbSafeInteger,
  arbScalarArg,
  arbScalarType,
  assertProperty,
} from '../src/index.js';

// `fc.sample` draws from a random seed unless given one. The coverage checks below
// (both ends reached, every form produced) then fail on a small share of seeds
// (about 0.5% for the ends of arbSafeInteger), so they sample from a fixed seed.
const SAMPLE_SEED = 42;

// The arbitraries must only produce values core accepts; otherwise a property
// built on them would fail for the wrong reason.
describe('arbitraries', () => {
  it('arbSafeInteger stays within its bounds and reaches both ends', () => {
    const values = fc.sample(arbSafeInteger(-3, 2 ** 40), { numRuns: 2000, seed: SAMPLE_SEED });
    expect(values.every((v) => Number.isSafeInteger(v) && v >= -3 && v <= 2 ** 40)).toBe(true);
    expect(values).toContain(-3);
    expect(values).toContain(2 ** 40);
  });

  it('arbByteSize defaults to 0 to 1 GiB and honors its options', () => {
    assertProperty(fc.property(arbByteSize(), (bytes) => bytes >= 0 && bytes <= 2 ** 30));
    assertProperty(
      fc.property(arbByteSize({ min: 4, max: 8 }), (bytes) => bytes >= 4 && bytes <= 8),
    );
  });

  it('arbDimension and arbDim3 produce dimensions normalizeDim3 accepts', () => {
    assertProperty(
      fc.property(arbDim3(), (dim) => {
        expect(normalizeDim3(dim)).toHaveLength(3);
      }),
    );
    assertProperty(fc.property(arbDim3(4), (dim) => normalizeDim3(dim).every((v) => v <= 4)));
    assertProperty(
      fc.property(arbDimension(), (value) => value >= 1 && value <= MAX_LAUNCH_DIMENSION),
    );
  });

  it('arbDim3 produces every accepted form', () => {
    const forms = new Set(
      fc
        .sample(arbDim3(), { numRuns: 500, seed: SAMPLE_SEED })
        .map((dim) => (typeof dim === 'number' ? 0 : dim.length)),
    );
    expect(forms).toEqual(new Set([0, 1, 2, 3]));
  });

  it('arbNormalizedDim3 respects each axis bound', () => {
    assertProperty(
      fc.property(arbNormalizedDim3([1, 2, 3]), ([x, y, z]) => x === 1 && y <= 2 && z <= 3),
    );
  });

  it('arbLaunchConfigWithin produces configurations that fit the limits', () => {
    assertProperty(
      fc.property(
        arbLaunchLimits().chain((limits) =>
          fc.tuple(fc.constant(limits), arbLaunchConfigWithin(limits)),
        ),
        ([limits, config]) => {
          expect(() => normalizeLaunchConfig(config, limits)).not.toThrow();
        },
      ),
    );
  });

  it('arbScalarType covers every scalar type', () => {
    expect(new Set(fc.sample(arbScalarType(), { numRuns: 200, seed: SAMPLE_SEED }))).toEqual(
      new Set(SCALAR_TYPES),
    );
  });

  it('arbScalarArg produces arguments packKernelArgs accepts, of the requested type', () => {
    assertProperty(
      fc.property(fc.array(arbScalarArg(), { maxLength: 6 }), (args) => {
        expect(packKernelArgs(args)).toHaveLength(args.length);
      }),
    );
    SCALAR_TYPES.forEach((type) => {
      assertProperty(fc.property(arbScalarArg(type), (arg) => arg.type === type));
    });
  });
});
