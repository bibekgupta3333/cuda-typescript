---
'@cuda-typescript/metal': minor
---

Add the Metal walking skeleton (WBS W2), `@experimental`: `MetalBackend` implementing the draft core contracts (devices, shared-storage buffers, runtime MSL compile, streams with `launch` and `synchronize`) and `MetalError`, over an Objective-C++ N-API addon built with `pnpm build:native` on macOS. The native module is injected through the exported `MetalNative` interface, whose `CompletionRecord` matches the native struct for fault injection. On other platforms, or without the built addon, the package imports cleanly and `isAvailable()` explains why it is unavailable.
