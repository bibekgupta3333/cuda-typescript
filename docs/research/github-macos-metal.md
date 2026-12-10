# Metal compute on GitHub-hosted macOS runners

Researched: 2026-12-09 (WBS 10.16; runs at 2026-12-10 04:36 UTC). Method: the Swift probe in
[`scripts/metal-probe/probe.swift`](../../scripts/metal-probe/probe.swift), run by
[`.github/workflows/metal-probe.yml`](../../.github/workflows/metal-probe.yml) on
every standard (free) hosted macOS label listed in
[actions/runner-images](https://github.com/actions/runner-images) on that date.
Two runs on PR #7: `48473214636` and `48473425400` (the second added the MPS
check). The paid `-large` / `-xlarge` labels were not probed.

The probe prints the default `MTLDevice` and its capabilities, compiles a
vectorAdd kernel from MSL source at runtime (`newLibraryWithSource`), runs it
three times on 1M floats in shared buffers and checks every element against a
CPU reference. It exits non-zero on any failure.

## Result

**Every hosted macOS runner has a Metal device and runs compute correctly.**
The device is always `Apple Paravirtual device` (Apple's paravirtualized
graphics in a macOS VM), never real GPU hardware.

| Label            | Image (version)                | Arch   | Host CPU (VM)         | OS     | Xcode / Swift | Device                   | Unified memory | Compute |
| ---------------- | ------------------------------ | ------ | --------------------- | ------ | ------------- | ------------------------ | -------------- | ------- |
| `macos-latest`   | macos-26-arm64 (20261130.0538) | arm64  | Apple M1 (Virtual), 3 | 26.7.2 | 26.6 / 6.3.3  | Apple Paravirtual device | true           | PASS    |
| `macos-26`       | macos-26-arm64 (20261130.0538) | arm64  | Apple M1 (Virtual), 3 | 26.7.2 | 26.6 / 6.3.3  | Apple Paravirtual device | true           | PASS    |
| `macos-15`       | macos-15-arm64 (20261130.0572) | arm64  | Apple M1 (Virtual), 3 | 15.8.2 | 16.4 / 6.1.2  | Apple Paravirtual device | true           | PASS    |
| `macos-26-intel` | macos-26 (20261208.0923)       | x86_64 | i7-8700B, 4           | 26.7.3 | 26.6 / 6.3.3  | Apple Paravirtual device | false          | PASS    |
| `macos-15-intel` | macos-15 (20261207.0896)       | x86_64 | i7-8700B, 4           | 15.8.3 | 16.4 / 6.1.2  | Apple Paravirtual device | false          | PASS    |

Reference: the same probe on an Apple M4 Pro (macOS 26.4, Command Line Tools,
Swift 6.2) reports `Apple M4 Pro` with every family up to `apple9`, `metal3`
and `metal4`.

### Capabilities

| Property                        | arm64 runners             | Intel runners                           | Apple M4 Pro (local) |
| ------------------------------- | ------------------------- | --------------------------------------- | -------------------- |
| `supportsFamily` true           | apple1-5, mac2, common1-3 | common1-2                               | all probed           |
| `supportsFamily` false          | apple6-9, metal3, metal4  | apple1-9, mac2, common3, metal3, metal4 | none                 |
| `maxThreadsPerThreadgroup`      | 1024x1024x1024            | 1024x1024x1024                          | 1024x1024x1024       |
| `maxThreadgroupMemoryLength`    | 32768                     | 65536                                   | 32768                |
| pipeline `threadExecutionWidth` | 32                        | 32                                      | 32                   |
| `recommendedMaxWorkingSetSize`  | 4778 MiB                  | 1024 MiB                                | 18186 MiB            |
| `maxBufferLength`               | 3584 MiB                  | 1024 MiB                                | 13639 MiB            |
| `supportsRaytracing`            | false                     | false                                   | true                 |
| `MPSSupportsMTLDevice`          | true                      | true                                    | true                 |
| Memory (VM or host)             | 7 GiB                     | 14 GiB                                  | 24 GiB               |

