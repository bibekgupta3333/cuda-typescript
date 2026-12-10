# @cuda-typescript/metal

The Apple Metal backend. Implements the `@cuda-typescript/core` contracts through an
Objective-C++ N-API addon (`native/`).

Status: walking skeleton (WBS W2), `@experimental`. Only what vectorAdd needs:
devices, shared-storage buffers, MSL kernels compiled at runtime, and streams with
`launch` and `synchronize`. `WaitOptions` (`signal`, `timeoutMs`) are accepted but
not honored until WBS 2.9. See [the WBS](../../docs/plan/wbs.md) and
[the docs index](../../docs/README.md).

```ts
import { Program } from '@cuda-typescript/core';
import { MetalBackend } from '@cuda-typescript/metal';

const backend = new MetalBackend();
const availability = await backend.isAvailable();
if (!availability.available) throw new Error(availability.reason);

const device = backend.device(0);
const kernel = await device.compile(new Program({ metal: source }, { entryPoint: 'vectorAdd' }));
const stream = device.createStream();
using a = device.allocate(bytes);
// ... write inputs, stream.launch(kernel, { grid, block }, a, b, c, { type: 'u32', value: n })
await stream.synchronize();
```

## Requirements

| Item     | Requirement                                                                                                                                 |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Hardware | A Mac with a Metal device (Apple Silicon; GitHub's macOS runners expose a paravirtual device that also works)                               |
| OS       | macOS 13 or later                                                                                                                           |
| Build    | Xcode Command Line Tools (`xcode-select --install`). Full Xcode and the offline `metal` compiler are not needed: MSL is compiled at runtime |
| Node     | 24 or later (N-API 8)                                                                                                                       |

On any other platform the package imports cleanly and `isAvailable()` resolves
`{ available: false, reason }`. It does the same on macOS when the addon isn't built.

## Building the addon

The addon is not built at install time, so `pnpm install` never runs a compiler.
Build it explicitly:

```sh
pnpm build:native      # from the repo root or this package; prints "skipped" off macOS
pnpm test:hw:metal     # builds the addon, then runs every test with hardware coverage
```

The output is `native/build/Release/metal_addon.node` (git-ignored). Prebuilt
binaries come with WBS 4.7.

## Layout

| Path                             | What it is                                                                                           |
| -------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `native/`                        | The addon: flat, handle-based C-style surface ([native/README.md](native/README.md))                 |
| `src/native/metal-native-api.ts` | `MetalNative`, the injected interface, and `CompletionRecord`, identical to the native struct        |
| `src/native/metal.native.ts`     | The only code that loads the real addon (WBS 10.15 hardware adapter; no logic)                       |
| `src/metal-backend.ts`           | `MetalBackend`: availability probe, devices                                                          |
| `src/resources/`                 | `MetalDevice`, `MetalBuffer`, `MetalKernel`, `MetalStream`                                           |
| `src/runtime/`                   | Completion dispatch, back-pressure (`SubmissionQueue`), deferred handle release, chunked host copies |

## Design notes

These follow spike S2 ([results](../../docs/research/spike-metal-completion.md),
[ADR 0009](../../docs/adr/0009-cuda-completion-via-host-callbacks.md)):

- **Completion:** the completed handler is added before `commit`. It copies a
  `CompletionRecord` and posts it with a non-blocking threadsafe-function call,
  guarded by a mutex and an alive flag that the function's finalizer clears. The JS
  callback only queues the record; waits settle in a `setImmediate` drain. The
  channel is ref'd only while a wait (`synchronize`, or a copy waiting for a launch) is
  pending.
- **Back-pressure:** each stream's command queue is created with
  `maxCommandBufferCount` 64, and at most 64 command buffers are committed. Further
  launches wait in a JS FIFO holding their handles, so `launch` stays synchronous and
  the JS thread never blocks in `commandBuffer`.
- **Lifetimes:** command buffers retain what they encode, so `dispose()` releases a
  handle at once, unless a queued launch still holds it; then the release waits
  until that launch is encoded.
- **Native safety:** every entry point runs in `@autoreleasepool` and converts
  Objective-C exceptions; no C++ exception crosses N-API; the addon pins itself with
  `dlopen(self, RTLD_NODELETE)`.
- **Launch validation lives in core:** `normalizeLaunchConfig(config, kernel.launchLimits)`
  (limits from the pipeline and `deviceLimits`) and `packKernelArgs` (WBS 2.4). Metal
  adds only its own rules: buffers must come from this backend, and `f64` is a
  `LaunchError` because MSL has no `double`.
- **Errors:** native errors carry `api`, `code` and (for `NSError`) `domain`. They
  become `MetalError`, `CompileError` (with the compiler log) or `LaunchError`.
  Command-buffer `timeout`, `pageFault`, `accessRevoked` and `deviceRemoved`
  become `DeviceLostError`. The full mapping is WBS 4.5.
- **Fault injection (WBS 10.5a):** `test/support/fake-metal-native.ts` is an
  in-memory addon that can fail any call with any code (on the test-kit `FaultPlan`
  and `HandleLedger`, [ADR 0010](../../docs/adr/0010-fault-injection-harness-placement.md))
  and post any completion record. Every failure the backend handles has a test, and
  `test/fault-injection.test.ts` fails each native call of a vectorAdd round trip in
  turn and checks that no handle leaks ([testing guide](../../docs/guides/testing.md#fault-injection)).
- **Lost completions:** the completed handler uses a record allocated before
  `commit`, so it can't lose one to out-of-memory. A completion that never arrives
  would leave its wait pending: nothing times waits out until WBS 2.9.
