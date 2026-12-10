# @cuda-typescript/test-kit

Test utilities shared by every package. The package is private (`"private": true`) and never published, so changes to it need no changeset.

Status: scaffold (WBS 1.12) plus numerical utilities (WBS 10.4). It is a Vitest project like every other package and resolves workspace packages from `src/`. See [the WBS](../../docs/plan/wbs.md) for the plan and [the testing guide](../../docs/guides/testing.md) for how tests are written.

## Contents

| WBS  | Content                                                                                                                     | Source           |
| ---- | --------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| 10.4 | CPU references: `vectorAdd`, `matmul`                                                                                       | `src/reference/` |
| 10.4 | Tolerance comparison: `ulpDistance`, `UlpTolerance`, `RelAbsTolerance`, `assertClose`, `compareClose`, `DEFAULT_TOLERANCES` | `src/numeric/`   |
| 10.4 | Deterministic data: `SeededRandom` (xoshiro128\*\*), `randomFloats`, `specialFloats`                                        | `src/data/`      |

The [testing guide](../../docs/guides/testing.md#numerical-correctness) documents how to use them and the default tolerances.

## Planned contents

| WBS          | Content                                                                     |
| ------------ | --------------------------------------------------------------------------- |
| 2.6, 2.7     | Shared backend suite and the fake in-memory backend it is developed against |
| 2.8          | Hardware gating: `hasCuda()`, `hasMetal()`                                  |
| 10.3         | fast-check arbitraries (dims, sizes, dtypes, paths)                         |
| 10.5a, 10.5b | Fault-injection harnesses for Metal and CUDA                                |

Packages use it only from their tests (as a `devDependency`), never from `src/`, so it never ships inside a published package.
