import type { PackedScalarArg, ScalarType } from '@cuda-typescript/core';

import { spinU32 } from '../reference/affine-u32.js';
import { FakeGpuError } from './fake-gpu-error.js';

/** A parameter of a built-in kernel: a buffer or a scalar of one type. */
export type BuiltinParam = 'buffer' | ScalarType;

/** A launch argument as a built-in kernel sees it: buffer memory, or a decoded scalar. */
export type BuiltinArg = DataView | number | bigint;

/**
 * A kernel the fake backend can run: a CPU function with a fixed signature. The fake
 * compiles a `Program` by looking its entry point up in {@link BUILTIN_KERNELS}.
 */
export interface BuiltinKernel {
  /** The parameters, in order; a launch must pass exactly these. */
  readonly params: readonly BuiltinParam[];
  /** How many iterations of simulated work one launch does; sets its simulated duration. */
  readonly workOf: (args: readonly BuiltinArg[]) => number;
  /**
   * Runs the launch. `threads` is the number of threads along x (`grid.x * block.x`);
   * the built-ins index by x only, like 1D kernels.
   *
   * @throws FakeGpuError if the launch would access memory outside a buffer.
   */
  readonly run: (threads: number, args: readonly BuiltinArg[]) => void;
}

const view = (args: readonly BuiltinArg[], index: number): DataView => {
  const arg = args[index];
  if (!(arg instanceof DataView)) throw new TypeError(`args[${String(index)}] must be a buffer`);
  return arg;
};

const scalar = (args: readonly BuiltinArg[], index: number): number => {
  const arg = args[index];
  if (typeof arg !== 'number') throw new TypeError(`args[${String(index)}] must be a number`);
  return arg;
};

const bigScalar = (args: readonly BuiltinArg[], index: number): bigint => {
  const arg = args[index];
  if (typeof arg !== 'bigint') throw new TypeError(`args[${String(index)}] must be a bigint`);
  return arg;
};

/** Fails the launch, as a real GPU would with an illegal address, if `memory` is too small. */
const requireBytes = (memory: DataView, bytes: number, kernel: string): void => {
  if (bytes > memory.byteLength) {
    throw new FakeGpuError(
      `${kernel} accessed ${String(bytes)} bytes of a ${String(memory.byteLength)}-byte buffer`,
      { code: 'FAKE_ILLEGAL_ADDRESS', api: kernel },
    );
  }
};

const noWork = (): number => 0;

const vectorAdd: BuiltinKernel = {
  params: ['buffer', 'buffer', 'buffer', 'u32'],
  workOf: noWork,
  run: (threads, args) => {
    const [a, b, c] = [view(args, 0), view(args, 1), view(args, 2)];
    const count = Math.min(scalar(args, 3), threads);
    [a, b, c].forEach((memory) => {
      requireBytes(memory, count * 4, 'vectorAdd');
    });
    for (let i = 0; i < count; i += 1) {
      c.setFloat32(i * 4, a.getFloat32(i * 4, true) + b.getFloat32(i * 4, true), true);
    }
  },
};

const affine: BuiltinKernel = {
  params: ['buffer', 'u32', 'u32'],
  workOf: noWork,
  run: (_threads, args) => {
    const x = view(args, 0);
    requireBytes(x, 4, 'affine');
    x.setUint32(0, Math.imul(x.getUint32(0, true), scalar(args, 1)) + scalar(args, 2), true);
  },
};

const spin: BuiltinKernel = {
  params: ['buffer', 'u32'],
  workOf: (args) => scalar(args, 1),
  run: (_threads, args) => {
    const x = view(args, 0);
    requireBytes(x, 4, 'spin');
    x.setUint32(0, spinU32(x.getUint32(0, true), scalar(args, 1)), true);
  },
};

const echoScalars: BuiltinKernel = {
  params: ['buffer', 'i32', 'u32', 'f32', 'u64'],
  workOf: noWork,
  run: (_threads, args) => {
    const out = view(args, 0);
    requireBytes(out, 20, 'echoScalars');
    out.setInt32(0, scalar(args, 1), true);
    out.setUint32(4, scalar(args, 2), true);
    out.setFloat32(8, scalar(args, 3), true);
    out.setBigUint64(12, bigScalar(args, 4), true);
  },
};

/**
 * The kernels the fake backend runs, keyed by entry point. They match the kernels of
 * the shared suite's programs (`SUITE_PROGRAMS`), which every real backend compiles
 * from CUDA C++ or MSL source. A `Map`, so names like `toString` are not kernels.
 */
export const BUILTIN_KERNELS: ReadonlyMap<string, BuiltinKernel> = new Map(
  Object.entries({ vectorAdd, affine, spin, echoScalars }),
);

/** Decodes a packed scalar from its little-endian bytes, as the kernel would read it. */
export const decodeScalar = (arg: PackedScalarArg): number | bigint => {
  const bytes = new DataView(arg.bytes.buffer, arg.bytes.byteOffset, arg.bytes.byteLength);
  switch (arg.type) {
    case 'i32':
      return bytes.getInt32(0, true);
    case 'u32':
      return bytes.getUint32(0, true);
    case 'f32':
      return bytes.getFloat32(0, true);
    case 'f64':
      return bytes.getFloat64(0, true);
    case 'u64':
      return bytes.getBigUint64(0, true);
  }
};
