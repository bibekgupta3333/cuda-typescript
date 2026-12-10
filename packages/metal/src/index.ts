/**
 * @cuda-typescript/metal
 *
 * Metal (Apple Silicon) backend for @cuda-typescript/core: devices, shared-storage
 * buffers, MSL kernels compiled at runtime, and streams, through an Objective-C++
 * N-API addon. Walking skeleton (WBS W2): only what vectorAdd needs.
 */
export const PACKAGE_NAME = '@cuda-typescript/metal';

export { MetalError, type MetalErrorOptions } from './errors/metal-error.js';
export { MetalBackend, type MetalBackendOptions } from './metal-backend.js';
export {
  COMMAND_BUFFER_ERROR,
  COMMAND_BUFFER_STATUS,
  type CompiledPipeline,
  type CompletionRecord,
  type DeviceLimits,
  type MetalNative,
  NATIVE_ERROR_CODES,
  type NativeHandle,
  type NativeKernelArg,
  type NativeSize,
} from './native/metal-native-api.js';
