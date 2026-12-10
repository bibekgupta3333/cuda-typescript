/**
 * Flag values the backend passes to the Driver API, from the CUDA Driver API
 * reference (`CUevent_flags`, `CUevent_wait_flags`, `CUstream_flags`,
 * `CU_MEMHOSTALLOC_*`), stable across CUDA 12 and 13. A hand-kept stopgap: WBS 8.2
 * generates every enum from `cuda.h`.
 */
export const DRIVER_FLAGS = Object.freeze({
  /** `cuEventCreate`: default event. */
  CU_EVENT_DEFAULT: 0x0,
  /** `cuEventCreate`: `cuEventSynchronize` sleeps instead of spinning (ADR 0009 option B). */
  CU_EVENT_BLOCKING_SYNC: 0x1,
  /** `cuEventCreate`: no timing data; cheapest for completion events (ADR 0009). */
  CU_EVENT_DISABLE_TIMING: 0x2,
  /** `cuStreamWaitEvent`: default wait. */
  CU_EVENT_WAIT_DEFAULT: 0x0,
  /** `cuStreamCreate`: default stream behavior. */
  CU_STREAM_DEFAULT: 0x0,
  /** `cuStreamCreate`: no implicit synchronization with the legacy NULL stream. */
  CU_STREAM_NON_BLOCKING: 0x1,
  /** `cuMemHostAlloc`: pinned memory usable from every context (WBS 3.8). */
  CU_MEMHOSTALLOC_PORTABLE: 0x1,
} as const);
