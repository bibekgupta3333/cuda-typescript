import { Buffer } from '../contracts/buffer.js';
import type { KernelArg, ScalarType } from '../contracts/kernel.js';
import { DisposedError } from '../errors/disposed-error.js';
import { SCALAR_TYPES, scalarCodec } from './scalar-types.js';

/**
 * A buffer argument, ready for the backend (CUDA: its device pointer; Metal: `setBuffer`).
 *
 * @experimental Draft contract (WBS 2.4).
 */
export interface PackedBufferArg {
  readonly kind: 'buffer';
  /** Position in the kernel's parameter list. */
  readonly index: number;
  readonly buffer: Buffer;
}

/**
 * A scalar argument encoded to the exact bytes the kernel parameter holds,
 * little-endian (CUDA: a pointer to `bytes` in `kernelParams`; Metal: `setBytes`).
 *
 * @experimental Draft contract (WBS 2.4).
 */
export interface PackedScalarArg {
  readonly kind: 'scalar';
  /** Position in the kernel's parameter list. */
  readonly index: number;
  readonly type: ScalarType;
  /** The encoded value: 4 bytes for `i32`, `u32` and `f32`, 8 for `f64` and `u64`. A fresh copy per call. */
  readonly bytes: Uint8Array<ArrayBuffer>;
}

/**
 * One kernel argument after {@link packKernelArgs}.
 *
 * @experimental Draft contract (WBS 2.4).
 */
export type PackedKernelArg = PackedBufferArg | PackedScalarArg;

/**
 * Validates kernel arguments and encodes them into a descriptor list that each
 * backend maps to its launch call, so argument rules live once in core. Pure: the
 * arguments are not modified; the list and each descriptor are frozen.
 *
 * `f32` values are rounded to the nearest `f32` (like `Float32Array`); `NaN` and
 * infinities pass through.
 *
 * @param args - Kernel arguments, in the order of the kernel's parameters.
 * @throws TypeError if an argument is neither a {@link Buffer} nor a scalar argument,
 *   its `type` is not a {@link ScalarType}, or its `value` has the wrong JavaScript
 *   type (`u64` takes a `bigint`, the others a `number`).
 * @throws RangeError if a scalar value doesn't fit its type: `i32`, `u32` and `u64`
 *   take integers in their range, and `f32` rejects finite values that overflow it.
 * @throws {@link DisposedError} if a buffer argument has been disposed.
 * @experimental Draft helper (WBS 2.4).
 */
export const packKernelArgs = (args: readonly KernelArg[]): readonly PackedKernelArg[] =>
  Object.freeze(args.map((arg: unknown, index) => packArg(arg, index)));

const packArg = (arg: unknown, index: number): PackedKernelArg => {
  const label = `args[${String(index)}]`;
  if (arg instanceof Buffer) {
    if (arg.disposed) throw new DisposedError('Buffer');
    return Object.freeze({ kind: 'buffer', index, buffer: arg });
  }
  if (typeof arg !== 'object' || arg === null || !('type' in arg)) {
    throw new TypeError(`${label} must be a Buffer or a scalar argument ({ type, value })`);
  }
  const { type, value } = arg as { readonly type?: unknown; readonly value?: unknown };
  const codec = scalarCodec(type);
  if (codec === undefined) {
    throw new TypeError(
      `${label}.type must be one of ${SCALAR_TYPES.join(', ')}, got ${describe(type)}`,
    );
  }
  const scalarType = type as ScalarType;
  if (typeof value !== codec.valueType) {
    throw new TypeError(
      `${label}.value must be a ${codec.valueType} for ${scalarType}, got ${describe(value)}`,
    );
  }
  const problem = codec.check(value as never);
  if (problem !== undefined) {
    throw new RangeError(
      `${label}.value must be ${problem} for ${scalarType}, got ${describe(value)}`,
    );
  }
  const bytes = new Uint8Array(codec.byteLength);
  codec.write(new DataView(bytes.buffer), value as never);
  return Object.freeze({ kind: 'scalar', index, type: scalarType, bytes });
};

const describe = (value: unknown): string =>
  typeof value === 'string' ? JSON.stringify(value) : `${String(value)} (${typeof value})`;
