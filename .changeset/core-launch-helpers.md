---
'@cuda-typescript/core': minor
---

Add the pure launch helpers (WBS 2.4), all `@experimental`: `normalizeLaunchConfig(config, limits?)` now checks device and kernel `LaunchLimits` and the shared 32-bit bounds (`MAX_LAUNCH_DIMENSION`, `MAX_SHARED_MEMORY_BYTES`), and the new `packKernelArgs(args)` checks kernel arguments and encodes scalars (`i32`, `u32`, `f32`, `f64`, `u64`) into a frozen descriptor list for backends. `SCALAR_TYPES` lists the scalar types. Launch dimensions above `2^32 - 1` and an explicit `null` `sharedMemoryBytes` are now rejected.
