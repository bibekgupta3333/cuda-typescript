import type { LaunchConfig } from '../launch/launch-config.js';
import { NativeResource } from '../lifecycle/native-resource.js';
import type { Kernel, KernelArg } from './kernel.js';
import type { WaitOptions } from './wait-options.js';

/**
 * An ordered queue of GPU work (CUDA: `CUstream`; Metal: command queue). Get one from
 * `device.createStream()`; never construct it directly.
 *
 * Draft: only what vectorAdd needs. Events (`record()`) come in WBS 2.1.
 *
 * @experimental Draft contract (WBS W1); finalized in WBS 2.1.
 */
export abstract class Stream extends NativeResource {
  constructor() {
    super('Stream');
  }

  /**
   * Enqueues a kernel launch and returns without waiting for it. Backends validate
   * `config` with `normalizeLaunchConfig` against the device and kernel limits, and
   * `args` with `packKernelArgs`.
   *
   * @param args - Kernel arguments in the order of the kernel's parameters.
   * @throws {@link DisposedError} if the stream, the kernel or a buffer argument has been disposed.
   * @throws TypeError or RangeError if `config` is invalid or exceeds a limit, or an
   *   argument is invalid or out of range for its type.
   * @throws {@link LaunchError} if the backend rejects the launch.
   */
  public abstract launch(kernel: Kernel, config: LaunchConfig, ...args: KernelArg[]): void;

  /**
   * Resolves when all work enqueued so far has completed. Never blocks the event loop.
   *
   * Never throws synchronously. Rejects with {@link DisposedError} if the stream has
   * been disposed, and with a {@link GpuError} subclass if the work failed.
   */
  public abstract synchronize(options?: WaitOptions): Promise<void>;
}
