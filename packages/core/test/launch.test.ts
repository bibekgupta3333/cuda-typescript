import { describe, expect, it } from 'vitest';

import {
  type Dim3,
  type LaunchConfig,
  type LaunchLimits,
  MAX_LAUNCH_DIMENSION,
  MAX_SHARED_MEMORY_BYTES,
  normalizeDim3,
  normalizeLaunchConfig,
} from '@cuda-typescript/core';

/** Bypasses the static types to feed the helpers what untyped JavaScript callers can pass. */
const untyped = (value: unknown): never => value as never;

describe('normalizeDim3', () => {
  it.each<[Dim3, readonly number[]]>([
    [7, [7, 1, 1]],
    [[7], [7, 1, 1]],
    [
      [7, 2],
      [7, 2, 1],
    ],
    [
      [7, 2, 3],
      [7, 2, 3],
    ],
  ])('normalizes %j to %j', (dim, expected) => {
    expect(normalizeDim3(dim)).toEqual(expected);
  });

  it('returns a frozen tuple and leaves the input alone', () => {
    const input: [number, number] = [4, 5];
    const result = normalizeDim3(input);
    expect(Object.isFrozen(result)).toBe(true);
    expect(input).toEqual([4, 5]);
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -0.5])(
    'rejects the dimension %d with RangeError',
    (value) => {
      expect(() => normalizeDim3(value)).toThrow(RangeError);
      expect(() => normalizeDim3(value)).toThrow('dim.x must be a positive integer');
    },
  );

  it('accepts MAX_LAUNCH_DIMENSION (2^32 - 1)', () => {
    expect(MAX_LAUNCH_DIMENSION).toBe(2 ** 32 - 1);
    expect(normalizeDim3([1, 1, MAX_LAUNCH_DIMENSION])).toEqual([1, 1, MAX_LAUNCH_DIMENSION]);
  });

  it.each([2 ** 32, 2 ** 53, 2 ** 60])('rejects the dimension %d above 2^32 - 1', (value) => {
    expect(() => normalizeDim3([1, value], 'grid')).toThrow(
      `grid.y must be at most 4294967295, got ${String(value)}`,
    );
    expect(() => normalizeDim3(value)).toThrow(RangeError);
  });

  it('rejects a bad y or z with RangeError naming the axis', () => {
    expect(() => normalizeDim3([1, 0], 'grid')).toThrow('grid.y must be a positive integer');
    expect(() => normalizeDim3([1, 1, -2], 'grid')).toThrow('grid.z must be a positive integer');
  });

  it.each([
    ['an empty array', []],
    ['four dimensions', [1, 1, 1, 1]],
    ['an object', { x: 1 }],
    ['a string', '8'],
    ['null', null],
  ])('rejects %s with TypeError', (_name, dim) => {
    expect(() => normalizeDim3(untyped(dim))).toThrow(TypeError);
  });

  it('rejects a non-number dimension with TypeError naming the axis', () => {
    expect(() => normalizeDim3(untyped([1, '2']), 'block')).toThrow('block.y must be a number');
  });

  it('names the value "dim" by default', () => {
    expect(() => normalizeDim3(0)).toThrow('dim.x must be a positive integer, got 0');
  });
});

