# 0008. GPU waits are Promises; never block the event loop

- Status: Accepted
- See also: [ADR 0009](0009-cuda-completion-via-host-callbacks.md) (proposed) would supersede this ADR in full (it restates the async policy for both backends).
- Date: 2026-12-09

## Context

`cuStreamSynchronize` and `waitUntilCompleted` block the calling thread. In
Node, that blocks the event loop.

## Decision

- Anything that waits on the GPU returns a `Promise`: `stream.synchronize()`,
  `buffer.read()`, `buffer.write()`, `device.compile()`.
- CUDA: blocking driver calls run through koffi async calls on a worker thread.
  Metal: `addCompletedHandler` resolves through an N-API threadsafe function.
- Enqueue-only operations (`launch`, `record`) stay synchronous.
- `*Sync` variants are added only when there is a demonstrated need and are
  documented as blocking.

## Consequences

- The event loop stays responsive while the GPU runs.
- Callbacks run off the main thread and must never throw (report through
  warnings), following cuda-python's destructor/callback rule.
