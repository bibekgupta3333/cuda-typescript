import type { FloatDType } from './float-dtype.js';
import { RelAbsTolerance } from './rel-abs-tolerance.js';
import type { Tolerance } from './tolerance.js';
import { UlpTolerance } from './ulp-tolerance.js';

/** Operations that have a CPU reference in the test-kit. */
export type ReferenceOperation = 'vectorAdd' | 'matmul';

/**
 * Starting tolerances per operation and dtype, documented in `docs/guides/testing.md`.
 * WBS 10.9 tunes them against both backends; change the guide and this table together.
 *
 * - `vectorAdd`: IEEE 754 addition is correctly rounded on CUDA and Metal, and the reference
 *   rounds the same way, so results must match exactly (subnormal inputs excepted: Metal may
 *   flush them to zero, and the generators do not produce them).
 * - `matmul`: the reference accumulates in f64 and rounds once, while a GPU accumulates in the
 *   element dtype in its own order. Bounds assume inputs in [-1, 1] and inner dimension k <= 1024.
 *   Metal has no f64, so the f64 row applies to CUDA only.
 */
export const DEFAULT_TOLERANCES: Readonly<
  Record<ReferenceOperation, Readonly<Record<FloatDType, Tolerance>>>
> = Object.freeze({
  vectorAdd: Object.freeze({
    f32: new UlpTolerance(0),
    f64: new UlpTolerance(0),
  }),
  matmul: Object.freeze({
    f32: new RelAbsTolerance({ rtol: 1e-4, atol: 1e-4 }),
    f64: new RelAbsTolerance({ rtol: 1e-12, atol: 1e-12 }),
  }),
});
