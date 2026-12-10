import { NativeResource } from '../lifecycle/native-resource.js';
import type { Stream } from './stream.js';
import type { WaitOptions } from './wait-options.js';

/**
 * Options for {@link Buffer.write} and {@link Buffer.read}.
 *
 * @experimental Draft contract (WBS W1).
 */
export interface CopyOptions extends WaitOptions {
  /** Orders the copy on this stream. Without it the backend uses its default ordering. */
  readonly stream?: Stream;
}

/**
 * Device memory. Get one from `device.allocate(bytes)`; never construct it directly.
 *
 * @experimental Draft contract (WBS W1); finalized in WBS 2.1.
 */
export abstract class Buffer extends NativeResource {
  /** Size of the allocation, in bytes. */
  public abstract readonly byteLength: number;

  constructor() {
    super('Buffer');
  }

  /**
   * Copies `src` into the start of the buffer. Resolves when the copy has completed.
   *
   * Never throws synchronously. Rejects with {@link DisposedError} if the buffer has
   * been disposed, with `RangeError` if `src.byteLength` is larger than
   * {@link Buffer.byteLength}, and with a {@link GpuError} subclass if the copy fails.
   */
  public abstract write(src: ArrayBufferView, options?: CopyOptions): Promise<void>;

  /**
   * Copies the start of the buffer into `dst` and resolves with `dst`.
   *
   * Never throws synchronously. Rejects with {@link DisposedError} if the buffer has
   * been disposed, with `RangeError` if `dst.byteLength` is larger than
   * {@link Buffer.byteLength}, and with a {@link GpuError} subclass if the copy fails.
   */
  public abstract read<T extends ArrayBufferView>(dst: T, options?: CopyOptions): Promise<T>;
}
