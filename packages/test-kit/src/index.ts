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
