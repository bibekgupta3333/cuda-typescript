# @cuda-typescript/test-kit

Test utilities shared by every package. The package is private (`"private": true`) and never published, so changes to it need no changeset.

Status: scaffold (WBS 1.12) with fast-check arbitraries and `assertProperty` (WBS 10.3) and numerical utilities (WBS 10.4). It is a Vitest project like every other package and resolves workspace packages from `src/`. See [the WBS](../../docs/plan/wbs.md) for the plan and [the testing guide](../../docs/guides/testing.md) for how tests are written.

## Contents

| WBS   | Content                                                                                                                     | Source           |
| ----- | --------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| 10.4  | CPU references: `vectorAdd`, `matmul`                                                                                       | `src/reference/` |
| 10.4  | Tolerance comparison: `ulpDistance`, `UlpTolerance`, `RelAbsTolerance`, `assertClose`, `compareClose`, `DEFAULT_TOLERANCES` | `src/numeric/`   |
| 10.4  | Deterministic data: `SeededRandom` (xoshiro128\*\*), `randomFloats`, `specialFloats`                                        | `src/data/`      |
| 10.5a | Fault injection: `FaultPlan` (which native calls fail, call log, fault points, `assertAllFired`), `causeChain`              | `src/faults/`    |

The [testing guide](../../docs/guides/testing.md#numerical-correctness) documents how to use them and the default tolerances, and [its fault-injection section](../../docs/guides/testing.md#fault-injection) how to use `FaultPlan`. The backend fakes that own a plan live with their backends, not here, so the test-kit never depends on a backend package ([ADR 0010](../../docs/adr/0010-fault-injection-harness-split.md)).

## Planned contents

| WBS      | Content                                                                     |
| -------- | --------------------------------------------------------------------------- |
| 2.6, 2.7 | Shared backend suite and the fake in-memory backend it is developed against |
| 2.8      | Hardware gating: `hasCuda()`, `hasMetal()`                                  |
| 10.3     | fast-check arbitraries (dims, sizes, dtypes, paths)                         |
| 10.5b    | CUDA fault injection on `FaultPlan` (the fake bindings live with CUDA)      |

## Property-based testing (WBS 10.3)

| Export                                                 | What it is                                                    |
| ------------------------------------------------------ | ------------------------------------------------------------- |
| `arbSafeInteger`, `arbByteSize`                        | Integers beyond 32 bits; sizes in bytes                       |
| `arbDimension`, `arbDim3`, `arbNormalizedDim3`         | Launch dimensions in every `Dim3` form                        |
| `arbLaunchLimits`, `arbLaunchConfigWithin`             | Device and kernel limits, and launch configs that fit them    |
| `arbScalarType`, `arbScalarArg`                        | Scalar dtypes and valid scalar kernel arguments               |
| `assertProperty`, `propertyParameters`, `PROPERTY_ENV` | `fc.assert` that replays a failure from `FC_SEED` / `FC_PATH` |

How to replay a failing seed: [testing guide](../../docs/guides/testing.md#reproducing-a-failure).

Packages use it only from their tests (as a `devDependency`), never from `src/`, so it never ships inside a published package.
