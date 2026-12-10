import { check } from '../driver/check.js';
import type { CudaDriverApi } from '../driver/cuda-driver-api.js';
import type { Out } from '../driver/driver-types.js';
import {
  decodeCudaVersion,
  formatCudaVersion,
  isCudaVersionAtLeast,
  type CudaVersion,
} from './cuda-version.js';
import { UnsupportedDriverError } from '../errors/unsupported-driver-error.js';

const version = (major: number, minor: number): CudaVersion => Object.freeze({ major, minor });

/**
 * The oldest driver cuda-typescript supports: CUDA 12.0. This is project policy, not an
 * ABI limit: we test and support the CUDA 12 and 13 series, as cuda-python does, and
 * older drivers may well bind every symbol we use. Drivers newer than 13.x are accepted,
 * because the Driver API is backward compatible.
 */
export const MINIMUM_DRIVER_VERSION: CudaVersion = version(12, 0);

/** A driver feature the backend uses, and the oldest driver that has it. */
export interface DriverFeature {
  /** The oldest driver version that has the feature. */
  readonly minimum: CudaVersion;
  /** The Driver API functions it covers. */
  readonly apis: readonly string[];
  /** What it is, and any device-level condition the version alone doesn't settle. */
  readonly description: string;
}

const feature = (
  minimum: CudaVersion,
  apis: readonly string[],
  description: string,
): DriverFeature => Object.freeze({ minimum, apis: Object.freeze([...apis]), description });

/**
 * Driver-version requirements of the features the backend uses, from the CUDA Driver
 * API reference. A feature's version is necessary, not always sufficient: memory pools
 * also need `CU_DEVICE_ATTRIBUTE_MEMORY_POOLS_SUPPORTED` on the device (ADR 0009, "Release").
 */
export const DRIVER_FEATURES = Object.freeze({
  memoryPools: feature(
    version(11, 2),
    ['cuMemAllocAsync', 'cuMemFreeAsync'],
    'Stream-ordered allocation and free; the device must also report CU_DEVICE_ATTRIBUTE_MEMORY_POOLS_SUPPORTED, otherwise use cuMemFree after the last-use events complete',
  ),
  hostFunctions: feature(
    version(10, 0),
    ['cuLaunchHostFunc'],
    'Host functions enqueued on a stream (ADR 0009 option A)',
  ),
  primaryContextV2: feature(
    version(11, 0),
    ['cuDevicePrimaryCtxRelease_v2', 'cuDevicePrimaryCtxReset_v2'],
    'The _v2 primary-context release and reset used by device.reset() (WBS 3.9)',
  ),
});

/** A {@link DRIVER_FEATURES} key. */
export type DriverFeatureName = keyof typeof DRIVER_FEATURES;

const UPDATE = 'Update the NVIDIA driver.';

/**
 * Decodes a `cuDriverGetVersion` integer and checks it against
 * {@link MINIMUM_DRIVER_VERSION}. Pure.
 *
 * @returns the decoded version (frozen)
 * @throws {RangeError} if `encoded` isn't a non-negative safe integer
 * @throws {UnsupportedDriverError} if it reports 0 (no usable driver) or a version older than CUDA 12.0
 */
export const checkDriverVersion = (encoded: number): CudaVersion => {
  const driver = decodeCudaVersion(encoded);
  if (encoded === 0) {
    throw new UnsupportedDriverError(
      `cuDriverGetVersion reported 0 (no usable driver). cuda-typescript needs a driver for CUDA ${formatCudaVersion(MINIMUM_DRIVER_VERSION)} or newer. ${UPDATE}`,
      {
        driverVersion: driver,
        requiredVersion: MINIMUM_DRIVER_VERSION,
        feature: 'cuda-typescript',
      },
    );
  }
  if (!isCudaVersionAtLeast(driver, MINIMUM_DRIVER_VERSION)) {
    throw new UnsupportedDriverError(
      `The NVIDIA driver supports CUDA ${formatCudaVersion(driver)} (cuDriverGetVersion reported ${String(encoded)}); cuda-typescript needs a driver for CUDA ${formatCudaVersion(MINIMUM_DRIVER_VERSION)} or newer. ${UPDATE}`,
      {
        driverVersion: driver,
        requiredVersion: MINIMUM_DRIVER_VERSION,
        feature: 'cuda-typescript',
      },
    );
  }
  return driver;
};

