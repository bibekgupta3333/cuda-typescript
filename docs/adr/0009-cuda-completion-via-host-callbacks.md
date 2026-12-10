# 0009. CUDA completion through host callbacks, not blocking calls on worker threads

- Status: Proposed (pending spike S1). If accepted, it supersedes the CUDA mechanism
  in ADR 0003 ("blocking calls use koffi's async calls") and ADR 0008
  ("blocking driver calls run through koffi async calls on a worker thread").
  The rest of ADR 0008 stands: GPU waits are Promises and never block the event loop.
- Date: 2026-12-09

## Context

ADRs 0003 and 0008 planned to run blocking CUDA calls (`cuStreamSynchronize`,
large `cuMemcpy*`) through koffi's async calls, which run on a worker thread
pool. But CUDA contexts are current **per thread**. Context-dependent calls
made on a koffi worker would either fail (no current context) or act on whatever
context that pooled thread last had. Each call would have to set the context on
the worker, and the worker pool would be shared with every other koffi user.

## Decision (proposed)

- Enqueue all GPU work from the main thread with the device's primary context
  current. This includes launches, async copies and event records, none of which block.
- For completion, enqueue `cuLaunchHostFunc` on the stream, and have its callback, a koffi
  registered callback, resolve the Promise on the JS thread. Nothing blocks, and
  no driver calls happen off the main thread.
- Fallback if spike S1 shows the callback path is unreliable or slow: a dedicated
  worker per device that makes the context current once and serves blocking calls.

## Spike S1 must show

1. A koffi registered callback invoked from a CUDA host-function thread can
   safely hand control back to the JS thread (thread-safety, no crash under load).
2. Latency from GPU completion to Promise resolution, compared with
   `cuStreamSynchronize` on a context-correct worker.
3. Errors after launch (for example an illegal address) still surface as a rejected Promise
   (`cuStreamQuery` / `cuStreamSynchronize` status checked after the callback).
4. The behavior holds on Linux and Windows.

## Consequences

- If accepted, WBS 3.5 implements this mechanism, ADR 0003 and the CUDA line of
  ADR 0008 are marked superseded for that point, and `docs/research/` records
  the spike results.
