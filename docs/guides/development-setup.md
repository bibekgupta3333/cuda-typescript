# Development setup

## Prerequisites

| Tool                                 | Version                       | Notes                                                                            |
| ------------------------------------ | ----------------------------- | -------------------------------------------------------------------------------- |
| [fnm](https://github.com/Schniz/fnm) | any                           | Reads `.node-version` (`26`)                                                     |
| Node.js                              | 26 LTS (supported: >= 24)     | `fnm install 26`                                                                 |
| pnpm                                 | 11.x (`packageManager` field) | Node 25+ no longer bundles corepack: `npm i -g pnpm` or the standalone installer |
| macOS: Xcode Command Line Tools      | current                       | For the Metal addon (`xcode-select --install`); full Xcode not needed            |
| NVIDIA host: driver                  | CUDA 12.x or 13.x capable     | Plus NVRTC (pip `nvidia-cuda-nvrtc` or toolkit) to compile kernels               |

## First run

```sh
cd cuda-typescript
fnm use            # Node 26, from .node-version
pnpm install
pnpm check         # format check, link check, lint, build, test
```

On macOS, build the Metal addon to run the Metal hardware tests (they skip without it):

```sh
pnpm build:native  # node-gyp with Command Line Tools; prints "skipped" on other platforms
```

`pnpm install` never compiles it, so installs work the same on Linux and Windows.

To switch Node automatically when you `cd` in, add `eval "$(fnm env --use-on-cd)"` to your shell profile.

## Everyday commands

| Command                                           | What it does                                               |
| ------------------------------------------------- | ---------------------------------------------------------- |
| `pnpm build`                                      | `tsc -b`: builds every package in dependency order         |
| `pnpm build:native`                               | Builds the Metal addon (macOS only)                        |
| `pnpm test:hw:metal`                              | Builds the addon, then a hardware run with coverage        |
| `pnpm test`                                       | All Vitest projects                                        |
| `pnpm test:coverage`                              | Tests with coverage gates                                  |
| `pnpm test:packaging`                             | Pack, lint, clean-install and import every package         |
| `pnpm vitest run --project @cuda-typescript/core` | Tests for one package                                      |
| `pnpm vitest run packages/core/test/foo.test.ts`  | One test file                                              |
| `pnpm vitest run -t "vectorAdd"`                  | Tests whose name matches                                   |
| `pnpm lint` / `pnpm lint:fix`                     | ESLint (type-aware)                                        |
| `pnpm format`                                     | Prettier write                                             |
| `pnpm check:links`                                | Relative Markdown links and `#anchors` resolve             |
| `pnpm check`                                      | What CI runs (format, links, lint, build, tests, coverage) |
| `pnpm changeset`                                  | Record a change for the next release                       |

## Adding a package

1. Create `packages/<dir>/` with `package.json`, `tsconfig.json`, `README.md`
   and `src/index.ts`, copying the shape of an existing package (exports with the
   `@cuda-typescript/source` condition, `engines`, `files`).
2. Add it to the root `tsconfig.json` `references`, and to dependants'
   `references`.
3. Add it to `docs/architecture/overview.md` and the WBS.

## Repository layout

```
packages/     publishable packages (see docs/architecture/overview.md)
examples/     runnable examples, each a private workspace package and Vitest project (vector-add)
docs/         all project documentation (index: docs/README.md)
agents/       agent roles and workflows (see AGENTS.md)
scripts/      repository scripts, each a private workspace package run by Node directly (check-links, test-packaging)
.changeset/   pending release notes
```
