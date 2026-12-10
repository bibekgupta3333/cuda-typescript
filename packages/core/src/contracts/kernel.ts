import { NativeResource } from '../lifecycle/native-resource.js';
import type { Buffer } from './buffer.js';

/**
 * A compiled kernel entry point (CUDA: `CUfunction` in its module; Metal: compute
 * pipeline state). Get one from `device.compile(program)`; never construct it directly.
 *
 * @experimental Draft contract (WBS W1); finalized in WBS 2.1.
 */
export abstract class Kernel extends NativeResource {
  /** The entry-point name the kernel was compiled from (`Program.entryPoint`). */
  public abstract readonly entryPoint: string;

  constructor() {
    super('Kernel');
  }
}

/**
 * A scalar kernel argument. The `type` picks the exact width the kernel expects;
 * `u64` takes a `bigint` because a `number` can't hold every 64-bit value.
 *
 * `packKernelArgs` checks that the value fits the type.
 *
 * @experimental Draft contract (WBS W1).
 */
export type ScalarArg =
  | { readonly type: 'i32' | 'u32' | 'f32' | 'f64'; readonly value: number }
  | { readonly type: 'u64'; readonly value: bigint };

/**
 * Scalar type names a kernel argument can have.
 *
 * @experimental Draft contract (WBS W1).
 */
export type ScalarType = ScalarArg['type'];

/**
 * One kernel argument, in the order of the kernel's parameters: a device buffer or a scalar.
 *
 * @experimental Draft contract (WBS W1).
 */
export type KernelArg = Buffer | ScalarArg;
