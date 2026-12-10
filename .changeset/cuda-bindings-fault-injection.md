---
'@cuda-typescript/cuda-bindings': patch
---

Add the workspace-only test export `@cuda-typescript/cuda-bindings/testing` with `FakeCudaDriver`, a no-GPU fake of the full Driver API interface for fault injection (WBS 10.5b). The export maps only the `@cuda-typescript/source` condition to files that aren't published, and `publishConfig.exports` leaves it out of the packed manifest, so the published API is unchanged.
