/**
 * A CUDA version, for example `{ major: 12, minor: 8 }`. The same shape describes the
 * driver (`cuDriverGetVersion`) and NVRTC (`nvrtcVersion`).
 */
export interface CudaVersion {
  readonly major: number;
  readonly minor: number;
}

const isCount = (value: number): boolean => Number.isSafeInteger(value) && value >= 0;

/**
 * Decodes the integer `cuDriverGetVersion` writes (and `CUDA_VERSION` in `cuda.h`),
 * `major * 1000 + minor * 10`: 12080 → 12.8, 13000 → 13.0, 11020 → 11.2. The units
 * digit is always 0 and is ignored. `0` decodes to 0.0 (the Runtime API documents 0 as
 * "no driver installed"; that is unverified for the Driver API).
 * Pure; the result is frozen.
 *
 * @throws {RangeError} unless `encoded` is a non-negative safe integer
 */
export const decodeCudaVersion = (encoded: number): CudaVersion => {
  if (!isCount(encoded)) {
    throw new RangeError(`Invalid CUDA version integer ${String(encoded)}`);
  }
  return Object.freeze({
    major: Math.trunc(encoded / 1000),
    minor: Math.trunc((encoded % 1000) / 10),
  });
};

/**
 * The inverse of {@link decodeCudaVersion}: 12.8 → 12080.
 *
 * @throws {RangeError} unless `major` is a non-negative integer and `minor` one from 0 to 99
 */
export const encodeCudaVersion = (version: CudaVersion): number => {
  const { major, minor } = version;
  if (!isCount(major) || !isCount(minor) || minor > 99) {
    throw new RangeError(`Invalid CUDA version ${String(major)}.${String(minor)}`);
  }
  return major * 1000 + minor * 10;
};

/** `major.minor`, for example `12.8`. */
export const formatCudaVersion = (version: CudaVersion): string =>
  `${String(version.major)}.${String(version.minor)}`;

/** Negative if `a` is older than `b`, 0 if equal, positive if newer. */
export const compareCudaVersions = (a: CudaVersion, b: CudaVersion): number =>
  a.major === b.major ? a.minor - b.minor : a.major - b.major;

/** Whether `version` is `minimum` or newer. */
export const isCudaVersionAtLeast = (version: CudaVersion, minimum: CudaVersion): boolean =>
  compareCudaVersions(version, minimum) >= 0;
