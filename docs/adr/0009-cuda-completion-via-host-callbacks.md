# 0009. Asynchronous execution, completion and failure model (both backends)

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
  `AbortSignal` and a `timeoutMs` (WBS 2.9).
  - Abort rejects with a `DOMException` named `AbortError`.
  - A user timeout rejects with `TimeoutError`.
  - In both cases the GPU work keeps running, and its resources stay valid until it
    completes.
- The event loop never blocks. On any thread that runs user JS (the main thread
  or a user's `worker_thread`), no synchronous call may wait on the GPU.
- Host-side copies between native memory and JS memory are bounded: buffers up
  to 1 MiB are copied in one step, and larger ones in 1 MiB chunks with a yield
  to the event loop between chunks. This keeps each chunk well under the 10 ms
  drift budget (WBS 10.8).
- Enqueue-only operations stay synchronous.
- JS callbacks run on the JS thread and must not throw.
- Native-side callbacks (CUDA host functions, Metal completion handlers) must
  only post a non-blocking notification and return at once. For CUDA option A
  this depends on koffi's behavior and is verified by S1 question 1; if it does
  not hold, option B applies.
- **Release is deferred and never blocks.** `dispose()` stays synchronous and
  never throws. A resource that in-flight work may still use is queued and
  released natively only after the event recorded after its last use completes.
  On a lost device, it is released (or knowingly leaked) during `reset()` or
  teardown, never by blocking.

**CUDA mechanism:**

- **Enqueue from the calling thread.** Make the device's primary context current
  at every public entry point; it's cheap, and it makes `worker_threads` work
  (WBS 3.10). Kernel launches, event records and copies to and from **pinned**
  staging memory are expected not to block. S1 question 6 checks whether launches
  block when the launch queue is full.
- **Copies** go through pinned staging buffers (`cuMemHostAlloc`, WBS 3.8). The
  host-side copy between staging and the JS `ArrayBuffer` follows the chunking
  rule above.
- **Completion:** record a `CUevent` after the work, created with
  `CU_EVENT_DISABLE_TIMING`. Two candidates, chosen by S1:
  - **A (preferred):** enqueue a `cuLaunchHostFunc` whose callback is a single
    process-wide koffi registered callback. It carries a wait id and only queues
    a notification. A `cuEventQuery` poll runs on the JS thread every 2 ms while
    any wait is pending. The poll is the error path, because a context error stops
    host functions from running.
  - **B (fallback):** a dedicated `worker_thread` per device. It is internal and
    never runs user JS. It loads koffi and makes the context current once.
    - It waits for events created with `CU_EVENT_BLOCKING_SYNC`, so it sleeps
      instead of spinning a CPU core.
    - It sweeps the oldest pending event of every stream with `cuEventQuery`,
      and blocks in `cuEventSynchronize` only when a single stream has waits
      pending, so a slow stream never delays another stream's completion.
    - It posts results back by message.
  - Rejected: `cuStreamAddCallback`. It does receive the status, but NVIDIA has
    slated it for deprecation and removal.
- **Errors:** check the status of the recorded event (`cuEventQuery`), not of
  the stream, because later work on the stream makes stream status
  meaningless. A context error moves the device to the lost state:
  - every pending wait rejects with `DeviceLostError`;
  - new work is refused;
  - recovery is `device.reset()`, which calls `cuDevicePrimaryCtxReset`
    (WBS 2.10, 3.9).
- **Release:** each resource tracks its last-use event on every stream that
  touched it (WBS 3.11).
  - **Device memory**, when the device reports
    `CU_DEVICE_ATTRIBUTE_MEMORY_POOLS_SUPPORTED`: the freeing stream first waits
    on each of those events with `cuStreamWaitEvent`, then calls
    `cuMemFreeAsync`.
  - **Device memory otherwise**, or if `cuMemFreeAsync` returns
    `CUDA_ERROR_NOT_SUPPORTED`: `cuMemFree` runs once all of those events have
    completed. Whether `cuMemFree` still synchronizes the context is S1
    question 4.
  - **Modules:** unloaded only after all of their last-use events have
    completed.
  - **Streams:** `cuStreamDestroy` is safe to call at once, because the driver
    defers the stream's release until its work completes.
- **Compile:** NVRTC needs no context, so `nvrtcCompileProgram` runs through
  koffi async.
  - If the device's `sm_XX` is in `nvrtcGetSupportedArchs`, NVRTC emits CUBIN,
    so `cuModuleLoadData` does no PTX JIT and stays short.
  - If the device is newer than this NVRTC supports, NVRTC emits PTX for the
    newest supported architecture at or below the device's (PTX never runs on an
    older device), and the driver JIT-compiles it at load. If every supported
    architecture is newer than the device, compiling fails with a `CompileError`
    naming the device's architecture. The PTX load runs on option B's worker,
    or fails with a clear `CompileError` if no off-thread path exists (WBS 3.3).
    Under option A, a GPU newer than the installed NVRTC therefore needs a newer
    NVRTC; the getting-started guide (WBS 5.5) states this.

**Metal mechanism (WBS 4.2 and 4.5; verified by spike S2, see
[the S2 note](../research/spike-metal-completion.md)):**

