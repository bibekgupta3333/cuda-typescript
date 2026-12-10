# 0009. CUDA asynchronous execution, completion and failure model

- Status: Proposed (pending spike S1)
- Date: 2026-12-09

When accepted, this ADR restates the complete asynchronous policy and
supersedes **ADR 0008** in full. It also supersedes **ADR 0003** for one point
only: how blocking CUDA calls are handled. ADR 0003's choice of koffi FFI with
runtime loading stands. The ADR index records that as "Partially superseded".

## Context

The plan in ADRs 0003 and 0008 was to run blocking CUDA calls through koffi's
async calls on worker threads. Reviewing the CUDA Driver API, koffi and Apple
documentation (2026-12-09) showed problems with that plan, and with the first
draft of this ADR:

1. **Context per thread.** A context is current per thread (`cuCtxSetCurrent`).
   - Calls on an explicit, non-NULL stream take their context from the stream.
     `cuLaunchKernel` does; `cuStreamGetCtx` returns the stream's context.
   - Calls without a stream need the calling thread's current context:
     `cuMemAlloc`, synchronous `cuMemcpy*`, `cuModuleLoadData`,
     `cuCtxSynchronize`, `cuMemHostAlloc`, and anything on the NULL stream.
   - koffi's worker pool is shared, so a separate `cuCtxSetCurrent` call isn't
     guaranteed to land on the same worker. Long waits also tie up pool threads.
     This is probably libuv's pool of 4 threads, shared with fs, dns and crypto;
     not verified.
2. **Host functions are not called when the context has an error.** The
   `cuLaunchHostFunc` docs say: "in contrast to cuStreamAddCallback, the
   function will not be called in the event of an error in the CUDA context."
   After a sticky error such as an illegal address, a Promise resolved only by
   the host function would never settle.
3. **Host functions must not block on JS.**
   - CUDA: host functions block work added after them, may be serialized, and
     must not wait on outstanding CUDA work.
   - koffi: JS callbacks called from another thread are queued to the JS thread,
     and the docs warn of deadlocks if the event loop can't run. The calling
     thread probably waits; not verified.
   - Together: a busy event loop stalls the stream, and any blocking CUDA call on
     the main thread can deadlock.
4. **Pageable copies are not truly async.** For pageable host memory, which
   includes every JS `ArrayBuffer`, `cuMemcpy*Async` "might be synchronous with
   respect to host", so `buffer.read()` could block the event loop for the length
   of a running kernel.
5. **koffi callback slots are limited** (8192 at a time) and leak if not
   unregistered. Registering one per wait caps concurrency and invites
   use-after-free.

Sources:

- https://docs.nvidia.com/cuda/cuda-driver-api/group__CUDA__EXEC.html
- https://docs.nvidia.com/cuda/cuda-driver-api/group__CUDA__STREAM.html
- https://docs.nvidia.com/cuda/cuda-driver-api/api-sync-behavior.html
- https://koffi.dev/callbacks
- https://koffi.dev/load

## Decision (proposed)

**Async policy (both backends; restates ADR 0008):**

- Anything that waits on the GPU returns a Promise. Waits accept an
  `AbortSignal` and a timeout (WBS 2.9).
- The event loop never blocks.
- Enqueue-only operations stay synchronous.
- JS callbacks run on the JS thread and must not throw.
- Native-side callbacks (CUDA host functions, Metal completion handlers) only
  post a non-blocking notification and return at once.

**CUDA mechanism:**

- **Enqueue from the calling thread.** Make the device's primary context current
  at every public entry point; it's cheap, and it makes `worker_threads` work
  (WBS 3.10). Launches, event records and copies to and from **pinned** staging
  memory never block. No synchronous CUDA call that can wait on the GPU runs on
  a JS thread.
- **Copies** go through pinned staging buffers (`cuMemHostAlloc`, WBS 3.8). The
  JS `ArrayBuffer` is filled from staging, or copied into it, on the JS thread
  after completion.
- **Completion:** record a `CUevent` after the work. Two candidates, chosen by S1:
  - **A (preferred):** enqueue a `cuLaunchHostFunc` whose callback is a single
    process-wide koffi registered callback. It carries a wait id and only queues
    a notification. A timer-driven `cuEventQuery` poll runs on the JS thread
    while any wait is pending. The poll is the error path, because a context
    error stops host functions from running.
  - **B (fallback):** a dedicated `worker_thread` per device. It loads koffi,
    makes the context current once, waits with `cuEventSynchronize`, and posts
    results back by message.
  - Rejected: `cuStreamAddCallback`. It does receive the status, but NVIDIA has
    slated it for deprecation and removal.
- **Errors:** check the status of the recorded event (`cuEventQuery`), not of
  the stream, because later work on the stream makes stream status
  meaningless. A context error moves the device to the lost state: every pending
  wait rejects with `DeviceLostError`, new work is refused, and recovery is
  `device.reset()` through `cuDevicePrimaryCtxReset` (WBS 2.10, 3.9).
- **Compile:** NVRTC needs no context, so `nvrtcCompileProgram` runs through
  koffi async. NVRTC emits CUBIN for the device's architecture, so
  `cuModuleLoadData` does no PTX JIT and stays short (WBS 3.3).

## Spike S1 must show

1. Whether koffi's foreign-thread callback blocks the CUDA host-function
   thread, and for how long under a busy event loop. If it blocks, measure GPU
   idle time caused by the stall.
2. Option A, normal path: latency from GPU completion to Promise settlement
   (p50 and p99).
3. Option A, error path: with an illegal-address kernel, the host function is
   not called, the `cuEventQuery` poll detects the error, and every pending wait
   rejects.
4. Deadlock checks while host functions are pending:
   - `dispose()` paths: `cuMemFree`, `cuModuleUnload`, `cuStreamDestroy`;
   - process exit with work in flight;
   - whether pending callbacks keep Node's event loop alive.
5. Pageable vs. pinned async copies: does a pageable `cuMemcpyDtoHAsync` block
   the host while a kernel runs, and how much faster is pinned?
6. Behavior of `cuLaunchKernel`, `cuMemcpyHtoDAsync` and `cuStreamSynchronize`
   on a thread with no current context, and whether `cuLaunchKernel` blocks when
   the launch queue is full.
7. Option B: the same latency and error-path measurements, for comparison.
8. All of the above on Linux, and on Windows if the S0 host allows.

**Decision rule:**

- **Accept A** if completion latency p99 is under 1 ms, the error path rejects
  every wait within one poll interval, and no deadlock or GPU stall over 1 ms
  appears under a busy event loop.
- **Otherwise accept B.**
- If both fail, revise this ADR before WBS 3.5 starts.

## Consequences

- WBS 3.8 (pinned staging) becomes a prerequisite of 3.5. WBS 2.9, 2.10, 3.9 and
  3.10 implement the timeout, device-failure and context-entry rules.
- When this ADR is accepted:
  - ADR 0008's status becomes "Superseded by 0009";
  - ADR 0003's status becomes "Partially superseded by 0009 (blocking-call mechanism)".
