import type { Backend, Device } from '@cuda-typescript/core';
import { MetalBackend } from '@cuda-typescript/metal';

import { verifyVectorAdd } from './verify-vector-add.ts';
import { VECTOR_ADD } from './vector-add-program.ts';

/** Options for {@link main}. Every field has a default. */
export interface VectorAddOptions {
  /** The backend to run on. Defaults to a new `MetalBackend` (WBS 5.1 adds selection). */
  readonly backend?: Backend;
  /** Number of `f32` elements per vector; an integer in `[1, 2^32 - 1]`. Defaults to 2^20. */
  readonly elements?: number;
  /** Threads per block (threadgroup): a positive integer within the device limit. Defaults to 256. */
  readonly blockSize?: number;
}

/** What {@link main} computed. Returned only once `c` has been verified. */
export interface VectorAddResult {
  /** `Backend.name` of the backend that ran the kernel. */
  readonly backend: string;
  readonly elements: number;
  readonly a: Float32Array;
  readonly b: Float32Array;
  /** The GPU result, equal to `a[i] + b[i]` rounded to `f32` for every `i`. */
  readonly c: Float32Array;
}

const DEFAULT_ELEMENTS = 1 << 20;
const DEFAULT_BLOCK_SIZE = 256;
const MAX_U32 = 0xffff_ffff;

/** @throws RangeError unless `value` is an integer in `[1, 2^32 - 1]`. */
const requireCount = (name: string, value: number): void => {
  if (!Number.isInteger(value) || value < 1 || value > MAX_U32) {
    throw new RangeError(`${name} must be an integer in [1, 2^32 - 1], got ${String(value)}`);
  }
};

/** Deterministic inputs with fractional parts, so the sums exercise f32 rounding. */
const inputs = (elements: number): { readonly a: Float32Array; readonly b: Float32Array } => ({
  a: Float32Array.from({ length: elements }, (_, i) => (i % 1000) * 0.37 - 185),
  b: Float32Array.from({ length: elements }, (_, i) => ((i * 7) % 1013) * 0.11 - 55),
});

/**
 * Adds two `f32` vectors on the GPU, reads the sum back and verifies it against the CPU.
 *
 * Resolves only with a verified result. Rejects with `BackendUnavailableError` (and its
 * reason) when the backend can't run on this host, with a `GpuError` subclass if the GPU
 * work fails, with a `RangeError` if `elements` or `blockSize` is out of range, and with
 * an `Error` if the result differs from the CPU.
 *
 * A backend passed in stays usable: `main()` disposes the device only when it created
 * the backend itself.
 */
export const main = async (options: VectorAddOptions = {}): Promise<VectorAddResult> => {
  const backend = options.backend ?? new MetalBackend();
  const elements = options.elements ?? DEFAULT_ELEMENTS;
  const blockSize = options.blockSize ?? DEFAULT_BLOCK_SIZE;
  requireCount('elements', elements);
  // The upper bound for blockSize is the device and kernel limit, checked by the launch.
  requireCount('blockSize', blockSize);

  const device = backend.device(0);
  try {
    const { a, b } = inputs(elements);
    const c = await addOnDevice(device, a, b, blockSize);
    verifyVectorAdd(a, b, c);
    return { backend: backend.name, elements, a, b, c };
  } finally {
    // The backend caches its devices; dispose one only if nothing else can reach it.
    if (options.backend === undefined) device.dispose();
  }
};

/** Runs the kernel on `device` and returns the sum read back from the GPU. */
const addOnDevice = async (
  device: Device,
  a: Float32Array,
  b: Float32Array,
  blockSize: number,
): Promise<Float32Array> => {
  const elements = a.length;
  using kernel = await device.compile(VECTOR_ADD);
  using stream = device.createStream();
  using bufferA = device.allocate(a.byteLength);
  using bufferB = device.allocate(b.byteLength);
  using bufferC = device.allocate(a.byteLength);

  // A launch does not wait for pending writes to its buffers: await them first.
  await Promise.all([bufferA.write(a), bufferB.write(b)]);
  stream.launch(
    kernel,
    // The launch checks blockSize against the device and kernel limits.
    { grid: Math.ceil(elements / blockSize), block: blockSize },
    bufferA,
    bufferB,
    bufferC,
    { type: 'u32', value: elements },
  );
  // A read waits for the launch, but only synchronize() reports a launch failure.
  await stream.synchronize();
  // `return await`: the `using` declarations above dispose when this function returns.
  return await bufferC.read(new Float32Array(elements));
};
