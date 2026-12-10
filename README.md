# cuda-typescript

Typed GPU compute for Node.js: one TypeScript API, two backends.

| Backend         | Hardware                     | How it talks to the GPU                                                                                         |
| --------------- | ---------------------------- | --------------------------------------------------------------------------------------------------------------- |
| **CUDA**        | NVIDIA GPUs (Linux, Windows) | FFI bindings to the CUDA Driver API and NVRTC through [koffi](https://koffi.dev), no compiler needed at install |
| **Metal / MPS** | Apple Silicon (macOS)        | An Objective-C++ N-API addon; Metal Shading Language compiled at runtime                                        |

The design follows NVIDIA's [`cuda-python`](https://github.com/NVIDIA/cuda-python): library discovery,
low-level bindings, and an idiomatic core API on top.

> **Status: early development.** Nothing is published to npm yet and the API is
> marked experimental. The Metal backend runs real kernels on Apple Silicon today;
> the CUDA bindings are built and tested against fakes, and still need a run on an
> NVIDIA GPU.

## What works today

| Area     | State                                                                                                                                                                  |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Core API | Draft contracts (`Backend`, `Device`, `Stream`, `Buffer`, `Program`, `Kernel`), typed errors, resource lifecycle with `using`, launch-config checks, backend selection |
| Metal    | Devices, shared buffers, runtime MSL compilation, ordered streams, non-blocking completion; verified on an Apple M4 Pro                                                |
| CUDA     | Library discovery (pip wheels, conda, CUDA Toolkit, system), Driver API and NVRTC bindings, result-code tables, driver version checks; not yet run on an NVIDIA GPU    |
| Not yet  | The `cuda-typescript` umbrella package, a `CudaBackend`, published packages, prebuilt Metal binaries                                                                   |

## Example

Vector add on Metal with the current API:

```ts
import { Program } from '@cuda-typescript/core';
import { MetalBackend } from '@cuda-typescript/metal';

const source = `
#include <metal_stdlib>
using namespace metal;
kernel void vectorAdd(device const float* a [[buffer(0)]],
                      device const float* b [[buffer(1)]],
                      device float* c       [[buffer(2)]],
                      constant uint& n      [[buffer(3)]],
                      uint i [[thread_position_in_grid]]) {
  if (i < n) c[i] = a[i] + b[i];
}`;

const backend = new MetalBackend();
const availability = await backend.isAvailable();
if (!availability.available) throw new Error(availability.reason);

const n = 1 << 20;
const device = backend.device(0);
using kernel = await device.compile(new Program({ metal: source }, { entryPoint: 'vectorAdd' }));
using stream = device.createStream();
using a = device.allocate(n * 4);
using b = device.allocate(n * 4);
using c = device.allocate(n * 4);

await a.write(new Float32Array(n).fill(1));
await b.write(new Float32Array(n).fill(2));
stream.launch(kernel, { grid: Math.ceil(n / 256), block: 256 }, a, b, c, { type: 'u32', value: n });
await stream.synchronize();

const result = await c.read(new Float32Array(n)); // every element is 3
```

The goal is one entry point that picks CUDA on NVIDIA and Metal on Apple Silicon:

```ts
import { getBackend } from 'cuda-typescript'; // planned

const backend = await getBackend();
```

## Design principles

- **Never block the event loop.** Anything that waits on the GPU returns a Promise.
- **Native errors are never swallowed.** Every failure is a typed `GpuError` subclass that keeps the native code (`CUresult`, `NSError` domain and code).
- **Explicit resource lifetimes.** Resources work with `using`; `dispose()` is idempotent and never throws. A leak is preferred to a use-after-free.
- **Hardware is never mocked into a pass.** GPU tests skip without a GPU and fail in hardware mode if it is missing; error paths are tested through fault injection.

## Packages

| Package                                                    | Role                                                            |
| ---------------------------------------------------------- | --------------------------------------------------------------- |
| [`@cuda-typescript/core`](packages/core)                   | Backend-agnostic contracts, errors, lifecycle, backend registry |
| [`@cuda-typescript/metal`](packages/metal)                 | Metal backend and its native addon                              |
| [`@cuda-typescript/cuda-bindings`](packages/cuda-bindings) | CUDA library discovery and Driver API / NVRTC bindings          |
| [`@cuda-typescript/cuda`](packages/cuda)                   | CUDA backend (in progress)                                      |
| [`cuda-typescript`](packages/cuda-typescript)              | Umbrella package (in progress)                                  |
| [`@cuda-typescript/test-kit`](packages/test-kit)           | Private test utilities: CPU references, tolerances, arbitraries |

## Requirements

- Node.js 24 or later (development uses Node 26 via [fnm](https://github.com/Schniz/fnm)) and pnpm
- **Metal:** a Mac with Apple Silicon and the Xcode Command Line Tools
- **CUDA:** an NVIDIA GPU with a CUDA 12 or 13 driver; the CUDA runtime libraries can come from pip wheels, conda or the CUDA Toolkit

## Development

```sh
fnm use
pnpm install
pnpm check            # format, lint, link check, build, tests with coverage
pnpm build:native     # build the Metal addon (macOS only)
pnpm test:hw:metal    # run every test on a real Metal device
```

The [development setup guide](docs/guides/development-setup.md) covers the details, the
[testing guide](docs/guides/testing.md) explains the test layers, and all documentation is
indexed in [docs/README.md](docs/README.md). Architecture decisions are recorded in
[docs/adr](docs/adr/README.md).

## License

Not yet chosen; all packages are currently unlicensed.
