import { Kernel } from '@cuda-typescript/core';

import type { RetainedHandle } from '../runtime/retained-handle.js';

/**
 * A Metal compute pipeline state for one entry point. Created by `MetalDevice.compile`.
 */
export class MetalKernel extends Kernel {
  public readonly entryPoint: string;
  /** Most threads one threadgroup (block) may have for this pipeline. */
  public readonly maxTotalThreadsPerThreadgroup: number;
  readonly #pipeline: RetainedHandle;

  constructor(pipeline: RetainedHandle, entryPoint: string, maxTotalThreadsPerThreadgroup: number) {
    super();
    this.#pipeline = pipeline;
    this.entryPoint = entryPoint;
    this.maxTotalThreadsPerThreadgroup = maxTotalThreadsPerThreadgroup;
  }

  /**
   * The pipeline handle, for the stream that encodes this kernel.
   *
   * @throws {@link DisposedError} if the kernel has been disposed.
   */
  public pipelineHandle(): RetainedHandle {
    this.assertNotDisposed();
    return this.#pipeline;
  }

  protected releaseNative(): void {
    this.#pipeline.release();
  }
}
