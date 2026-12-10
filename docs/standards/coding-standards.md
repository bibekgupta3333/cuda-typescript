# Coding standards

These rules apply to all TypeScript in `packages/`, `examples/` and `scripts/`.
`eslint.config.js` enforces as many of them as it can. To change a rule, change
this document first, then the lint config, in the same PR.

## Paradigm: about 80% object-oriented, 20% functional

Use classes where something has **identity, state or a lifetime**. Use pure
functions where something is a **transformation**. Choose by what the code is:

| Use classes for (about 80%)                                                            | Use pure functions and immutable data for (about 20%)    |
| -------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Anything that owns a native handle: `Device`, `Stream`, `Buffer`, `Kernel`, `GpuEvent` | Validating and normalizing input: `Dim3`, `LaunchConfig` |
| Backends and the `BackendRegistry`                                                     | Kernel-argument packing and type mapping                 |
| Error hierarchy (`GpuError` and its subclasses)                                        | Result-code → name tables, version parsing               |
| Library loaders and bindings facades                                                   | Pathfinder candidate-path generation                     |
| Value objects with behavior (`Program`)                                                | Data-only types: `readonly` interfaces, frozen objects   |

### Object-oriented rules

- **Contracts first:** core defines abstract classes/interfaces; backends
  implement them (Strategy). Code depends on contracts, never on a specific backend.
- **Factories, not constructors, for resources:** users call
  `device.createStream()` and `device.allocate()`; backend classes are not
  exported for direct construction.
- **One lifecycle base class:** every native resource extends `NativeResource`
  (template method: subclasses implement `releaseNative()` only). Never repeat
  dispose logic.
- **Encapsulation:** native handles live in ES private fields (`#handle`);
  public members declare `public`/`protected`/`private` explicitly (lint rule).
- **Composition over inheritance** beyond one level of `extends` from a core
  base class. Prefer `readonly` fields (lint rule).
- **SOLID:** small classes with one reason to change; register new backends and
  capabilities through the registry rather than by editing `switch`es.

### Functional rules

- Pure functions: no I/O, no hidden state, no mutation of arguments
  (`no-param-reassign` with props).
- Data is immutable by default: `readonly` properties, `ReadonlyArray`,
  `Object.freeze` for value objects returned to users.
- Prefer expressions (`map`/`filter`/`reduce`) to index loops, except in
  measured hot paths.
- Keep functions small and composable; avoid more than three positional
  parameters (use an options object).

## DRY

- **One source of truth** for every table: result codes, dtypes, capabilities.
  Generate tables when possible (WBS 8.0); never hand-copy them.
- **Shared behavior lives once:** lifecycle in `NativeResource`, status
  checking in one `check()` per bindings library, backend behavior tests in the
  shared suite (`packages/test-kit`).
- **Config extends a base:** `tsconfig.base.json`, `tsconfig.test.json`, root
  ESLint/Prettier/Vitest configs. Packages override only what differs.
- **Rule of three:** duplicate once if you must; extract on the third copy.
  Don't build abstractions for things that might happen.

## Modules and naming

- ESM only, named exports only (no `export default`). One public class per file.
- Code that calls a real native library lives only in thin `*.native.ts`
  adapters (no logic) behind an injected interface (WBS 10.15).
- Files are `kebab-case.ts`; classes `PascalCase`; functions and variables
  `camelCase`; constants for fixed tables `UPPER_SNAKE_CASE`.
- Each package has exactly one public entry point, `src/index.ts`. Anything it doesn't export is
  internal.
- Import types with `import type` (lint rule); use `.js` extensions in relative
  imports (NodeNext).
- Exception: `scripts/` are not built. Node runs their `.ts` files directly by
  type stripping, so relative imports use `.ts` extensions and only erasable
  syntax is allowed (no enums, namespaces or parameter properties). Their
  `tsconfig.json` sets `allowImportingTsExtensions` and `erasableSyntaxOnly`.

## Errors and lifecycle

- Never swallow an error or return a value that looks like success. Throw a typed `GpuError` subclass
  that keeps the native code and API name, and chain causes with `{ cause }`.
- `dispose()` is idempotent and never throws; it reports failures with
  `process.emitWarning`. Using a disposed resource throws `DisposedError`.
- A leak is preferred to a use-after-free: if cleanup state is uncertain, don't
  free.

## Async

- Anything that waits on the GPU returns a `Promise` ([ADR 0008](../adr/0008-async-gpu-synchronization.md)).
- No floating promises (lint rule). No blocking calls on the event loop.

## Comments and docs

- Every public export has TSDoc: what it does, its units (bytes, elements) and
  what it throws.
- Comments explain _why_, not _what_.

## Tests

- Tests live in each package's `test/` folder as `*.test.ts`, using Vitest.
- Tests that need hardware are gated with `describe.runIf(hasCuda())` /
  `hasMetal()` ([testing guide](../guides/testing.md)).
- Behavior shared by all backends is tested once, in the shared suite.
- Design for testability: inject native layers (bindings, addon) through
  interfaces so every error path is testable with fakes, without a GPU.
- Test requirements and coverage targets: [WBS Definition of Done](../plan/wbs.md#definition-of-done).