- Completion handlers are registered before `commit`. A handler copies a plain
  completion record (status, error domain, code, message, encoder infos) and
  posts it with a non-blocking threadsafe-function call. It never throws and never
  touches JS. Measured: handler to Promise p50 about 7 µs and p99 about 14 µs on an idle queue.
- **The post is guarded.** Node deletes a threadsafe function at environment
  teardown whatever its thread count is. So every post from a Metal thread takes
  a mutex and checks a flag that the threadsafe function's finalizer clears under
  that mutex. The addon also pins itself with `dlopen(self, RTLD_NODELETE)`,
  because Node unloads an addon when its last environment ends while Metal
  still holds the handler blocks. S2 crashed 5 of 5 times without either fix
  (worker terminated with work in flight) and 0 of 5 times with both.
- **The threadsafe-function callback only queues records; waits settle in a
  `setImmediate` drain.** Settling inside the callback let Node's dispatch loop
  (up to 1,000 calls per wake-up) chain completions and new submissions, which
  stalled timers about 11 ms. The drain kept the maximum at 1.5 to 2.9 ms. Throughput
  was the same at 16 to 64 command buffers in flight and about 31% lower at 4.
- **Recommended, not yet verified (WBS 4.5):** the threadsafe function is ref'd
  only while at least one unsettled wait exists. In-flight work that nobody waits on, including work whose wait was
  aborted or timed out, would then not keep the process alive. S2 refs while work
  is in flight and only approximated this policy. What S2 did verify is that exit
  with work in flight is safe.
- The JS side applies back-pressure so `commandBuffer` never blocks. It holds a
  slot per command buffer, up to the queue's explicit `maxCommandBufferCount`,
  and returns the slot when the completion record reaches JS. A launch that has
  to wait for a slot is queued in JS with strong references to its resources and
  is encoded when a slot frees; `launch` itself stays synchronous.
- Every N-API entry point runs inside `@autoreleasepool`. Node's main thread
  never drains a pool, so an autoreleased `MTLBuffer` would otherwise leak
  without `leaks` reporting it.
- `MTLCommandBufferError` codes map to `MetalError` with the code. The codes
  that mean the device or the work was lost (`accessRevoked`, `pageFault` and the
  system's own `timeout`) map to `DeviceLostError`; they never map to the user-facing `TimeoutError`.
  - On Apple M4 Pro with macOS 26.4, out-of-bounds and wild accesses, purged
    buffers and a 60 s kernel all completed without any error, so no code could be
    produced from user code.
  - The mapping is therefore tested through fault injection (WBS 10.5a).
  - Whether the device stays usable after a real `pageFault` or `timeout` is
    still unknown, so the conservative mapping stays.
- No compute watchdog fired within 60 s. A runaway kernel is bounded only by
  the wait's `timeoutMs`; the work itself keeps running.
- `device.reset()` on Metal releases the lost device's command queue and
  pipeline caches, then re-acquires the `MTLDevice`.

## Spike S1 must show

1. Whether koffi's foreign-thread callback blocks the CUDA host-function
   thread, and for how long under a busy event loop. If it blocks, measure GPU
   idle time caused by the stall.
   - A busy event loop means a synchronous JS task occupying the main thread for
     50 ms out of every 60 ms.
2. Option A, normal path: latency from GPU completion to Promise settlement
   (p50 and p99).
3. Option A, error path: with an illegal-address kernel, the host function is
   not called, the `cuEventQuery` poll detects the error, and every pending wait
   rejects with `DeviceLostError`.
4. Deadlock checks while host functions are pending:
   - `dispose()` with deferred release;
   - process exit with work in flight;
   - whether pending callbacks keep Node's event loop alive.
5. Pageable vs. pinned async copies: does a pageable `cuMemcpyDtoHAsync` block
   the host while a kernel runs, and how much faster is pinned?
6. Behavior of `cuLaunchKernel`, `cuMemcpyHtoDAsync` and `cuStreamSynchronize`
   on a thread with no current context, and whether `cuLaunchKernel` blocks when
   the launch queue is full.
7. Option B: the same latency and error-path measurements, its CPU use while
   waiting, and its completion order across two streams.
8. All of the above on Linux, and on Windows if the S0 host allows.

**Decision rule:**

- **Accept A** if all of these hold:
  - completion latency p99 under 1 ms;
  - CPU use from the 2 ms `cuEventQuery` poll and callbacks under 5% of one core
    while waits are pending;
  - every pending wait rejects within 2 ms of a context error (one poll interval);
  - no deadlock, and no GPU stall over 1 ms, under the busy event loop defined in
    question 1.
- **Otherwise accept B,** if all of these hold:
  - completion latency p99 under 2 ms;
  - every pending wait rejects within 2 ms of a context error;
  - no deadlock;
  - waiting CPU use under 5% of one core;
  - completions are not delayed across streams.
- If both fail, revise this ADR before WBS 3.5 starts.

## Consequences

- WBS 3.8 (pinned staging) becomes a prerequisite of 3.5. WBS 2.9, 2.10, 2.11,
  3.9, 3.10 and 3.11 implement the timeout, device-failure, release and
  context-entry rules.
- When this ADR is accepted:
  - ADR 0008's status becomes "Superseded by 0009";
  - ADR 0003's status becomes "Partially superseded by 0009 (blocking-call mechanism)".
