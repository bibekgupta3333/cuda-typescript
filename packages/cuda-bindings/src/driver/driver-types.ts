/**
 * TypeScript shapes of the CUDA Driver API types used by {@link CudaDriverApi}.
 * They describe what koffi passes across the FFI boundary; nothing here exists at run time.
 */

/** A `CUresult` status code. See `CU_RESULT` for names. */
export type CUresult = number;

/** A device ordinal handle (`CUdevice`, a C `int`). */
export type CUdevice = number;

/**
 * A device address (`CUdeviceptr`, 64-bit). koffi returns a `number` when the value
 * fits in a double exactly and a `bigint` otherwise; both are accepted as input.
 */
export type CUdeviceptr = number | bigint;

/**
 * An opaque native pointer. At run time it is a `bigint` (the address, as koffi 3.5
 * returns pointers); a NULL pointer is `null`, so nullable parameters say `| null`. The
 * brand is type-only and keeps handles of different kinds from being mixed up.
 */
export type OpaqueHandle<Kind extends string> = bigint & { readonly __cudaHandle: Kind };

/** `CUcontext`. */
export type CUcontext = OpaqueHandle<'CUcontext'>;
/** `CUmodule`. */
export type CUmodule = OpaqueHandle<'CUmodule'>;
/** `CUfunction`. */
export type CUfunction = OpaqueHandle<'CUfunction'>;
/** `CUstream`. `null` is the legacy default stream. */
export type CUstream = OpaqueHandle<'CUstream'>;
/** `CUevent`. */
export type CUevent = OpaqueHandle<'CUevent'>;
/**
 * Page-locked host memory from `cuMemHostAlloc`. Async copies take only this type, so
 * pageable JS memory can't reach them (ADR 0009: pageable copies can block the host).
 */
export type HostPointer = OpaqueHandle<'HostPointer'>;
/** Any other `void *`, for example packed kernel parameters or host-function user data. */
export type NativePointer = OpaqueHandle<'NativePointer'>;
/** A `CUhostFn` function pointer, as returned by `koffi.register` for the `CUhostFn` prototype. */
export type HostFunctionPointer = OpaqueHandle<'CUhostFn'>;

/**
 * An output parameter: pass `[null]` and the binding writes the value to index 0
 * (koffi's `_Out_` convention). koffi writes only into an existing slot, so an empty
 * array stays empty. Read the value only after the call succeeded.
 */
export type Out<T> = [T | null];
