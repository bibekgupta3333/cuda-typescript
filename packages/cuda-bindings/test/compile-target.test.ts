import { CompileError } from '@cuda-typescript/core';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { archOf, selectCompileTarget, type ComputeCapability } from '../src/index.js';

/** Lists shaped like NVRTC 13's and 12.8's `nvrtcGetSupportedArchs` (illustrative, not copied from a real library). */
const NVRTC_13 = [75, 80, 86, 87, 88, 89, 90, 100, 103, 110, 120, 121] as const;
const NVRTC_12_8 = [50, 52, 53, 60, 61, 62, 70, 72, 75, 80, 86, 87, 89, 90, 100, 101, 120] as const;

const cc = (major: number, minor: number): ComputeCapability => ({ major, minor });

describe('archOf', () => {
  it.each([
    [cc(5, 0), 50],
    [cc(8, 6), 86],
    [cc(9, 0), 90],
    [cc(10, 3), 103],
    [cc(12, 0), 120],
  ])('encodes %o as %i', (capability, arch) => {
    expect(archOf(capability)).toBe(arch);
  });

  it.each([cc(0, 0), cc(-1, 0), cc(8, -1), cc(8, 10), cc(8.5, 0), cc(8, 0.5), cc(Number.NaN, 0)])(
    'rejects %o with RangeError',
    (capability) => {
      expect(() => archOf(capability)).toThrow(RangeError);
    },
  );
});

describe('selectCompileTarget', () => {
  it.each([
    ['RTX 3090 on NVRTC 13', cc(8, 6), NVRTC_13, 'sm_86'],
    ['H100 on NVRTC 13', cc(9, 0), NVRTC_13, 'sm_90'],
    ['B200 on NVRTC 13', cc(10, 0), NVRTC_13, 'sm_100'],
    ['RTX 5090 on NVRTC 12.8', cc(12, 0), NVRTC_12_8, 'sm_120'],
    ['GTX 1080 on NVRTC 12.8', cc(6, 1), NVRTC_12_8, 'sm_61'],
  ] as const)('emits CUBIN when the arch is supported: %s', (_label, capability, archs, name) => {
    const target = selectCompileTarget(capability, archs);
    expect(target).toEqual({
      kind: 'cubin',
      arch: archOf(capability),
      archName: name,
      option: `-arch=${name}`,
      needsOffThreadJit: false,
    });
    expect(Object.isFrozen(target)).toBe(true);
  });

  it.each([
    ['a GPU newer than NVRTC 12.8 knows', cc(12, 1), NVRTC_12_8, 120],
    ['a far-future GPU', cc(15, 0), NVRTC_13, 121],
    ['an arch missing from the middle of the list', cc(8, 8), NVRTC_12_8, 87],
    ['a list given out of order', cc(9, 5), [90, 75, 80], 90],
  ] as const)(
    'falls back to PTX for the newest arch below the device: %s',
    (_l, capability, archs, arch) => {
      expect(selectCompileTarget(capability, archs)).toEqual({
        kind: 'ptx',
        arch,
        archName: `compute_${String(arch)}`,
        option: `-arch=compute_${String(arch)}`,
        needsOffThreadJit: true,
      });
    },
  );

  it.each([
    ['Maxwell on NVRTC 13', cc(5, 2), NVRTC_13, 'sm_52', 'sm_75, sm_80'],
    ['Volta on NVRTC 13', cc(7, 0), NVRTC_13, 'sm_70', 'sm_75'],
    ['an empty list', cc(8, 6), [], 'sm_86', 'none'],
  ] as const)(
    'throws CompileError naming the arch: %s',
    (_label, capability, archs, name, listed) => {
      let error: unknown;
      try {
        selectCompileTarget(capability, archs);
      } catch (caught) {
        error = caught;
      }
      expect(error).toBeInstanceOf(CompileError);
      expect((error as CompileError).message).toContain(name);
      expect((error as CompileError).message).toContain(listed);
      expect(error).toMatchObject({ api: 'nvrtcGetSupportedArchs', log: '' });
    },
  );

  it.each([[[0]], [[-75]], [[86.5]], [[Number.NaN]]])(
    'rejects the invalid arch list %j',
    (archs) => {
      expect(() => selectCompileTarget(cc(8, 6), archs)).toThrow(RangeError);
    },
  );

  it('rejects an invalid capability before reading the list', () => {
    expect(() => selectCompileTarget(cc(8, 12), NVRTC_13)).toThrow(RangeError);
  });
});

describe('selectCompileTarget properties', () => {
  const capability = fc.record({
    major: fc.integer({ min: 1, max: 20 }),
    minor: fc.integer({ min: 0, max: 9 }),
  });
  const archs = fc.uniqueArray(fc.integer({ min: 10, max: 209 }), { maxLength: 24 });

  it('picks CUBIN exactly when the device arch is supported', () => {
    fc.assert(
      fc.property(capability, archs, (device, list) => {
        const supported = list.includes(archOf(device));
        try {
          return (selectCompileTarget(device, list).kind === 'cubin') === supported;
        } catch {
          return !supported;
        }
      }),
    );
  });

  it('always picks a supported arch at or below the device, and the newest such one', () => {
    fc.assert(
      fc.property(capability, archs, (device, list) => {
        const arch = archOf(device);
        const eligible = list.filter((value) => value <= arch);
        fc.pre(eligible.length > 0);
        const target = selectCompileTarget(device, list);
        return (
          list.includes(target.arch) && target.arch <= arch && target.arch === Math.max(...eligible)
        );
      }),
    );
  });

  it('throws CompileError exactly when every supported arch is newer than the device', () => {
    fc.assert(
      fc.property(capability, archs, (device, list) => {
        const none = list.every((value) => value > archOf(device));
        try {
          selectCompileTarget(device, list);
          return !none;
        } catch (error) {
          return none && error instanceof CompileError;
        }
      }),
    );
  });

  it('flags the off-thread JIT for PTX and only for PTX', () => {
    fc.assert(
      fc.property(capability, archs, (device, list) => {
        fc.pre(list.some((value) => value <= archOf(device)));
        const target = selectCompileTarget(device, list);
        return target.needsOffThreadJit === (target.kind === 'ptx');
      }),
    );
  });

  it('does not depend on the order of the list', () => {
    fc.assert(
      fc.property(capability, archs, (device, list) => {
        fc.pre(list.some((value) => value <= archOf(device)));
        expect(selectCompileTarget(device, list.toReversed())).toEqual(
          selectCompileTarget(device, list),
        );
      }),
    );
  });
});
