import type { OpaqueHandle, Out } from '../driver/driver-types.js';

/**
 * TypeScript shapes of the NVRTC types used by {@link NvrtcApi}. They describe what
 * koffi passes across the FFI boundary; nothing here exists at run time.
 */

/** An `nvrtcResult` status code. See `NVRTC_RESULT` for names. */
export type NvrtcResult = number;

/** `nvrtcProgram`, an opaque NVRTC program handle. */
export type NvrtcProgram = OpaqueHandle<'nvrtcProgram'>;

/**
 * An in/out parameter: pass a one-element array holding the value; the binding may
 * overwrite index 0 (koffi's `_Inout_` convention). `nvrtcDestroyProgram` sets it to `null`.
 * Same shape as `Out<T>`.
 */
export type InOut<T> = Out<T>;
