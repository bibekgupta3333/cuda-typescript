import { describe, expect, it } from 'vitest';

import {
  DisposedError,
  type KernelArg,
  type PackedScalarArg,
  packKernelArgs,
  SCALAR_TYPES,
  type ScalarArg,
} from '@cuda-typescript/core';

import { FakeBuffer } from './support/fake-backend.js';

/** Bypasses the static types to feed the helper what untyped JavaScript callers can pass. */
const untyped = (value: unknown): never => value as never;

const packOne = (arg: ScalarArg): PackedScalarArg => packKernelArgs([arg])[0] as PackedScalarArg;

describe('packKernelArgs', () => {
  it('lists every scalar type once', () => {
    expect(SCALAR_TYPES).toEqual(['i32', 'u32', 'f32', 'f64', 'u64']);
    expect(Object.isFrozen(SCALAR_TYPES)).toBe(true);
  });

  it.each<[ScalarArg, readonly number[]]>([
    [{ type: 'i32', value: -2 }, [0xfe, 0xff, 0xff, 0xff]],
    [{ type: 'i32', value: 2 ** 31 - 1 }, [0xff, 0xff, 0xff, 0x7f]],
    [{ type: 'u32', value: 0x01020304 }, [0x04, 0x03, 0x02, 0x01]],
    [{ type: 'u32', value: 2 ** 32 - 1 }, [0xff, 0xff, 0xff, 0xff]],
    [{ type: 'f32', value: 1 }, [0x00, 0x00, 0x80, 0x3f]],
    [{ type: 'f32', value: -0 }, [0x00, 0x00, 0x00, 0x80]],
    [{ type: 'f64', value: 1 }, [0, 0, 0, 0, 0, 0, 0xf0, 0x3f]],
    [{ type: 'u64', value: 0x0102030405060708n }, [8, 7, 6, 5, 4, 3, 2, 1]],
    [{ type: 'u64', value: 2n ** 64n - 1n }, [255, 255, 255, 255, 255, 255, 255, 255]],
  ])('encodes %s little-endian', (arg, expected) => {
    const packed = packOne(arg);
    expect(packed).toMatchObject({ kind: 'scalar', index: 0, type: arg.type });
    expect([...packed.bytes]).toEqual(expected);
  });

  it('rounds f32 values to the nearest f32 and keeps NaN and infinities', () => {
    const decode = (value: number): number =>
      new DataView(packOne({ type: 'f32', value }).bytes.buffer).getFloat32(0, true);
    expect(decode(0.1)).toBe(Math.fround(0.1));
    expect(decode(Number.NaN)).toBeNaN();
    expect(decode(Number.POSITIVE_INFINITY)).toBe(Number.POSITIVE_INFINITY);
    expect(decode(-3.4028235e38)).toBe(-3.4028234663852886e38);
  });

  it('passes buffers through with their index', () => {
    const buffer = new FakeBuffer(16);
    const packed = packKernelArgs([{ type: 'u32', value: 1 }, buffer]);
    expect(packed[1]).toEqual({ kind: 'buffer', index: 1, buffer });
  });

  it('returns a frozen list of frozen descriptors with fresh bytes, leaving the input alone', () => {
    const args: KernelArg[] = [{ type: 'i32', value: 7 }];
    const first = packKernelArgs(args);
    const second = packKernelArgs(args);
    expect(Object.isFrozen(first)).toBe(true);
    expect(Object.isFrozen(first[0])).toBe(true);
    expect((first[0] as PackedScalarArg).bytes).not.toBe((second[0] as PackedScalarArg).bytes);
    expect(args).toEqual([{ type: 'i32', value: 7 }]);
  });

  it('packs no arguments to an empty list', () => {
    expect(packKernelArgs([])).toEqual([]);
  });

  it('rejects a disposed buffer with DisposedError', () => {
    const buffer = new FakeBuffer(4);
    buffer.dispose();
    expect(() => packKernelArgs([buffer])).toThrow(DisposedError);
    expect(() => packKernelArgs([buffer])).toThrow('Buffer has been disposed');
  });

  it.each([
    ['null', null],
    ['undefined', undefined],
    ['a number', 1],
    ['a bigint', 1n],
    ['a string', 'u32'],
    ['a typed array', new Float32Array(1)],
  ])('rejects %s with TypeError', (_name, arg) => {
    expect(() => packKernelArgs([{ type: 'u32', value: 0 }, untyped(arg)])).toThrow(
      new TypeError('args[1] must be a Buffer or a scalar argument ({ type, value })'),
    );
  });

  it.each([
    [
      'a missing type',
      { value: 1 },
      'args[0] must be a Buffer or a scalar argument ({ type, value })',
    ],
    [
      'an unknown type',
      { type: 'i8', value: 1 },
      'args[0].type must be one of i32, u32, f32, f64, u64, got "i8"',
    ],
    [
      'a non-string type',
      { type: 32, value: 1 },
      'args[0].type must be one of i32, u32, f32, f64, u64, got 32 (number)',
    ],
    ['an inherited type name', { type: 'toString', value: 1 }, 'got "toString"'],
  ])('rejects %s with TypeError', (_name, arg, message) => {
    expect(() => packKernelArgs([untyped(arg)])).toThrow(TypeError);
    expect(() => packKernelArgs([untyped(arg)])).toThrow(message);
  });

  it.each([
    ['i32', 1n, 'args[0].value must be a number for i32, got 1 (bigint)'],
    ['u32', '1', 'args[0].value must be a number for u32, got "1"'],
    ['f32', undefined, 'args[0].value must be a number for f32, got undefined (undefined)'],
    ['f64', null, 'args[0].value must be a number for f64, got null (object)'],
    ['u64', 1, 'args[0].value must be a bigint for u64, got 1 (number)'],
  ])('rejects a %s value of the wrong JavaScript type with TypeError', (type, value, message) => {
    expect(() => packKernelArgs([untyped({ type, value })])).toThrow(new TypeError(message));
  });

  it.each<[ScalarArg, string]>([
    [
      { type: 'i32', value: 2 ** 31 },
      'an integer from -2147483648 to 2147483647 for i32, got 2147483648',
    ],
    [{ type: 'i32', value: -(2 ** 31) - 1 }, 'for i32, got -2147483649'],
    [{ type: 'i32', value: 1.5 }, 'for i32, got 1.5'],
    [{ type: 'i32', value: Number.NaN }, 'for i32, got NaN'],
    [{ type: 'u32', value: -1 }, 'an integer from 0 to 4294967295 for u32, got -1'],
    [{ type: 'u32', value: 2 ** 32 }, 'for u32, got 4294967296'],
    [{ type: 'u32', value: Number.POSITIVE_INFINITY }, 'for u32, got Infinity'],
    [{ type: 'f32', value: 1e39 }, 'a number within the f32 range'],
    [{ type: 'f32', value: -Number.MAX_VALUE }, 'a number within the f32 range'],
    [{ type: 'u64', value: -1n }, 'an integer from 0 to 18446744073709551615 for u64, got -1'],
    [{ type: 'u64', value: 2n ** 64n }, 'for u64, got 18446744073709551616'],
  ])('rejects %s out of range with RangeError', (arg, message) => {
    expect(() => packKernelArgs([arg])).toThrow(RangeError);
    expect(() => packKernelArgs([arg])).toThrow(message);
  });
});
