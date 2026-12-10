# cuda-typescript

Typed GPU compute for Node.js with one API and two backends:

- **CUDA** for NVIDIA GPUs on Linux and Windows
- **Metal / Metal Performance Shaders** for Apple Silicon

> Status: early foundation. Nothing is published yet, and the API below is a
> design target.

Planned usage:

```ts
import { getBackend, Program } from 'cuda-typescript';

const backend = await getBackend(); // CUDA on NVIDIA, Metal on Apple Silicon
using device = backend.device(0); // throws if the ordinal is out of range
using stream = device.createStream();
const kernel = await device.compile(new Program({ cuda: cudaSource, metal: mslSource }));
// allocate buffers, stream.launch(kernel, { grid, block }, a, b, c, n), await stream.synchronize()
```

## Development

```sh
fnm use && pnpm install && pnpm check
```

The [development setup guide](docs/guides/development-setup.md) covers the details; all documentation is indexed in
[docs/README.md](docs/README.md).
