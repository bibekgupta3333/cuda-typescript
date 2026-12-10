import { describe, expect, it } from 'vitest';

import { type Dim3, normalizeDim3, normalizeLaunchConfig } from '@cuda-typescript/core';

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

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53])(
    'rejects the dimension %d with RangeError',
    (value) => {
      expect(() => normalizeDim3(value)).toThrow(RangeError);
    },
  );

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

  it.each([-1, 1.5, Number.NaN])('rejects sharedMemoryBytes %d with RangeError', (bytes) => {
    expect(() => normalizeLaunchConfig({ grid: 1, block: 1, sharedMemoryBytes: bytes })).toThrow(
      RangeError,
    );
  });

  it('rejects a non-number sharedMemoryBytes with TypeError', () => {
    expect(() =>
      normalizeLaunchConfig({ grid: 1, block: 1, sharedMemoryBytes: untyped('64') }),
    ).toThrow(TypeError);
  });
});
