# native/

Objective-C++ N-API addon (node-gyp, node-addon-api, ARC on, C++ exceptions off)
that wraps Metal for `@cuda-typescript/metal` ([ADR 0004](../../../docs/adr/0004-native-addon-for-metal.md)).
Build it with `pnpm build:native` (macOS only). `binding.gyp` lives here, not in
the package root, so package managers never build it implicitly at install time.

The JS-facing surface is flat and handle-based; its TypeScript shape is `MetalNative`
in [`src/native/metal-native-api.ts`](../src/native/metal-native-api.ts). Keep the two in sync.

| File                       | What it does                                                                                                  |
| -------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `src/addon.mm`             | Entry points (`Napi::Addon`, one instance per environment): device, queue, buffer, compile, dispatch, release |
| `src/handle_table.*`       | Per-environment table from integer handles to strong, kind-tagged Objective-C references                      |
| `src/completion_channel.*` | `CompletionRecord` and the guarded threadsafe function that carries completions to JS                         |
| `src/compile_worker.*`     | `newLibraryWithSource` and pipeline creation on a libuv worker thread                                         |
| `src/native_error.*`       | Error helpers (`api`, `code`, `domain`) and `Guarded()` (`@autoreleasepool` plus `NSException` conversion)    |

## Rules (spike S2; break one and the failure is silent or a crash)

1. Every entry point runs inside `Guarded()`. Node's main thread has no autorelease
   pool that ever drains, so an autoreleased `MTLBuffer` would leak silently, and
   `leaks` would not report it.
2. `init()` pins the image with `dlopen(self, RTLD_NODELETE)`. Node unloads an addon
   when its last environment ends (worker exit), while Metal still holds our
   completed-handler blocks.
3. Completed handlers are added before `commit`. They copy plain data into a
   `CompletionRecord` allocated by `dispatch` before encoding (so the handler can't
   lose it to out-of-memory) and post it through `CompletionChannel::Post`, which
   takes the mutex and checks the alive flag the finalizer clears. They never throw
   and never touch JS.
4. Errors are pending JS exceptions (`NAPI_DISABLE_CPP_EXCEPTIONS`). A nil result
   without an `NSError` uses an `ERR_METAL_*` code from `native_error.h`, mirrored in
   `NATIVE_ERROR_CODES`.

The hardware test "survives a worker terminated with command buffers in flight"
guards rules 2 and 3: with both removed it crashed the test process 3 of 3 times.
