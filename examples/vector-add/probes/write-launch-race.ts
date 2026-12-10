/**
 * Probe, not a test: how much of an unawaited `Buffer.write` does a launch see?
 *
 * Records the evidence for the "copies are not ordered against launches" lesson in
 * docs/architecture/backend-contract.md (WBS W3). The outcome depends on timing (GPU
 * warm-up, copy speed, scheduling), so no test asserts it. WBS 2.1 decides the rule
 * and 2.6 tests it.
 *
 * Run on a Mac after `pnpm build && pnpm build:native`:
 *   pnpm --filter @cuda-typescript/example-vector-add probe:write-launch-race [runs] [MiB]
 *
 * Each run zeroes `a`, warms the GPU with one launch, then starts writing ones into
 * `a` without awaiting and launches `c = a + b` (b is zero) at once. It prints the
 * fraction of `c` that saw the write: 100% means the launch waited for the write.
 */
import { MetalBackend } from '@cuda-typescript/metal';

import { VECTOR_ADD } from '../src/vector-add-program.ts';

const BLOCK = 256;
const runs = Number(process.argv[2] ?? 3);
const mebibytes = Number(process.argv[3] ?? 256);
const elements = (mebibytes * 1024 * 1024) / Float32Array.BYTES_PER_ELEMENT;

const backend = new MetalBackend();
const availability = await backend.isAvailable();
if (!availability.available) {
  console.error(`Metal unavailable: ${availability.reason}`);
  process.exit(1);
}

using device = backend.device(0);
using kernel = await device.compile(VECTOR_ADD);
using stream = device.createStream();
using a = device.allocate(elements * Float32Array.BYTES_PER_ELEMENT);
using b = device.allocate(elements * Float32Array.BYTES_PER_ELEMENT);
using c = device.allocate(elements * Float32Array.BYTES_PER_ELEMENT);
const ones = new Float32Array(elements).fill(1);
const zeros = new Float32Array(elements);
const launch = () => {
  stream.launch(kernel, { grid: Math.ceil(elements / BLOCK), block: BLOCK }, a, b, c, {
    type: 'u32',
    value: elements,
  });
};

console.log(`Metal, ${String(mebibytes)} MiB buffers, ${String(runs)} runs`);
for (let run = 1; run <= runs; run += 1) {
  await Promise.all([a.write(zeros), b.write(zeros)]);
  launch(); // warm the GPU
  await stream.synchronize();
  const pending = a.write(ones); // deliberately not awaited before the launch
  launch();
  await stream.synchronize();
  await pending;
  const result = await c.read(new Float32Array(elements));
  const saw = result.reduce((count, value) => count + (value === 1 ? 1 : 0), 0);
  console.log(
    `run ${String(run)}: ${String(saw)} of ${String(elements)} elements saw the write (${((100 * saw) / elements).toFixed(1)}%)`,
  );
}
