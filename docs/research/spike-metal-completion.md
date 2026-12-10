# Spike S2: Metal completion to JS Promise

Date: 2026-12-10. WBS row: [S2](../plan/wbs.md#m05-de-risking-spikes).
Decisions affected: [ADR 0004](../adr/0004-native-addon-for-metal.md) (confirmed)
and the Metal mechanism of [ADR 0009](../adr/0009-cuda-completion-via-host-callbacks.md) (revised).

## Environment

| Item       | Value                                                                                     |
| ---------- | ----------------------------------------------------------------------------------------- |
| Machine    | Apple M4 Pro (16 GPU cores), unified memory                                               |
| OS         | macOS 26.4 (build 25E246)                                                                 |
| Toolchain  | Command Line Tools 26.0.0.0.1.1757719676, Apple clang 17.0.0, MacOSX26 SDK; no full Xcode |
| Node       | 26.15.0 (fnm), N-API version 8 targeted                                                   |
| Addon deps | node-gyp 13.2.0, node-addon-api 8.9.2                                                     |

All runs are on this machine, in a normal desktop session. The 0.48 s and 58.7 s
long-kernel runs (Q5) used Node 22.18.0 by mistake. The 9.6 s run was repeated on
Node 26.15.0 with the same result. The GPU behavior they test doesn't depend on Node.

## Method

A throw-away Objective-C++ addon (about 370 lines, ARC on, C++ exceptions off,
`NAPI_DISABLE_CPP_EXCEPTIONS`) and about 150 lines of JS, kept outside the repo
and not merged. The essential parts are in the [appendix](#appendix-spike-code-excerpts).

- **Native surface:** flat and handle-based, as ADR 0004 requires: `init(maxCommandBufferCount, onComplete)`,
  `compile(source, name)`, `newBuffer`, `write`, `read`, `release(handle)`,
  `submit(pipeline, buffers, n, arg, errorOptions, waitEvent?)`, `ref(bool)`,
  plus probes (`alive(handle)` through a `__weak` table, `gpuAddress`, `purge`,
  `newEvent`/`signal`, `now`, `stats`).
- **Queue:** `newCommandQueueWithMaxCommandBufferCount:` with an explicit size.
- **Kernels:** compiled at runtime with `newLibraryWithSource`: `vadd`,
  `spin` (a dependent FMA loop whose length sets the run time), `oob` (stores
  past a 64-byte buffer) and `addr` (stores to and loads from a raw 64-bit GPU address).
- **Completion:** `addCompletedHandler` registered before `commit`. The block
  copies status, error domain/code/message, encoder info and timestamps into a
  plain struct and posts it with `NonBlockingCall`; it never throws and never touches JS.
- **JS side:** a wait table (id to resolve/reject), a slot counter for
  back-pressure, `AbortSignal`/`timeoutMs` support, and error mapping
  (`timeout`, `pageFault`, `accessRevoked` to `DeviceLostError`, other codes to `MetalError`).
- **Timing:** `clock_gettime_nsec_np(CLOCK_UPTIME_RAW)` on both sides (the
  same clock as `mach_absolute_time` and `GPUEndTime`). "Completion to Promise"
  is measured from the start of the completed handler to the `.then` callback of
  the wait's Promise. Event-loop health is a 1 ms `setInterval` drift probe plus
  `monitorEventLoopDelay({ resolution: 1 })`.
- **Variants** selected by environment variables: `S2_DEFER` (settle waits in a
  `setImmediate` drain instead of inside the TSFN callback), `S2_BATCH`
  (coalesce completions natively, one TSFN call per batch), and negative
  controls `S2_NOPIN`, `S2_UNGUARDED`, `S2_NOPOOL_WRITE`.

## Results

### Q1. 10k pipelined command buffers, at most `maxCommandBufferCount` in flight

vectorAdd on 4,096 floats per command buffer (overhead-bound), queue sized to
`maxInFlight`. Every run: correct results, `maxObservedInFlight` equal to the
limit, no TSFN failures, no waits left, TSFN unref'd afterwards.

| In flight   | Settle in      | Throughput (cb/s) | Handler to Promise p50 / p99 (µs) | Timer drift p99 / max (ms) | Event-loop delay max (ms) |
| ----------- | -------------- | ----------------- | --------------------------------- | -------------------------- | ------------------------- |
| 1           | TSFN callback  | 10,224            | 6.5 / 14.2                        | 0.09 / 0.68                | 1.14                      |
| 1           | deferred drain | 10,226            | 7.5 / 13.4                        | 0.12 / 0.26                | 1.26                      |
| 4           | TSFN callback  | 54,906            | 8.5 / 39.0                        | 0.16 / 0.29                | 1.30                      |
| 4           | deferred drain | 37,624            | 10.8 / 35.2                       | 0.16 / 0.30                | 1.30                      |
| 16          | TSFN callback  | 82,840            | 15.9 / 141.8                      | 2.27 / 2.36                | 3.35                      |
| 16          | deferred drain | 85,138            | 13.3 / 134.9                      | 0.25 / 0.30                | 1.25                      |
| 64 (3 runs) | TSFN callback  | 90,818 to 92,103  | 166 to 301 / 659 to 777           | 9.1 to 10.5 / 9.1 to 10.5  | 10.1 to 11.6              |
| 64 (3 runs) | deferred drain | 91,694 to 94,826  | 38 to 81 / 450 to 519             | 0.34 to 0.52 / 1.5 to 1.6  | 1.3 to 1.5                |

Larger runs:

- **100k command buffers, 64 in flight:** 98,704 cb/s with settling in the TSFN
  callback (drift max 8.6 ms), and 104,321 cb/s with the deferred drain (drift
  max 2.9 ms, event-loop delay max 3.9 ms).
- **2,000 command buffers of 16M floats (192 MiB of traffic each), 64 in flight:**
  about 1,160 cb/s (about 230 GB/s), handler to Promise p50 21 to 26 µs, p99 56 to 134 µs,
  drift max 2.6 to 3.1 ms.
- **GPU end to handler** (Metal's own notification latency, `GPUEndTime` to the
  handler): p50 37 to 43 µs and p99 58 to 66 µs when idle; up to p99 about 270 µs
  under load. So the GPU-end-to-Promise latency on an idle queue is about 45 to 50 µs, and
  our part of it (handler to Promise) is under 10 µs.

The per-command-buffer cost on the JS thread is about 10 µs, so with tiny
kernels the JS thread, not the GPU, is the bottleneck (about 100k cb/s).

### Q2. The JS thread never blocks in `commandBuffer`

The native side timed every `commandBuffer` / `commandBufferWithDescriptor:` call.

- **With JS-side back-pressure** (a slot is taken before `submit` and given back
  when the completion reaches JS): the maximum over every 10k and 100k run was
  33 to 81 µs. Over 100k calls, none exceeded 1 ms, and only 3 exceeded 100 µs (max
  469 µs, in a 16M-float run). That is allocation cost, not waiting.
- **Negative control,** with the queue limit at 4, 12 submissions of about 2.4 ms kernels:
  - without back-pressure, calls 5 to 12 blocked for 2.22 to 2.34 ms each, one kernel's run time;
  - with back-pressure, every call took at most 0.02 ms.

  This confirms the MEMORY gotcha: the JS-side slot count is enough, and
  releasing a slot when the completion reaches JS is conservative. We infer, but
  did not observe directly, that Metal frees its slot no later than our handler
  runs, because no back-pressured call ever waited.

### Q3. Completion to Promise mechanism and event-loop impact

- **Handler before `commit` plus `NonBlockingCall`:** works. Over more than
  250k completions, no `NonBlockingCall` failed during normal operation.
  The handler runs on Metal's `com.Metal.CompletionQueueDispatch` queue.
- **Finding: settling Promises inside the TSFN callback can stall the event loop for about 10 ms.**
  Node's TSFN dispatch keeps calling the JS callback while its queue is
  non-empty, up to 1,000 items per wake-up. If resolving a wait lets user code
  submit more tiny work, that work completes and re-fills the queue within the
  same dispatch, so timers starve. In the table this is 9 to 11 ms with 64 in
  flight, at the edge of the 10 ms budget (WBS 10.8).
  - Coalescing completions natively (one TSFN call per batch, `S2_BATCH`)
    did **not** fix it: drift max 3.8 to 8.7 ms.
  - Settling in a `setImmediate` drain fixed it: the TSFN callback only queues the
    completion records.
    - Drift max was 1.5 to 1.9 ms over 10k runs and 2.9 ms over 100k, all well
      under the 10 ms budget but not always under 2 ms.
    - Throughput was the same or better at 16 and 64 in flight. At 4 in flight
      the drain was about 31% slower (37.6k vs 54.9k cb/s), because each
      completion waits for the check phase; at 1 in flight it was the same.
- **Ref/unref:** the TSFN is created unref'd and ref'd on the transition from
  zero to one outstanding, unref'd on the reverse. The process does not linger
  after the last wait settles (`refdAfter: false` in every run).

### Q4. Rejection on command-buffer errors (Metal reported nothing)

Every case below ran with `MTLCommandBufferErrorOptionEncoderExecutionStatus`
(and one without) and checked `status`, `error` and the encoder infos:

| Induced fault                                                                    | Command buffer        | Effect                                                                                |
| -------------------------------------------------------------------------------- | --------------------- | ------------------------------------------------------------------------------------- |
| Stores 16, 4,096, 4M and 256M floats past a 64-byte buffer                       | `completed`, no error | none visible                                                                          |
| Store through a raw address at buffer + 64 GiB, at `0x1000`, at `0xdead00000000` | `completed`, no error | store not visible anywhere checked: dropped (control store to the real buffer landed) |
| Load from `0xdead00000000`                                                       | `completed`, no error | load returns 0                                                                        |
| Input buffer purged (`MTLPurgeableStateEmpty`) before the dispatch               | `completed`, no error | input reads as 0                                                                      |
| All of the above with `MTL_SHADER_VALIDATION=1`                                  | `completed`, no error | same                                                                                  |

After each fault, a 1M-float vectorAdd on the same device and queue gave
correct results, so the device stayed usable.

**Finding:** on this M4 Pro with macOS 26.4, Metal reports no `pageFault` and no
error for out-of-bounds or wild GPU accesses in compute kernels.

- Stores through wild addresses far from any allocation were dropped (a control
  store to a real buffer landed), and loads from them read as zero.
- Stores just past a buffer had no visible effect on the device, but the spike
  did not check neighbouring memory. **Writes past a buffer may silently corrupt
  other allocations**, and nothing reports it. Bounds remain the kernel author's
  responsibility. No `MTLCommandBufferError`
  code could be induced from user code in the spike. So the error-to-rejection
  mapping (WBS 4.5) can only be tested through fault injection (WBS 10.5a), which
  feeds synthetic completion records (status 5, domain `MTLCommandBufferErrorDomain`,
  each code) into the same JS path. The JS mapping and the native copy of
  `error.domain`, `error.code`, `localizedDescription` and
  `MTLCommandBufferEncoderInfoErrorKey` are in place and were exercised on the
  success path only.

### Q5. System timeout

A single compute command buffer ran for 0.48 s, 9.6 s and 58.7 s. It completed
normally each time: no `MTLCommandBufferErrorTimeout`, and the next command
buffer was correct. The event loop stayed live during the 9.6 s run (95 of about
96 expected 100 ms ticks). There is no watchdog for compute on this machine within
60 s, so a JS-side `timeoutMs` is the only bound on a runaway kernel.

### Q6. Abort and timeout of a wait

Two 54 ms kernels shared one input buffer:

- `timeoutMs: 5` rejected with `TimeoutError` after 5.4 ms;
- an `AbortSignal` aborted at 5 ms rejected with `AbortError` after 6.7 ms.

Both command buffers kept running and completed at about 107 ms; the output was
correct. A late completion for a settled wait is dropped by the wait table, and
its slot is still returned. `MTLSharedEvent` checks:

- a command buffer blocked on an unsignalled event timed out at 200 ms;
- when the event was signalled 3 s later, it completed normally.

### Q7. Lifetimes under ARC and JS GC

The input buffer handle and the pipeline handle were released while their
command buffers ran, and `gc()` was called (`--expose-gc`). The `__weak` probe showed:

| Moment                            | Buffer alive | Pipeline alive |
| --------------------------------- | ------------ | -------------- |
| In flight, after release + `gc()` | yes          | yes            |
| After the completion settled      | no           | no             |
| 1 s later                         | no           | no             |

Command buffers with retained references (the default for `commandBuffer` and
the descriptor default) keep the buffers and the pipeline alive until
completion and release them right after. The backend contract's `dispose()` row
for Metal holds as written.

**Finding: every N-API entry point needs `@autoreleasepool`.** Node's main
thread has no autorelease pool that ever drains. An entry point without a pool,
such as `write()` reading `buffer.contents`, autoreleases the `MTLBuffer` into a
pool that is never drained. The negative control `S2_NOPOOL_WRITE=1` showed the
buffer still alive 1 s after its last use and its release: a silent leak of
GPU memory. `leaks` does **not** report it, because the object is still
reachable from the pool.

**Finding: an async `submit` that awaits a slot must capture resources
synchronously.** In a first version, `await acquire()` ran before the native
`submit`, so a `release()` issued synchronously after the call ran first, and
the submission failed with "invalid buffer handle". A queued launch must hold
strong JS-level references to its resources until it is encoded.

### Q8. Process exit with work in flight

| Scenario                                                                                            | Result                                                                                                                      |
| --------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `process.exit(0)` with 16 command buffers of about 480 ms each queued                               | exit 0 after 22 ms, no handler ran, no crash                                                                                |
| `process.exit(0)` with a command buffer blocked on an unsignalled event                             | exit 0 after 51 ms                                                                                                          |
| Script ends while a wait is pending                                                                 | process stays alive until the wait resolves (about 2.8 s), then exits 0                                                     |
| Wait timed out on a command buffer that never completes; TSFN still ref'd because work is in flight | process stays alive until the work completes (here 3.2 s, when the test signals the event); it would hang forever otherwise |
| Same, but the TSFN unref'd once no **wait** is pending                                              | exits 0 after 202 ms with the command buffer still blocked                                                                  |
| 300 runs of `process.exit` at a random 0 to 15 ms while short command buffers keep completing       | 300 of 300 exit 0                                                                                                           |

**Finding: worker teardown crashes unless the addon is pinned and the TSFN is guarded.**
The addon was loaded in a `worker_thread`, which was terminated with 16 command
buffers in flight while the process kept running (5 runs per variant):

| Variant                                                                   | Result                                                                                       |
| ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Not pinned (`S2_NOPIN`)                                                   | 5 of 5 crashed, SIGSEGV on `com.Metal.CompletionQueueDispatch` executing an unmapped address |
| Pinned, handler calls the TSFN directly (`S2_UNGUARDED`)                  | 5 of 5 crashed, SIGABRT: the first call returns `napi_closing`, the next uses a freed TSFN   |
| Pinned, and calls guarded by a mutex and a flag the TSFN finalizer clears | 5 of 5 clean; 64 handler posts were refused with `napi_closing` and dropped                  |

- **Not pinned:** Node `dlclose`s the addon when the last environment using it
  is torn down, but Metal still holds our handler blocks, whose code is gone.
  Fix: at `init`, `dlopen` our own image with `RTLD_NODELETE`.
- **Unguarded:** Node deletes a TSFN at environment teardown whatever its thread
  count is (the "keep one thread acquired" trick does not help). Fix: every call
  into the TSFN from a handler goes through a mutex and checks an `alive` flag
  that the TSFN's finalize callback clears under the same mutex.

State shared with handlers (the queue, the flag, the mutex) is a heap singleton
that is never destroyed, so static destructors at exit can't race with late handlers.

### Q9. `leaks` and AddressSanitizer

`MallocStackLogging=1 leaks --atExit -- node …` ran for the scenarios below.
Every run reported exactly one leak, 32 bytes allocated by Node's OpenSSL init
(`CRYPTO_malloc` from `node::InitializeOncePerProcessInternal`). A baseline run
without the addon reports the same leak. No leaked block has a frame in the addon.

| Scenario                                   | Leaks                        |
| ------------------------------------------ | ---------------------------- |
| baseline (no addon)                        | 1 leak, 32 bytes (OpenSSL)   |
| 10k pipelined bench                        | same, nothing from the addon |
| errors + abort/timeout + GC (`errors.mjs`) | same                         |
| lifetime probe                             | same                         |
| natural exit with a pending wait           | same                         |
| `process.exit` with work in flight         | same                         |
| worker teardown with work in flight        | same                         |

**AddressSanitizer: not feasible with this toolchain.** The addon builds with
`-fsanitize=address` (node-gyp `--asan=1` variant; `otool -L` shows
`libclang_rt.asan_osx_dynamic.dylib`). Every run with the runtime preloaded
(`DYLD_INSERT_LIBRARIES`) hung before `main`, with 100% CPU in
`__asan::InitializeShadowMemory` → `__sanitizer::get_dyld_hdr` →
`dyld_shared_cache_iterate_text_swift`. A trivial C program built with
`clang -fsanitize=address` hangs the same way, so the cause is the toolchain
(the Command Line Tools clang 17 ASan runtime on macOS 26.4), not the addon.
ASan stays in WBS 10.6 and needs a toolchain whose ASan runtime supports the
running macOS.

## Criteria

| S2 criterion                                                                   | Result                                                                                                                                                         |
| ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 10k pipelined command buffers, at most `maxCommandBufferCount` in flight       | Met (Q1): 10k and 100k, limits 1/4/16/64, correct results                                                                                                      |
| Promises resolve on success                                                    | Met (Q1)                                                                                                                                                       |
| Promises reject with the mapped error when a command buffer reports an error   | Recorded as a finding (Q4): Metal reported no error for any induced fault, as the criterion allows. Mapping path implemented, only testable by fault injection |
| Promises reject on abort and timeout; work keeps running; resources stay valid | Met (Q6, Q7)                                                                                                                                                   |
| The JS thread never blocks in `commandBuffer`                                  | Met (Q2), with a negative control showing the block without back-pressure                                                                                      |
| No crash                                                                       | Met for the recommended design (Q8); two crash modes found and fixed                                                                                           |
| Clean `leaks`                                                                  | Met (Q9). ASan ("if feasible" in the brief) was not feasible: the toolchain's ASan runtime hangs at startup on macOS 26.4                                      |
| ADR 0004 and the Metal part of ADR 0009 confirmed                              | ADR 0004 confirmed; ADR 0009's Metal section revised with the findings                                                                                         |

## Recommendations

### ADR 0004: confirmed

A flat, handle-based Objective-C++ N-API addon built with node-gyp and
Command Line Tools works, with runtime MSL compilation. Three implementation
rules come out of the spike. They don't change the decision, and they belong in
the addon's own docs and the Metal role:

1. Every N-API entry point runs inside `@autoreleasepool` (and `@try`/`@catch`
   that converts `NSException` into a JS error).
2. The addon pins itself with `dlopen(self, RTLD_NODELETE)` at init.
3. Native state that completion handlers touch is a never-destroyed heap
   singleton per process (with per-environment parts behind the TSFN guard).

### WBS 4.2 (queue, back-pressure)

- Size the queue explicitly (64 is fine) and keep a JS-side slot count. Give a
  slot back when the completion record reaches JS.
- `launch` stays synchronous and non-blocking (ADR 0008/0009). When no slot is
  free, record the launch in a JS-side pending list that holds strong references
  to its buffers and pipeline (so `dispose()` defers), and encode it when a slot
  frees. Never `await` between taking arguments and encoding.
- Encoding several dispatches per command buffer is the lever for throughput:
  one command buffer costs about 10 µs of JS-thread time.

### WBS 4.5 (completion)

- Handler before `commit`; it copies a plain record and posts it with
  `NonBlockingCall` through the guarded path (mutex + finalizer-cleared flag).
- The TSFN callback only queues records. Waits settle in a `setImmediate`
  drain, which kept max drift at 1.5 to 2.9 ms where settling in place reached about 11 ms.
  It costs throughput when few command buffers are in flight (about 31% at 4).
- Ref the TSFN while at least one **unsettled wait** exists, not while work is
  in flight. This is recommended, not verified: the spike refs while work is in
  flight and only approximated this policy by unref'ing after a timeout (Q8).
  WBS 4.5 implements and tests it. A timed-out or aborted wait then stops holding the process open, and work
  nobody waits on doesn't keep the process alive. Exit with work in flight was
  safe in every test.
- Map errors from `status == MTLCommandBufferStatusError` plus `error.code`. The
  test for each code uses fault injection, because hardware produced none (Q4).
  WBS 4.5's "S2 records whether the device stays usable" is answered only for
  silent faults (yes). For real `pageFault`/`timeout` it stays open, so keep the
  conservative `DeviceLostError` mapping.
- Keep `MTLCommandBufferErrorOptionEncoderExecutionStatus` behind a debug
  option. It costs nothing visible here, but it added no information either.

### W2 (minimal addon)

W2 can start. Build its native module with the three rules above from day one,
because each failure is silent (the autorelease leak) or crashes only under
`worker_threads`. Make the injected native interface (`*.native.ts`) carry a
completion-record type identical to the native struct, so 10.5a can inject every
`MTLCommandBufferError` code. Add the worker-teardown and `process.exit`
scenarios to the hardware suite (10.6) as regression tests.

## Appendix: spike code excerpts

Completion handler, registered before `commit`:

```objc
[cb addCompletedHandler:^(id<MTLCommandBuffer> done) {
  Completion* c = new (std::nothrow) Completion();   // plain data, no ObjC, no JS
  if (!c) return;
  c->id = wid;
  c->status = done.status;
  NSError* e = done.error;
  if (e) {
    c->code = e.code;
    snprintf(c->domain, sizeof c->domain, "%s", e.domain.UTF8String ?: "");
    snprintf(c->message, sizeof c->message, "%s", e.localizedDescription.UTF8String ?: "");
    // + MTLCommandBufferEncoderInfoErrorKey labels and errorState
  }
  if (Post(c) != napi_ok) delete c;                  // never blocks, never throws
}];
[cb commit];
```

Guarded post and finalizer (fixes the worker-teardown SIGABRT):

```objc
static napi_status Post(Completion* c) {            // Metal threads only
  std::lock_guard<std::mutex> g(S->tsfnMu);
  return S->tsfnAlive ? T->NonBlockingCall(c) : napi_closing;
}
// in init:
T = new Tsfn(Tsfn::New(env, onComplete, "s2-completion", 0, 1, nullptr,
    [](Napi::Env, void*, std::nullptr_t*) {           // runs at env teardown
      std::lock_guard<std::mutex> g(S->tsfnMu);
      S->tsfnAlive = false;
    }, (void*)nullptr));
T->Unref(env);
```

Pinning the image (fixes the worker-teardown SIGSEGV):

```objc
Dl_info dl;
if (dladdr((void*)&NowNs, &dl) && dl.dli_fname) dlopen(dl.dli_fname, RTLD_LAZY | RTLD_NODELETE);
```

Every entry point:

```objc
#define GUARD_BEGIN @autoreleasepool { @try {
#define GUARD_END } @catch (NSException* ex) { /* throw a JS Error */ } }
```

JS side: back-pressure, ref while waits are pending, deferred settle:

```js
async acquire() {
  if (this.inFlight < this.max) { this.inFlight++; this.#setRefd(); return; }
  await new Promise((r) => this.slotWaiters.push(r));   // handed over by #releaseSlot
}
// TSFN callback: queue only; settle in the check phase
(batch) => {
  this.ready.push(...batch);
  if (!this.drainScheduled) {
    this.drainScheduled = true;
    setImmediate(() => { this.drainScheduled = false; const xs = this.ready; this.ready = []; xs.forEach((c) => this.#onComplete(c)); });
  }
}
```
