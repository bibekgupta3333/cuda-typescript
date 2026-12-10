---
'@cuda-typescript/metal': patch
---

Harden the Metal walking skeleton's error paths, found by the fault-injection harness (WBS 10.5a):

- `synchronize()` and copies that wait for a launch reject with `MetalError` when the completion channel can't be ref'd; a failed unref afterwards is emitted as a warning and no longer replaces the result.
- A completion handler that throws no longer strands the other completions of its batch.
- When reading a device name fails, a failed release of that device handle is reported as a warning and no longer replaces the name error.
- The addon checks each block dimension against the device's `maxThreadsPerThreadgroup` before multiplying them (a 64-bit product could wrap), rejects buffer-handle arguments that aren't integers from 1 to 2^32 - 1, and allocates each completion record before committing, so a completion is never lost to out-of-memory.
