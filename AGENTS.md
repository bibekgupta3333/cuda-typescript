# cuda-typescript: agent instructions

Typed GPU compute for Node.js: one TypeScript API, two backends: **CUDA**
(NVIDIA) and **Metal/MPS** (Apple Silicon). The design follows NVIDIA's
`cuda-python` (discovery, bindings, core layers); a reference clone is at
`../cuda-python`.

Status: foundation (milestone M0). The plan of record is
[`docs/plan/wbs.md`](docs/plan/wbs.md).

## Read before working

- [`docs/README.md`](docs/README.md): index of all docs and the maintenance rules
- [`docs/architecture/overview.md`](docs/architecture/overview.md) and
  [`backend-contract.md`](docs/architecture/backend-contract.md)
- [`docs/standards/coding-standards.md`](docs/standards/coding-standards.md):
  about 80% OOP / 20% functional, DRY
- [`MEMORY.md`](MEMORY.md): decisions and gotchas
- The role file in [`agents/roles/`](agents/README.md) for the package you're changing

## Commands

Use Node 26 via fnm (`fnm use` reads `.node-version`) and pnpm.

```sh
pnpm install
pnpm check                                      # format check + link check + lint + build + test (what CI runs)
pnpm check:links                                # relative Markdown links and #anchors resolve
pnpm build                                      # tsc -b, dependency order
pnpm build:native                               # Metal addon (macOS only; install never compiles it)
pnpm test                                       # all Vitest projects
pnpm test:coverage                              # with coverage gates (part of pnpm check)
pnpm test:hw:metal                              # builds the addon, hardware run on Apple Silicon (also test:hw:cuda)
pnpm test:packaging                             # build, pack, publint + attw, npm-install and import each tarball
pnpm vitest run --project @cuda-typescript/core # one package
pnpm vitest run path/to/file.test.ts -t "name"  # one file / one test
pnpm lint:fix && pnpm format
pnpm changeset                                  # record a package change
```

## Package map

| Package                    | Role                                                                                               |
| -------------------------- | -------------------------------------------------------------------------------------------------- |
| `packages/core`            | Contracts, `NativeResource` lifecycle, errors, registry. No native code; never imports a backend.  |
| `packages/cuda-bindings`   | Runtime discovery + koffi FFI bindings: CUDA Driver API, NVRTC                                     |
| `packages/cuda`            | `CudaBackend` implementing core                                                                    |
| `packages/metal`           | `MetalBackend` + Objective-C++ N-API addon in `native/`                                            |
| `packages/cuda-typescript` | Umbrella: re-exports core, registers available backends                                            |
| `packages/test-kit`        | Private, test-only: shared backend suite, fake backend, fakes for fault injection, hardware gating |
| `scripts/check-links`      | Private repo script (`pnpm check:links`): checks relative Markdown links and anchors               |
| `scripts/test-packaging`   | Private repo script (`pnpm test:packaging`): packs, lints, installs and imports each package       |

Workspace packages resolve each other from `src/` through the
`@cuda-typescript/source` export condition (tests need no build).

## Non-negotiable rules

- Never swallow or replace a native error code; throw a typed `GpuError` subclass.
- `dispose()` is idempotent and never throws. A leak is preferred to a use-after-free.
- Never block the event loop: anything that waits on the GPU returns a Promise.
- A contract change updates both backends (or adds a capability), the shared
  suite, and `docs/architecture/backend-contract.md`.
- Every change ships with tests that meet the WBS Definition of Done
  (`docs/plan/wbs.md`): error paths tested through fault injection, coverage gates
  never lowered, hardware tasks verified on real hardware.
- Tests that need a GPU skip without one; never mock hardware into a pass.
  This Mac (Apple M4 Pro) verifies Metal only; CUDA needs an NVIDIA host.
- Docs, WBS status, `MEMORY.md` and a changeset are updated in the same change
  as the code ([workflow](agents/workflows/implement-wbs-task.md)).
- Record new decisions as ADRs in `docs/adr/`.
- Don't hand-edit generated files (once WBS 8.x lands they carry a seal).
