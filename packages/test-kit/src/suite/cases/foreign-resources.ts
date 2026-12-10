// Resources no backend created, for the cases that check a backend rejects them.
import { Buffer, Kernel } from '@cuda-typescript/core';

/** A buffer of no backend. Its copies reject; nothing native to release. */
export class ForeignBuffer extends Buffer {
  public readonly byteLength = 4;

  public write(): Promise<void> {
    return Promise.reject(new Error('ForeignBuffer has no memory'));
  }

  public read<T extends ArrayBufferView>(): Promise<T> {
    return Promise.reject(new Error('ForeignBuffer has no memory'));
  }

  protected releaseNative(): void {
    // Nothing native.
  }
}

/** A kernel of no backend. Nothing native to release. */
export class ForeignKernel extends Kernel {
  public readonly entryPoint = 'affine';

  protected releaseNative(): void {
    // Nothing native.
  }
}
