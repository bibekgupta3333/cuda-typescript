import { NativeResource } from '../lifecycle/native-resource.js';
import type { Buffer } from './buffer.js';
import type { Kernel } from './kernel.js';
import type { Program } from './program.js';
import type { Stream } from './stream.js';
import type { WaitOptions } from './wait-options.js';

/**
 * One GPU (CUDA: `CUdevice` with its primary context; Metal: `MTLDevice`). Get one
 * from `backend.device(ordinal)` or `backend.devices()`; never construct it directly.
 *
 * Draft: only what vectorAdd needs. `info`, `capabilities`, `state` and `reset()`
 * come in WBS 2.1 and 2.10.
 *
 * @experimental Draft contract (WBS W1); finalized in WBS 2.1.
 */
export abstract class Device extends NativeResource {
  constructor() {
    super('Device');
  }

  /**
   * Creates a stream on this device.
   *
   * @throws {@link DisposedError} if the device has been disposed.
   */
  public abstract createStream(): Stream;

  /**
   * Allocates device memory. Its contents are undefined until written.
   *
   * @param bytes - Size in bytes; a positive safe integer.
   * @throws {@link DisposedError} if the device has been disposed.
   * @throws RangeError if `bytes` is not a positive safe integer.
   * @throws {@link GpuError} subclass if the allocation fails (for example, out of memory).
   */
  public abstract allocate(bytes: number): Buffer;

  /**
   * Compiles `program` for this device. Never blocks the event loop.
   *
   * Never throws synchronously. Rejects with {@link DisposedError} if the device has
   * been disposed, with {@link UnsupportedKernelLanguageError} if the program has no source
   * in the backend's kernel language, and with {@link CompileError} (carrying the
   * compiler log) if compilation fails.
   */
  public abstract compile(program: Program, options?: WaitOptions): Promise<Kernel>;
}