describe('normalizeLaunchConfig', () => {
  it('fills in dimensions and zero shared memory', () => {
    expect(normalizeLaunchConfig({ grid: 4, block: [256] })).toEqual({
      grid: [4, 1, 1],
      block: [256, 1, 1],
      sharedMemoryBytes: 0,
    });
  });

  it('keeps sharedMemoryBytes and freezes the result', () => {
    const config = normalizeLaunchConfig({ grid: [2, 2], block: 32, sharedMemoryBytes: 1024 });
    expect(config.sharedMemoryBytes).toBe(1024);
    expect(Object.isFrozen(config)).toBe(true);
  });

  it('labels errors with grid or block', () => {
    expect(() => normalizeLaunchConfig({ grid: 0, block: 1 })).toThrow('grid.x');
    expect(() => normalizeLaunchConfig({ grid: 1, block: [1, 0] })).toThrow('block.y');
  });

  it.each([-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 32])(
    'rejects sharedMemoryBytes %d with RangeError',
    (bytes) => {
      expect(() => normalizeLaunchConfig({ grid: 1, block: 1, sharedMemoryBytes: bytes })).toThrow(
        `sharedMemoryBytes must be an integer from 0 to 4294967295, got ${String(bytes)}`,
      );
    },
  );

  it('accepts sharedMemoryBytes up to MAX_SHARED_MEMORY_BYTES (2^32 - 1)', () => {
    expect(MAX_SHARED_MEMORY_BYTES).toBe(2 ** 32 - 1);
    const config = { grid: 1, block: 1, sharedMemoryBytes: MAX_SHARED_MEMORY_BYTES };
    expect(normalizeLaunchConfig(config).sharedMemoryBytes).toBe(MAX_SHARED_MEMORY_BYTES);
  });

  it.each([
    ['a string', '64'],
    ['a bigint', 64n],
    ['null', null],
  ])('rejects sharedMemoryBytes as %s with TypeError', (_name, bytes) => {
    expect(() =>
      normalizeLaunchConfig({ grid: 1, block: 1, sharedMemoryBytes: untyped(bytes) }),
    ).toThrow(new TypeError('sharedMemoryBytes must be a number'));
  });

  it('rejects a missing grid or block with TypeError', () => {
    expect(() => normalizeLaunchConfig(untyped({ block: 1 }))).toThrow(TypeError);
    expect(() => normalizeLaunchConfig(untyped({ grid: 1 }))).toThrow(
      'block must be a number or an array of 1 to 3 numbers',
    );
  });
});

describe('normalizeLaunchConfig with limits', () => {
  const limits: LaunchLimits = {
    maxThreadsPerBlock: 1024,
    maxBlockDim: [1024, 512, 64],
    maxGridDim: [2 ** 31 - 1, 65535, 65535],
    maxSharedMemoryBytes: 48 * 1024,
  };

  it('accepts a configuration exactly at every limit', () => {
    const config = {
      grid: [2 ** 31 - 1, 65535, 65535] as const,
      block: [16, 1, 64] as const,
      sharedMemoryBytes: 48 * 1024,
    };
    expect(normalizeLaunchConfig(config, limits)).toEqual(normalizeLaunchConfig(config));
    expect(normalizeLaunchConfig({ grid: 1, block: 1024 }, limits).block).toEqual([1024, 1, 1]);
  });

  it.each<[string, LaunchConfig, string]>([
    [
      'block.x',
      { grid: 1, block: 1025 },
      'block.x is 1025, above the limit of 1024 (maxBlockDim.x)',
    ],
    [
      'block.y',
      { grid: 1, block: [1, 513] },
      'block.y is 513, above the limit of 512 (maxBlockDim.y)',
    ],
    [
      'block.z',
      { grid: 1, block: [1, 1, 65] },
      'block.z is 65, above the limit of 64 (maxBlockDim.z)',
    ],
    [
      'threads per block',
      { grid: 1, block: [64, 32] },
      'block has 2048 threads (64 x 32 x 1), above the limit of 1024 (maxThreadsPerBlock)',
    ],
    [
      'grid.x',
      { grid: 2 ** 31, block: 1 },
      'grid.x is 2147483648, above the limit of 2147483647 (maxGridDim.x)',
    ],
    [
      'grid.y',
      { grid: [1, 65536], block: 1 },
      'grid.y is 65536, above the limit of 65535 (maxGridDim.y)',
    ],
    [
      'grid.z',
      { grid: [1, 1, 65536], block: 1 },
      'grid.z is 65536, above the limit of 65535 (maxGridDim.z)',
    ],
    [
      'shared memory',
      { grid: 1, block: 1, sharedMemoryBytes: 48 * 1024 + 1 },
      'sharedMemoryBytes is 49153, above the limit of 49152 (maxSharedMemoryBytes)',
    ],
  ])('rejects %s above its limit with RangeError', (_name, config, message) => {
    expect(() => normalizeLaunchConfig(config, limits)).toThrow(new RangeError(message));
    expect(() => normalizeLaunchConfig(config)).not.toThrow();
  });

  it('checks the shape before the limits', () => {
    expect(() => normalizeLaunchConfig({ grid: 0, block: 4096 }, limits)).toThrow(
      'grid.x must be a positive integer',
    );
  });
});
