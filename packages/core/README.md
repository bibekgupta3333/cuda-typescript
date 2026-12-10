# @cuda-typescript/core

Backend contracts and the public, backend-agnostic API. Backends implement these contracts.

Status: in progress. Available now: the error model (`GpuError` and its subclasses, WBS 2.3), a **draft** of the contracts that vectorAdd needs (WBS W1), and the pure launch helpers (WBS 2.4). See [the WBS](../../docs/plan/wbs.md) for the plan and [the docs index](../../docs/README.md).

## Draft contracts (experimental)

Every export below is marked `@experimental`: the contracts are a draft for the
Metal walking skeleton and may change in WBS 2.1. The design and the decisions
behind the draft are in the [backend contract](../../docs/architecture/backend-contract.md).

| Export                                                | What it is                                                                 |
| ----------------------------------------------------- | -------------------------------------------------------------------------- |
| `Backend`                                             | A GPU platform: `isAvailable()`, `devices()`, `device(ordinal)`            |
| `Device`                                              | One GPU: `createStream()`, `allocate(bytes)`, `compile(program)`           |
| `Stream`                                              | Ordered GPU work: `launch(kernel, config, ...args)`, `synchronize()`       |
| `Buffer`                                              | Device memory: `byteLength`, `write(src)`, `read(dst)`                     |
| `Kernel`                                              | A compiled entry point                                                     |
| `Program`                                             | Kernel source per dialect plus its `entryPoint`; an immutable value object |
| `NativeResource`                                      | Base of every resource: idempotent `dispose()`, `using`, `DisposedError`   |
| `normalizeDim3`, `normalizeLaunchConfig`              | Pure helpers that validate a launch configuration and fill in defaults     |
| `LaunchLimits`, `MAX_LAUNCH_DIMENSION`, …             | Device and kernel limits `normalizeLaunchConfig` checks (WBS 2.4)          |
| `packKernelArgs`, `SCALAR_TYPES`                      | Pure helper that checks kernel arguments and encodes scalars (WBS 2.4)     |
| `Dim3`, `LaunchConfig`, `KernelArg`, `WaitOptions`, … | Value types                                                                |

Resources come from factories (`backend.device(0)`, `device.allocate(bytes)`),
never from constructors:

```ts
const device = backend.device(0);
using stream = device.createStream();
using a = device.allocate(n * 4);
using kernel = await device.compile(new Program({ metal: source }, { entryPoint: 'vectorAdd' }));
await a.write(input);
stream.launch(kernel, { grid: Math.ceil(n / 256), block: 256 }, a, { type: 'u32', value: n });
await stream.synchronize();
```

## Errors

Every GPU or backend failure throws a `GpuError` subclass that keeps the native
status `code`, the failing `api` and the original `cause`. Argument errors stay
standard (`RangeError`, `TypeError`), and aborted waits reject with the standard
`DOMException` named `AbortError`.
