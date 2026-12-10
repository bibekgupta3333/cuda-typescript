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
// WBS 10.5a/10.5b: backend-neutral fault-injection machinery. Backend fakes live with
// their bindings (ADR 0010).
export {
  type FaultCall,
  FaultPlan,
  type FaultPlanOptions,
  type PlannedFault,
} from './fault/fault-plan.js';
export { type FaultCase, faultCases, type FaultPoint, faultPoints } from './fault/fault-cases.js';
export {
  HandleLedger,
  type HandleLedgerOptions,
  type InvalidRelease,
  type LiveHandle,
} from './fault/handle-ledger.js';
export { HandleLeakError } from './fault/handle-leak-error.js';
export { causeChain } from './fault/cause-chain.js';
export { randomFloats, type RandomFloatsOptions, specialFloats } from './data/generators.js';