`metal4` is only probed on the macOS 26 images; the macOS 15 SDK (Xcode 16.4)
has no `MTLGPUFamily.metal4`.

`system_profiler SPDisplaysDataType` prints nothing on the arm64 runners; on the
Intel runners it reports "Apple Paravirtualized Graphics Device", VRAM 64 MB,
"Metal Support: Metal 2".

### Timings

Compile is `newLibraryWithSource` + `newComputePipelineState`. Runs are one
command buffer each (`commit` + `waitUntilCompleted`); "gpu" is
`gpuEndTime - gpuStartTime`. Two runs per runner (run 1 / run 2 of the workflow).

| Runner           | Compile + pipeline (ms) | First dispatch, wall / gpu (ms) | Warm dispatch, gpu (ms) |
| ---------------- | ----------------------- | ------------------------------- | ----------------------- |
| `macos-latest`   | 541 / 525               | 13.2 / 4.5, 8.1 / 5.6           | 1.0 to 5.2              |
| `macos-26`       | 448 / 286               | 7.8 / 6.7, 5.4 / 4.5            | 1.2 to 2.6              |
| `macos-15`       | 1218 / 549              | 12.3 / 6.0, 8.4 / 6.9           | 1.0 to 1.9              |
| `macos-26-intel` | 676 / 770               | 20.2 / 15.9, 27.8 / 22.4        | 1.1 to 2.1              |
| `macos-15-intel` | 3392 / 1046             | 124.7 / 90.9, 20.2 / 18.8       | 1.1 to 5.0              |
| Apple M4 Pro     | 53                      | 2.5 / 0.3                       | 0.17                    |

The whole `swift probe.swift` step (including compiling the Swift script) took
6 to 22 s; each job finished in 15 s to 1 min 16 s. arm64 jobs carried a GitHub
annotation that capacity constraints may cause longer queue times; in practice
they started within seconds.

## What this means

- **PR CI can exercise the Metal backend.** `hasMetal()` will be true on
  `macos-latest` in [`ci.yml`](../../.github/workflows/ci.yml) once the addon
  exists, so Metal-gated tests will run there instead of skipping. They must
  pass on the paravirtual device or check the capability they need.
- **It is not real hardware.** The device is a VM's paravirtual GPU, 6 to 30x
  slower than an M4 Pro on this kernel (warm dispatch) and with large run-to-run variance. It
  does not satisfy the Definition of Done's "verified on a real GPU", and
  benchmarks (6.4, 10.14) must not run there. Self-hosted Apple Silicon (9.3a)
  is still needed.
- **Feature gaps.** No `apple6`+ or `metal3` family on arm64 (no Intel runner
  has any `apple` family), so features that need them (for example simdgroup
  matrix functions, Apple7+) won't work there. Tests for such features must
  gate on `supportsFamily`, not only on `hasMetal()`.
- **Intel runners are not unified memory.** Shared buffers still worked, but
  `hasUnifiedMemory` is false and buffer limits are 1 GiB. Relevant to open
  question Q5 (Intel Macs in scope).
- **Runtime compile works with the runner's Xcode**, consistent with
  [Apple Metal and MPS](apple-metal-mps.md): no offline `metal` compiler needed.

## Not verified

- MPS kernels actually running (only `MPSSupportsMTLDevice` was checked).
- A Node N-API addon loading Metal on the runner (spike S2 covers the addon).
- `addCompletedHandler`, `MTLSharedEvent`, error paths (`MTLCommandBufferError`
  codes) on the paravirtual device.
- Paid larger runners (`macos-*-xlarge`, `macos-*-large`).
- Stability over time: runner images change weekly; re-run the
  `Metal probe` workflow (`workflow_dispatch`) and write a new dated note if the
  picture changes. `workflow_dispatch` only works once the workflow is on
  `main`; until then, a PR that touches the probe triggers it.
