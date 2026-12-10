import type { ScalarType } from '../contracts/kernel.js';

/**
 * Every {@link ScalarType}, in a fixed order. Frozen.
 *
 * @experimental Draft constant (WBS 2.4).
 */
export const SCALAR_TYPES = Object.freeze(['i32', 'u32', 'f32', 'f64', 'u64'] as const);

/**
 * How one scalar type is checked and encoded. `check` returns why a value of the
 * right JavaScript type is out of range, or `undefined` if it fits.
 */
interface ScalarCodec {
  readonly byteLength: 4 | 8;
  readonly valueType: 'number' | 'bigint';
  readonly check: (value: never) => string | undefined;
  readonly write: (view: DataView, value: never) => void;
}

const integerRange =
  (min: number, max: number) =>
  (value: number): string | undefined =>
    Number.isInteger(value) && value >= min && value <= max
      ? undefined
      : `an integer from ${String(min)} to ${String(max)}`;

const U64_MAX = 2n ** 64n - 1n;

/** Largest finite f32 value, `(2 - 2^-23) * 2^127`. */
const F32_MAX = (2 - 2 ** -23) * 2 ** 127;

/**
 * The single table of scalar widths, ranges and encodings. Values are written
 * little-endian, the byte order of every GPU both backends support.
 */
const SCALAR_CODECS: Readonly<Record<ScalarType, ScalarCodec>> = {
  i32: {
    byteLength: 4,
    valueType: 'number',
    check: integerRange(-(2 ** 31), 2 ** 31 - 1),
    write: (view, value: number) => {
      view.setInt32(0, value, true);
    },
  },
  u32: {
    byteLength: 4,
    valueType: 'number',
    check: integerRange(0, 2 ** 32 - 1),
    write: (view, value: number) => {
      view.setUint32(0, value, true);
    },
  },
  f32: {
    byteLength: 4,
    valueType: 'number',
    // Rounding to f32 is expected; overflowing a finite value to Infinity is not.
    check: (value: number) =>
      Number.isFinite(value) && !Number.isFinite(Math.fround(value))
        ? `a number within the f32 range (magnitude at most ${String(F32_MAX)})`
        : undefined,
    write: (view, value: number) => {
      view.setFloat32(0, value, true);
    },
  },
  f64: {
    byteLength: 8,
    valueType: 'number',
    check: () => undefined,
    write: (view, value: number) => {
      view.setFloat64(0, value, true);
    },
  },
  u64: {
    byteLength: 8,
    valueType: 'bigint',
    check: (value: bigint) =>
      value >= 0n && value <= U64_MAX ? undefined : `an integer from 0 to ${String(U64_MAX)}`,
    write: (view, value: bigint) => {
      view.setBigUint64(0, value, true);
    },
  },
};

/** Returns the codec of `type`, or `undefined` if `type` is not a {@link ScalarType}. */
export const scalarCodec = (type: unknown): ScalarCodec | undefined =>
  typeof type === 'string' && Object.hasOwn(SCALAR_CODECS, type)
    ? SCALAR_CODECS[type as ScalarType]
    : undefined;
