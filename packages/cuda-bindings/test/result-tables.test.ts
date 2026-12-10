import { describe, expect, it } from 'vitest';

import {
  CU_RESULT,
  CUDA_SUCCESS,
  NVRTC_RESULT,
  NVRTC_SUCCESS,
  ResultCodeTable,
} from '../src/index.js';

describe.each([
  { table: CU_RESULT, prefix: 'CUDA_', size: 106 },
  { table: NVRTC_RESULT, prefix: 'NVRTC_', size: 19 },
])('$table.type table', ({ table, prefix, size }) => {
  it('holds every enumerator of the CUDA 13.5 source (cuda-python c38bf5e)', () => {
    // The generator checks the names against cuda-python's public enum; this pins the count.
    expect(table.entries).toHaveLength(size);
  });

  it('pins the full code -> name list (stand-in for the header check, WBS 8.2)', () => {
    // A reviewed snapshot: any regeneration that adds, drops, renames or renumbers an
    // entry fails here until the snapshot is deliberately updated.
    expect(table.entries.map(({ code, name }) => `${String(code)} ${name}`)).toMatchSnapshot();
  });

  it('has no duplicate codes or names', () => {
    const codes = table.entries.map(({ code }) => code);
    const names = table.entries.map(({ name }) => name);
    expect(new Set(codes).size).toBe(codes.length);
    expect(new Set(names).size).toBe(names.length);
  });

  it('names every code as SUCCESS or ERROR_*', () => {
    for (const { name, code } of table.entries) {
      expect(name).toMatch(new RegExp(`^${prefix}(SUCCESS|ERROR_[A-Z0-9_]+)$`));
      expect(Number.isInteger(code) && code >= 0).toBe(true);
      expect(name === `${prefix}SUCCESS`).toBe(code === 0);
    }
  });

  it('is frozen', () => {
    expect(Object.isFrozen(table.entries)).toBe(true);
    for (const entry of table.entries) expect(Object.isFrozen(entry)).toBe(true);
  });
});

describe('CUresult values', () => {
  // Spot checks against NVIDIA's cuda.h documentation, an oracle independent of the generator.
  it.each([
    [0, 'CUDA_SUCCESS'],
    [1, 'CUDA_ERROR_INVALID_VALUE'],
    [2, 'CUDA_ERROR_OUT_OF_MEMORY'],
    [3, 'CUDA_ERROR_NOT_INITIALIZED'],
    [100, 'CUDA_ERROR_NO_DEVICE'],
    [101, 'CUDA_ERROR_INVALID_DEVICE'],
    [200, 'CUDA_ERROR_INVALID_IMAGE'],
    [201, 'CUDA_ERROR_INVALID_CONTEXT'],
    [209, 'CUDA_ERROR_NO_BINARY_FOR_GPU'],
    [218, 'CUDA_ERROR_INVALID_PTX'],
    [400, 'CUDA_ERROR_INVALID_HANDLE'],
    [500, 'CUDA_ERROR_NOT_FOUND'],
    [600, 'CUDA_ERROR_NOT_READY'],
    [700, 'CUDA_ERROR_ILLEGAL_ADDRESS'],
    [701, 'CUDA_ERROR_LAUNCH_OUT_OF_RESOURCES'],
    [702, 'CUDA_ERROR_LAUNCH_TIMEOUT'],
    [719, 'CUDA_ERROR_LAUNCH_FAILED'],
    [801, 'CUDA_ERROR_NOT_SUPPORTED'],
    [999, 'CUDA_ERROR_UNKNOWN'],
  ] as const)('%i is %s', (code, name) => {
    expect(CU_RESULT.byCode(code)?.name).toBe(name);
    expect(CU_RESULT.codeOf(name)).toBe(code);
  });

  it('exports CUDA_SUCCESS as 0', () => {
    expect(CUDA_SUCCESS).toBe(0);
  });

  it('carries NVIDIA descriptions', () => {
    expect(CU_RESULT.byCode(700)?.description).toMatch(/invalid memory address/);
  });
});

describe('nvrtcResult values', () => {
  it.each([
    [0, 'NVRTC_SUCCESS'],
    [1, 'NVRTC_ERROR_OUT_OF_MEMORY'],
    [6, 'NVRTC_ERROR_COMPILATION'],
    [11, 'NVRTC_ERROR_INTERNAL_ERROR'],
  ] as const)('%i is %s', (code, name) => {
    expect(NVRTC_RESULT.byCode(code)?.name).toBe(name);
  });

  it('is contiguous from 0', () => {
    expect(NVRTC_RESULT.entries.map(({ code }) => code)).toEqual(
      NVRTC_RESULT.entries.map((_entry, index) => index),
    );
    expect(NVRTC_SUCCESS).toBe(0);
  });
});

describe('ResultCodeTable', () => {
  const table = new ResultCodeTable('demoResult', [
    { code: 0, name: 'DEMO_SUCCESS', description: 'Fine.' },
    { code: 7, name: 'DEMO_ERROR_X', description: '' },
  ]);

  it('describes known codes with name, number and description', () => {
    expect(table.describe(0)).toBe('DEMO_SUCCESS (0): Fine.');
    expect(table.describe(7)).toBe('DEMO_ERROR_X (7)');
  });

  it('keeps an unknown code instead of replacing it', () => {
    expect(table.describe(12345)).toBe('unrecognized demoResult (12345)');
    expect(table.byCode(12345)).toBeUndefined();
  });

  it('rejects a name outside the table', () => {
    // Only reachable by bypassing the types.
    expect(() => table.codeOf('NOPE' as never)).toThrow(RangeError);
  });

  it.each([
    [
      [
        { code: 0, name: 'A', description: '' },
        { code: 0, name: 'B', description: '' },
      ],
    ],
    [
      [
        { code: 0, name: 'A', description: '' },
        { code: 1, name: 'A', description: '' },
      ],
    ],
  ])('refuses duplicate codes or names', (entries) => {
    expect(() => new ResultCodeTable('dup', entries)).toThrow('dup table has duplicate');
  });

  it('does not share entries with its input', () => {
    const input = [{ code: 0, name: 'A', description: '' }];
    const copy = new ResultCodeTable('copy', input);
    input[0] = { code: 9, name: 'Z', description: '' };
    expect(copy.byCode(0)?.name).toBe('A');
  });
});
