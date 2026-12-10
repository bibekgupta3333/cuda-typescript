import { CompileError } from '@cuda-typescript/core';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { archOf, selectCompileTarget, type ComputeCapability } from '../src/index.js';

/**
 * Illustrative `nvrtcGetSupportedArchs` lists, not copied from a real library: a newer
 * NVRTC without the pre-Turing archs, and an older one that still has them.
 */
const NEWER_NVRTC = [75, 80, 86, 87, 89, 90, 100, 101, 103, 120, 121] as const;
const OLDER_NVRTC = [
  50, 52, 53, 60, 61, 62, 70, 72, 75, 80, 86, 87, 89, 90, 100, 101, 120,
] as const;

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
    ['RTX 3090 on the newer NVRTC', cc(8, 6), NEWER_NVRTC, 'sm_86'],
    ['H100 on the newer NVRTC', cc(9, 0), NEWER_NVRTC, 'sm_90'],
    ['B200 on the newer NVRTC', cc(10, 0), NEWER_NVRTC, 'sm_100'],
    ['RTX 5090 on the older NVRTC', cc(12, 0), OLDER_NVRTC, 'sm_120'],
    ['GTX 1080 on the older NVRTC', cc(6, 1), OLDER_NVRTC, 'sm_61'],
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
    ['a GPU newer than the older NVRTC knows', cc(12, 1), OLDER_NVRTC, 120],
    ['a far-future GPU', cc(15, 0), NEWER_NVRTC, 121],
    ['an arch missing from the middle of the list', cc(8, 8), OLDER_NVRTC, 87],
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
    ['Maxwell on the newer NVRTC', cc(5, 2), NEWER_NVRTC, 'sm_52', 'sm_75, sm_80'],
    ['Volta on the newer NVRTC', cc(7, 0), NEWER_NVRTC, 'sm_70', 'sm_75'],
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
    expect(() => selectCompileTarget(cc(8, 12), NEWER_NVRTC)).toThrow(RangeError);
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
