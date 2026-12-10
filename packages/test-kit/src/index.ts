/**
 * @cuda-typescript/test-kit (private, never published)
 *
 * Test utilities shared by every package: the shared backend suite (WBS 2.6), fake
 * backends for fault injection (2.7, 10.5a, 10.5b), hardware gating (2.8),
 * fast-check arbitraries (10.3) and CPU references with tolerance helpers (10.4).
 */
export const PACKAGE_NAME = '@cuda-typescript/test-kit';

// WBS 10.4: numerics, CPU references and deterministic data.
export {
  allocateFloats,
  dtypeOf,
  elementAt,
  FLOAT_DTYPES,
  type FloatArray,
  type FloatArrayOf,
  type FloatDType,
  type FloatDTypeInfo,
} from './numeric/float-dtype.js';
export { vectorAdd } from './reference/vector-add.js';
export { matmul, type MatmulShape } from './reference/matmul.js';
export { SeededRandom } from './data/seeded-random.js';
export { randomFloats, type RandomFloatsOptions, specialFloats } from './data/generators.js';