/**
 * Initializes the driver (`cuInit(0)`, which is idempotent), reads its version with
 * `cuDriverGetVersion` and checks it with {@link checkDriverVersion}. `cuInit` comes
 * first because the Driver API docs require it before any other call; whether
 * `cuDriverGetVersion` works without it is unverified.
 *
 * @throws {CudaError} if `cuInit` or `cuDriverGetVersion` fails
 * @throws {UnsupportedDriverError} if the driver is too old
 */
export const readDriverVersion = (driver: CudaDriverApi): CudaVersion => {
  check(driver.cuInit(0), 'cuInit');
  const encoded: Out<number> = [null];
  check(driver.cuDriverGetVersion(encoded), 'cuDriverGetVersion');
  return checkDriverVersion(encoded[0] ?? 0);
};

/** Whether a driver of `version` has `name`. Pure. */
export const driverSupports = (version: CudaVersion, name: DriverFeatureName): boolean =>
  isCudaVersionAtLeast(version, DRIVER_FEATURES[name].minimum);

/**
 * Throws unless a driver of `version` has `name`.
 *
 * @throws {UnsupportedDriverError} naming the feature, its APIs and both versions
 */
export const requireDriverFeature = (version: CudaVersion, name: DriverFeatureName): void => {
  if (driverSupports(version, name)) return;
  const { minimum, apis } = DRIVER_FEATURES[name];
  throw new UnsupportedDriverError(
    `${name} (${apis.join(', ')}) needs a driver for CUDA ${formatCudaVersion(minimum)} or newer; this driver supports CUDA ${formatCudaVersion(version)}. ${UPDATE}`,
    { driverVersion: version, requiredVersion: minimum, feature: name },
  );
};

/** What `cuModuleLoadData` receives from NVRTC. */
export type ModuleImageKind = 'cubin' | 'ptx';

/**
 * The oldest driver that loads an image NVRTC of version `nvrtc` produced. Pure.
 *
 * - **CUBIN:** any driver of the same CUDA major or newer (CUDA minor version
 *   compatibility), so NVRTC 12.8 CUBIN loads on a 12.0 driver, but NVRTC 13.x CUBIN
 *   needs a CUDA 13 driver.
 * - **PTX:** the driver JIT-compiles it and must know its PTX ISA version, so the driver
 *   must be at least the NVRTC version (otherwise `CUDA_ERROR_UNSUPPORTED_PTX_VERSION`).
 */
export const minimumDriverForImage = (nvrtc: CudaVersion, kind: ModuleImageKind): CudaVersion =>
  kind === 'cubin' ? version(nvrtc.major, 0) : version(nvrtc.major, nvrtc.minor);

/**
 * Throws unless a driver of `driver` can load a `kind` image from NVRTC `nvrtc`
 * ({@link minimumDriverForImage}). Call it before compiling, so an incompatible pair
 * fails with a clear message instead of a load error.
 *
 * @throws {UnsupportedDriverError} naming both versions
 */
export const requireLoadableImage = (
  driver: CudaVersion,
  nvrtc: CudaVersion,
  kind: ModuleImageKind,
): void => {
  const minimum = minimumDriverForImage(nvrtc, kind);
  if (isCudaVersionAtLeast(driver, minimum)) return;
  throw new UnsupportedDriverError(
    `${kind === 'cubin' ? 'CUBIN' : 'PTX'} from NVRTC ${formatCudaVersion(nvrtc)} needs a driver for CUDA ${formatCudaVersion(minimum)} or newer; this driver supports CUDA ${formatCudaVersion(driver)}. ${UPDATE} Or use an NVRTC no newer than the driver.`,
    { driverVersion: driver, requiredVersion: minimum, feature: `${kind} from NVRTC` },
  );
};
