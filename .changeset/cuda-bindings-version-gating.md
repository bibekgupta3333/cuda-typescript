---
'@cuda-typescript/cuda-bindings': minor
---

Add driver version and feature gating (WBS 3.7): `decodeCudaVersion` (12080 → 12.8), `checkDriverVersion` / `readDriverVersion` with a CUDA 12.0 minimum, `DRIVER_FEATURES` with `driverSupports` / `requireDriverFeature` (for example `memoryPools`, CUDA 11.2), the CUBIN/PTX driver requirements across CUDA 12.x and 13.x (`minimumDriverForImage`, `requireLoadableImage`), and `UnsupportedDriverError`, which names the driver's version and the one required. Not yet verified against a real driver.
