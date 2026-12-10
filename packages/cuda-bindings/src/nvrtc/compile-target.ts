import { CompileError } from '@cuda-typescript/core';

/** A device compute capability, for example `{ major: 8, minor: 6 }` for `sm_86`. */
export interface ComputeCapability {
  readonly major: number;
  readonly minor: number;
}

/**
 * What NVRTC should emit for a device (ADR 0009, "Compile"), from
 * {@link selectCompileTarget}.
 *
 * - `cubin`: machine code for the device's own `sm_XX`. `cuModuleLoadData` does no
 *   JIT, so the load is short.
 * - `ptx`: PTX for an older `compute_XX`; the driver JIT-compiles it at load, which can
 *   take long, so that load must run off the JS thread (ADR 0009 option B's worker).
 *   With no off-thread path the backend throws `CompileError` instead.
 */
export type CompileTarget =
  | {
      readonly kind: 'cubin';
      /** `major * 10 + minor`, the `nvrtcGetSupportedArchs` encoding. */
      readonly arch: number;
      /** `sm_XX`. */
      readonly archName: string;
      /** The NVRTC option that selects this target, `-arch=sm_XX`. */
      readonly option: string;
      readonly needsOffThreadJit: false;
    }
  | {
      readonly kind: 'ptx';
      readonly arch: number;
      /** `compute_XX`. */
      readonly archName: string;
      /** `-arch=compute_XX`. */
      readonly option: string;
      /** Always `true`: loading PTX JIT-compiles it, so never load it on a JS thread. */
      readonly needsOffThreadJit: true;
    };

const isArch = (value: number): boolean => Number.isSafeInteger(value) && value > 0;

/**
 * The `nvrtcGetSupportedArchs` encoding of a compute capability: `major * 10 + minor`
 * (8.6 → 86, 12.0 → 120).
 *
 * @throws {RangeError} unless `major` is a positive integer and `minor` an integer 0 to 9
 */
export const archOf = (capability: ComputeCapability): number => {
  const { major, minor } = capability;
  if (!isArch(major) || !Number.isSafeInteger(minor) || minor < 0 || minor > 9) {
    throw new RangeError(
      `Invalid compute capability ${String(major)}.${String(minor)}: expected a positive major and a minor from 0 to 9`,
    );
  }
  return major * 10 + minor;
};

/** `sm_XX` for an encoded architecture (86 → `sm_86`). */
export const smName = (arch: number): string => `sm_${String(arch)}`;
const computeName = (arch: number): string => `compute_${String(arch)}`;

const describeArchs = (archs: readonly number[]): string =>
  archs.length === 0 ? 'none' : archs.map(smName).join(', ');

/**
 * Chooses what NVRTC emits for a device, given the architectures this NVRTC
 * supports (ADR 0009, "Compile"):
 *
 * 1. the device's `sm_XX` is supported: CUBIN for it;
 * 2. otherwise PTX for the newest supported architecture **at or below** the device's
 *    (PTX for `compute_XX` runs on any device of capability XX or newer, never older),
 *    flagged `needsOffThreadJit`;
 * 3. otherwise (every supported architecture is newer than the device, or the list is
 *    empty) a `CompileError` naming the device's architecture.
 *
 * Pure: the result depends only on the arguments. The result is frozen.
 *
 * @param capability - the device compute capability (`CU_DEVICE_ATTRIBUTE_COMPUTE_CAPABILITY_*`)
 * @param supportedArchs - `nvrtcGetSupportedArchs`, in any order
 * @throws {RangeError} for an invalid capability or a non-positive-integer architecture
 * @throws {CompileError} if this NVRTC can't produce code that runs on the device
 */
export const selectCompileTarget = (
  capability: ComputeCapability,
  supportedArchs: readonly number[],
): CompileTarget => {
  const device = archOf(capability);
  const invalid = supportedArchs.find((arch) => !isArch(arch));
  if (invalid !== undefined) {
    throw new RangeError(`Invalid NVRTC architecture ${String(invalid)}`);
  }
  if (supportedArchs.includes(device)) {
    return Object.freeze({
      kind: 'cubin',
      arch: device,
      archName: smName(device),
      option: `-arch=${smName(device)}`,
      needsOffThreadJit: false,
    });
  }
  const usable = supportedArchs.filter((arch) => arch < device);
  if (usable.length === 0) {
    const sorted = supportedArchs.toSorted((a, b) => a - b);
    throw new CompileError(
      `NVRTC can't compile for ${smName(device)}: it supports ${describeArchs(sorted)}, none at or below the device's architecture. Use an NVRTC (CUDA Toolkit) version that supports ${smName(device)}.`,
      { api: 'nvrtcGetSupportedArchs' },
    );
  }
  const newest = Math.max(...usable);
  return Object.freeze({
    kind: 'ptx',
    arch: newest,
    archName: computeName(newest),
    option: `-arch=${computeName(newest)}`,
    needsOffThreadJit: true,
  });
};
