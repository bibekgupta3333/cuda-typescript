# Reference repositories and what we borrow

Researched: 2026-12-09.

| Repository                                                              | Pattern borrowed                                                                                                                                                                                 |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [NVIDIA/cuda-python](https://github.com/NVIDIA/cuda-python)             | Three layers (pathfinder, bindings, core); runtime library loading; error and lifecycle rules; `AGENTS.md` at the root with `CLAUDE.md` loading it. See [cuda-python.md](cuda-python.md).        |
| [tensorflow/tfjs](https://github.com/tensorflow/tfjs)                   | **Backend packages behind one core API** (`tfjs-core` + `tfjs-backend-webgl` / `-webgpu` / `-wasm` / `tfjs-node-gpu`); backend registry with priorities; one test suite every backend must pass. |
| [microsoft/onnxruntime](https://github.com/microsoft/onnxruntime) `js/` | `common` / `node` / `web` packages sharing typed contracts; execution providers chosen at runtime.                                                                                               |
| [vitejs/vite](https://github.com/vitejs/vite)                           | pnpm workspace layout (`packages/`, `docs/`, `playground/`), root-level tooling config, Vitest projects.                                                                                         |
| [prisma/prisma](https://github.com/prisma/prisma)                       | Platform-specific native artifacts shipped beside a TypeScript API; publishing many packages from one monorepo.                                                                                  |
| [changesets/changesets](https://github.com/changesets/changesets)       | Versioning and changelogs per package for multi-package repos.                                                                                                                                   |

## Decisions these informed

- pnpm workspaces + TypeScript project references + Vitest projects + changesets
  ([ADR 0001](../adr/0001-monorepo-pnpm-workspaces.md)).
- Core contracts + backend packages + registry, as in tfjs ([architecture overview](../architecture/overview.md)).
- A shared test suite every backend must pass ([WBS 2.6](../plan/wbs.md)).
- `AGENTS.md` as the tool-neutral agent guide, with `CLAUDE.md` loading it
  ([ADR 0007](../adr/0007-agent-documentation.md)).

## Considered, not adopted

- **Turborepo / Nx:** not needed at five packages; `tsc -b` already builds packages in
  dependency order and skips unchanged ones. Revisit if builds slow down.
- **oxlint / Biome (Vite moved to oxlint):** faster, but typescript-eslint's
  type-aware rules enforce our coding standards
  ([ADR 0005](../adr/0005-toolchain.md)).
- **Bundlers (tsdown/tsup):** libraries ship plain ESM from `tsc`; nothing to bundle.
