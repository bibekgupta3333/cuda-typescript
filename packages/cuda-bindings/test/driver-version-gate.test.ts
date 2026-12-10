import { BackendUnavailableError } from '@cuda-typescript/core';
import { describe, expect, it } from 'vitest';

import {
  checkDriverVersion,
  CU_RESULT,
  CudaError,
  DRIVER_DECLARATIONS,
  DRIVER_FEATURES,
  driverSupports,
  isCudaVersionAtLeast,
  MINIMUM_DRIVER_VERSION,
  minimumDriverForImage,
  readDriverVersion,
  requireDriverFeature,
  requireLoadableImage,
  symbolOf,
  UnsupportedDriverError,
  type CudaVersion,
  type CUresult,
  type DriverFeatureName,
  type ModuleImageKind,
  type Out,
} from '../src/index.js';
import { catchError } from './catch-error.js';
import { FakeCudaDriver } from './fake-cuda-driver.js';

const v = (major: number, minor: number): CudaVersion => ({ major, minor });

/** A fake driver that reports a chosen `cuDriverGetVersion` value. */
class VersionedFakeDriver extends FakeCudaDriver {
  readonly #encoded: number | undefined;

  constructor(encoded: number | undefined) {
    super();
    this.#encoded = encoded;
  }

  public override cuDriverGetVersion(version: Out<number>): CUresult {
    const result = super.cuDriverGetVersion(version);
    if (result === 0 && this.#encoded !== undefined) version.splice(0, 1, this.#encoded);
    return result;
  }
}

describe('checkDriverVersion (faked driver versions)', () => {
  it.each([
    [12000, '12.0, the minimum'],
    [12040, '12.4'],
    [12080, '12.8'],
    [12090, '12.9'],
    [13000, '13.0'],
    [13050, '13.5'],
    [14000, '14.0, newer than tested (backward compatible)'],
  ])('accepts %i (%s)', (encoded) => {
    const version = checkDriverVersion(encoded);
    expect(isCudaVersionAtLeast(version, MINIMUM_DRIVER_VERSION)).toBe(true);
  });

  it.each([
    [11080, '11.8'],
    [11020, '11.2'],
    [10020, '10.2'],
    [11090, '11.9'],
  ])('rejects %i (CUDA %s) with a clear UnsupportedDriverError', (encoded, shown) => {
    const error = catchError(() => checkDriverVersion(encoded));
    expect(error).toBeInstanceOf(UnsupportedDriverError);
    expect(error).toBeInstanceOf(BackendUnavailableError);
    expect(error).toMatchObject({
      api: 'cuDriverGetVersion',
      feature: 'cuda-typescript',
      requiredVersion: { major: 12, minor: 0 },
    });
    const { message } = error as Error;
    expect(message).toContain(`CUDA ${shown}`);
    expect(message).toContain(String(encoded));
    expect(message).toContain('12.0 or newer');
    expect(message).toContain('Update the NVIDIA driver');
  });

  it('reports 0 as no usable driver', () => {
    const error = catchError(() => checkDriverVersion(0));
    expect(error).toBeInstanceOf(UnsupportedDriverError);
    expect((error as Error).message).toContain('cuDriverGetVersion reported 0 (no usable driver)');
    expect(error).toMatchObject({ driverVersion: { major: 0, minor: 0 } });
  });

  it('rejects a malformed integer with RangeError', () => {
    expect(() => checkDriverVersion(-12080)).toThrow(RangeError);
  });

  it('freezes the versions it reports', () => {
    const error = catchError(() => checkDriverVersion(11080)) as UnsupportedDriverError;
    expect(Object.isFrozen(error.driverVersion)).toBe(true);
    expect(Object.isFrozen(error.requiredVersion)).toBe(true);
  });
});

describe('readDriverVersion (fault injection through FakeCudaDriver)', () => {
  it('initializes the driver, then reads and checks cuDriverGetVersion', () => {
    const driver = new VersionedFakeDriver(12080);
    expect(readDriverVersion(driver)).toEqual({ major: 12, minor: 8 });
    expect(driver.calls.map(({ method }) => method)).toEqual(['cuInit', 'cuDriverGetVersion']);
    expect(driver.calls[0]?.args).toEqual([0]);
  });

  it('throws CudaError and skips the version query when cuInit fails', () => {
    const driver = new VersionedFakeDriver(12080);
    driver.results.cuInit = CU_RESULT.codeOf('CUDA_ERROR_NO_DEVICE');
    const error = catchError(() => readDriverVersion(driver));
    expect(error).toBeInstanceOf(CudaError);
    expect(error).toMatchObject({ code: 100, api: 'cuInit' });
    expect(driver.calls.map(({ method }) => method)).toEqual(['cuInit']);
  });

  it('throws UnsupportedDriverError for a too-old driver', () => {
    expect(() => readDriverVersion(new VersionedFakeDriver(11040))).toThrow(UnsupportedDriverError);
  });

  it('treats a driver that writes nothing as no usable driver', () => {
    expect(() => readDriverVersion(new VersionedFakeDriver(undefined))).toThrow('no usable driver');
  });

  it('throws CudaError, keeping the code, when cuDriverGetVersion fails', () => {
    const driver = new VersionedFakeDriver(12080);
    driver.results.cuDriverGetVersion = CU_RESULT.codeOf('CUDA_ERROR_INVALID_VALUE');
    const error = catchError(() => readDriverVersion(driver));
    expect(error).toBeInstanceOf(CudaError);
    expect(error).toMatchObject({ code: 1, api: 'cuDriverGetVersion' });
  });
});

describe('DRIVER_FEATURES', () => {
  const features = Object.entries(DRIVER_FEATURES) as [
    DriverFeatureName,
    (typeof DRIVER_FEATURES)[DriverFeatureName],
  ][];

  it.each([
    ['memoryPools', 11, 2, ['cuMemAllocAsync', 'cuMemFreeAsync']],
    ['hostFunctions', 10, 0, ['cuLaunchHostFunc']],
    ['primaryContextV2', 11, 0, ['cuDevicePrimaryCtxRelease_v2', 'cuDevicePrimaryCtxReset_v2']],
  ] as const)('%s needs CUDA %i.%i', (name, major, minor, apis) => {
    expect(DRIVER_FEATURES[name]).toMatchObject({ minimum: { major, minor }, apis });
  });

  it('names only symbols that DRIVER_DECLARATIONS binds', () => {
    const bound = new Set(Object.values(DRIVER_DECLARATIONS).map(symbolOf));
    for (const [, { apis }] of features) for (const api of apis) expect(bound).toContain(api);
  });

  it('needs nothing newer than the minimum driver, because the loader binds every symbol', () => {
    for (const [, { minimum }] of features) {
      expect(isCudaVersionAtLeast(MINIMUM_DRIVER_VERSION, minimum)).toBe(true);
    }
  });

  it('is frozen', () => {
    expect(Object.isFrozen(DRIVER_FEATURES)).toBe(true);
    for (const [, entry] of features) {
      expect(Object.isFrozen(entry)).toBe(true);
      expect(Object.isFrozen(entry.apis)).toBe(true);
    }
  });
});

describe('driverSupports / requireDriverFeature', () => {
  it.each([
    [v(11, 1), 'memoryPools', false],
    [v(11, 2), 'memoryPools', true],
    [v(12, 8), 'memoryPools', true],
    [v(13, 0), 'memoryPools', true],
    [v(9, 2), 'hostFunctions', false],
    [v(10, 0), 'hostFunctions', true],
    [v(10, 2), 'primaryContextV2', false],
    [v(11, 0), 'primaryContextV2', true],
  ] as const)('a %o driver has %s: %s', (version, name, expected) => {
    expect(driverSupports(version, name)).toBe(expected);
    if (expected) {
      expect(() => {
        requireDriverFeature(version, name);
      }).not.toThrow();
    }
  });

  it('names the feature, its APIs and both versions when it is missing', () => {
    const error = catchError(() => {
      requireDriverFeature(v(11, 1), 'memoryPools');
    });
    expect(error).toBeInstanceOf(UnsupportedDriverError);
    expect(error).toMatchObject({
      feature: 'memoryPools',
      driverVersion: { major: 11, minor: 1 },
      requiredVersion: { major: 11, minor: 2 },
    });
    const { message } = error as Error;
    for (const text of ['memoryPools', 'cuMemFreeAsync', 'CUDA 11.2', 'CUDA 11.1']) {
      expect(message).toContain(text);
    }
  });
});

describe('module images across CUDA 12.x and 13.x', () => {
  it.each([
    ['cubin', v(12, 8), v(12, 0)],
    ['cubin', v(13, 0), v(13, 0)],
    ['ptx', v(12, 8), v(12, 8)],
    ['ptx', v(13, 1), v(13, 1)],
  ] as const)('%s from NVRTC %o needs a driver of at least %o', (kind, nvrtc, minimum) => {
    expect(minimumDriverForImage(nvrtc, kind)).toEqual(minimum);
  });

  const imageCases: readonly [ModuleImageKind, CudaVersion, CudaVersion, boolean, string][] = [
    ['cubin', v(12, 0), v(12, 8), true, 'minor version compatibility within 12.x'],
    ['cubin', v(12, 9), v(13, 0), false, 'a 13.x CUBIN needs a 13.x driver'],
    ['cubin', v(13, 0), v(12, 8), true, 'a newer driver loads older CUBIN'],
    ['ptx', v(12, 4), v(12, 8), false, 'the driver JIT is older than the PTX ISA'],
    ['ptx', v(12, 8), v(12, 8), true, 'same version'],
    ['ptx', v(13, 0), v(12, 9), true, 'a newer driver JITs older PTX'],
    ['ptx', v(12, 9), v(13, 0), false, '13.x PTX on a 12.x driver'],
  ];

  it.each(imageCases)(
    '%s: driver %o, NVRTC %o → loadable %s (%s)',
    (kind, driver, nvrtc, loadable) => {
      const error = catchError(() => {
        requireLoadableImage(driver, nvrtc, kind);
      });
      if (loadable) {
        expect(error).toBeUndefined();
        return;
      }
      expect(error).toBeInstanceOf(UnsupportedDriverError);
      expect(error).toMatchObject({ feature: `${kind} from NVRTC`, driverVersion: driver });
      expect((error as Error).message).toContain(
        `NVRTC ${String(nvrtc.major)}.${String(nvrtc.minor)}`,
      );
    },
  );
});
