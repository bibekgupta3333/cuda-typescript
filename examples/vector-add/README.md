# vector-add example

Adds two vectors of 2^20 `f32` elements on the GPU and checks every element
against the CPU. It runs on Metal (Apple Silicon) through the draft core API
(WBS W3); WBS 5.3 adds the CUDA C++ source, and WBS 5.1 picks the backend
through the umbrella package instead of naming `MetalBackend`.

Private workspace package, never published.

## Run it

On a Mac, from the repository root:

```sh
pnpm build && pnpm build:native                        # the example imports the built packages
pnpm --filter @cuda-typescript/example-vector-add start
# vectorAdd: 1048576 elements on metal match the CPU
```

Node runs `src/start.ts` directly by stripping types, so relative imports name
the `.ts` file. Elsewhere it exits with code 1 and prints a
`BackendUnavailableError` that says why Metal can't run.

## What it shows

`main()` in [`src/main.ts`](src/main.ts) is the whole program:

1. `backend.device(0)`: throws `BackendUnavailableError` with the reason when
   the backend can't run, so no separate `isAvailable()` check is needed.
2. `device.compile(VECTOR_ADD)`: the MSL source in
   [`src/vector-add-program.ts`](src/vector-add-program.ts) is compiled at runtime.
3. Allocate three buffers and **await** both writes before launching: a launch
   does not wait for pending writes to its buffers.
4. `stream.launch(kernel, { grid, block }, a, b, c, { type: 'u32', value: n })`:
   `grid` counts blocks, so it is `Math.ceil(n / block)` and the kernel checks
   `i < n`. Arguments bind by position, so the scalar `n` is `[[buffer(3)]]`.
5. `stream.synchronize()`, then `read`: the read would wait for the launch
   anyway, but only `synchronize()` reports a launch failure.
6. `verifyVectorAdd` ([`src/verify-vector-add.ts`](src/verify-vector-add.ts))
   compares every element with `Math.fround(a[i] + b[i])` and throws on the
   first mismatch. IEEE 754 addition is correctly rounded on both sides, so the
   match is exact.

Kernels, streams and buffers are declared with `using`, so they are released on
the error path too. The device is disposed only when `main()` created the
backend; see the
[walking-skeleton lessons](../../docs/architecture/backend-contract.md#walking-skeleton-lessons-wbs-w3)
for why.

## Write/launch probe

[`probes/write-launch-race.ts`](probes/write-launch-race.ts) shows what step 3
guards against: it launches while a write is still in progress and prints how
much of the write the kernel saw. The result depends on timing, so it is a
probe, not a test:

```sh
pnpm --filter @cuda-typescript/example-vector-add probe:write-launch-race 5 256   # runs, MiB
```

## Smoke test

`pnpm vitest run --project @cuda-typescript/example-vector-add`. Following the
WBS 10.10 convention, the test calls the exported `main()`, which verifies its
own output, and checks the result again against the test-kit CPU reference
(`vectorAdd`, `assertClose`, `DEFAULT_TOLERANCES`). The GPU tests skip with the
reason when Metal is unavailable (Linux and Windows CI) and fail instead under
`pnpm test:hw:metal`. Argument checks and the unavailable-backend path run on
every host.
