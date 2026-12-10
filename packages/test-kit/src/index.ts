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
// WBS 2.6 and 2.7: the shared backend suite and the fake in-memory backend.
export { affineU32, SPIN_LCG, spinU32 } from './reference/affine-u32.js';
export {
  type BackendSuiteHarness,
  DEFAULT_SPIN_ITERATIONS,
  type ReleaseFaultInjector,
  SUITE_FEATURES,
  type SuiteFeature,
} from './suite/backend-suite-harness.js';
export { describeBackendSuite } from './suite/describe-backend-suite.js';
export { affineWithout, SUITE_PROGRAMS } from './suite/suite-programs.js';
export { FakeBackend, type FakeBackendOptions } from './fake/fake-backend.js';
export { FakeGpuError } from './fake/fake-gpu-error.js';
export { FakeNativeError } from './fake/fake-native-error.js';
export { FAKE_LAUNCH_LIMITS } from './fake/fake-launch-limits.js';
export { BUILTIN_KERNELS, type BuiltinKernel } from './fake/builtin-kernels.js';
