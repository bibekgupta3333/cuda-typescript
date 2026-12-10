# test-packaging

Private repository script (WBS 10.11). Proves that what `pnpm publish` would
upload installs and imports in a clean project, on any OS, with or without a
GPU. What it checks and why is in the
[testing guide](../../docs/guides/testing.md#packaging-tests).

```sh
pnpm test:packaging    # from the repository root: builds, then runs src/main.ts
```

Output is one progress line per step, then one `FAIL <package>: <reason>` line
per problem. Exit codes: `0` every check passes, `1` a check failed, `2` a step
could not run at all (for example, `pnpm pack` failed). Set
`CUDA_TS_KEEP_PACKAGING_DIR=1` to keep the scratch directory (tarballs and
consumer projects) for debugging.

## Layout

| File                         | Role                                                                                                            |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `src/manifest.ts`            | Pure: export targets, entry specifiers, `workspace:` rewrite check, lockfile check, consumer `package.json`     |
| `src/packaging-suite.ts`     | `PackagingSuite`: runs every check through an injected `PackagingToolchain` and collects failures               |
| `src/node-toolchain.ts`      | `NodeToolchain`: the real toolchain (pnpm pack, publint, attw, npm install, a Node import per entry point)      |
| `src/command-runner.ts`      | `CommandRunner`: synchronous child processes; pnpm/npm through a shell on Windows (`.cmd` shims)                |
| `src/run-packaging-tests.ts` | `runPackagingTests`: scratch directory (kept with `CUDA_TS_KEEP_PACKAGING_DIR`), run, print failures, exit code |
| `src/main.ts`                | Entry point: always runs `runPackagingTests` (no `import.meta.main` guard, which is missing before Node 24.2)   |

publint and `@arethetypeswrong/cli` are pinned dev dependencies of this
package; `attw` runs with `pnpm exec` from here.

Node runs `src/main.ts` directly by type stripping (no build), so relative
imports use `.ts` extensions; see the
[coding standards](../../docs/standards/coding-standards.md#modules-and-naming).
Tests are in `test/` and run as the `@cuda-typescript/test-packaging` Vitest
project under the normal coverage gate. They use a fake toolchain and a fake
process runner, plus a few real Node and npm processes (no network).
