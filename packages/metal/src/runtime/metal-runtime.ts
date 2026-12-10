import type { MetalNative, NativeHandle } from '../native/metal-native-api.js';
import { CompletionDispatcher } from './completion-dispatcher.js';
import { RetainedHandle } from './retained-handle.js';

/** Most command buffers in flight per stream; sizes the queue and the JS back-pressure. */
export const MAX_COMMAND_BUFFERS_IN_FLIGHT = 64;

/**
 * The addon plus its completion dispatcher: what every Metal resource shares. One per
 * loaded addon, because the addon accepts one `init` per environment.
 */
export class MetalRuntime {
  public readonly native: MetalNative;
  public readonly dispatcher: CompletionDispatcher;

  /** @throws the native error if `init` fails. */
  constructor(native: MetalNative, dispatcher = new CompletionDispatcher(native)) {
    this.native = native;
    this.dispatcher = dispatcher;
    native.init(dispatcher.receive);
  }

  /**
   * Wraps a fresh native handle so it is released through this runtime.
   *
   * @param kind - The contract name of the owning resource, for warnings (for example `Buffer`).
   */
  public retain(handle: NativeHandle, kind: string): RetainedHandle {
    return new RetainedHandle(handle, kind, (value) => {
      this.native.release(value);
    });
  }
}
