/**
 * @cuda-typescript/test-kit (private, never published)
 *
 * Test utilities shared by every package: the shared backend suite (WBS 2.6), fake
 * backends for fault injection (2.7, 10.5a, 10.5b), hardware gating (2.8),
 * fast-check arbitraries (10.3) and CPU references with tolerance helpers (10.4).
 */
export const PACKAGE_NAME = '@cuda-typescript/test-kit';

export { arbByteSize, arbSafeInteger } from './arbitraries/integers.js';
export {
  arbDim3,
  arbDimension,
  arbLaunchConfigWithin,
  arbLaunchLimits,
  arbNormalizedDim3,
} from './arbitraries/launch.js';
export { arbScalarArg, arbScalarType } from './arbitraries/scalars.js';
export {
  assertProperty,
  PROPERTY_ENV,
  type PropertyParameters,
  propertyParameters,
} from './property/property-parameters.js';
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
export { ulpDistance } from './numeric/ulp.js';
export { Tolerance } from './numeric/tolerance.js';
export { UlpTolerance } from './numeric/ulp-tolerance.js';
export { RelAbsTolerance, type RelAbsToleranceOptions } from './numeric/rel-abs-tolerance.js';
export {
  assertClose,
  compareClose,
  type ComparisonReport,
  type Mismatch,
} from './numeric/compare.js';
export { ToleranceError } from './numeric/tolerance-error.js';
export { DEFAULT_TOLERANCES, type ReferenceOperation } from './numeric/default-tolerances.js';
export { vectorAdd } from './reference/vector-add.js';
export { matmul, type MatmulShape } from './reference/matmul.js';
export { SeededRandom } from './data/seeded-random.js';
export { randomFloats, type RandomFloatsOptions, specialFloats } from './data/generators.js';
// WBS 10.5a: backend-neutral fault-injection machinery (the fakes live with their backends).
export {
  type ArgsOf,
  FaultPlan,
  type FaultPoint,
  type FaultRuleOptions,
  type MethodOf,
  type RecordedCall,
  type UnfiredRule,
} from './faults/fault-plan.js';
export { causeChain } from './faults/cause-chain.js';
