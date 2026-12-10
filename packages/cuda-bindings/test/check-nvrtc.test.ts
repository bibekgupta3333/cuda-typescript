import { describe, expect, it } from 'vitest';

import { checkNvrtc, NVRTC_RESULT, NvrtcError } from '../src/index.js';
import { FakeNvrtc } from './fake-nvrtc.js';

const catchError = (action: () => void): unknown => {
  try {
    action();
  } catch (error) {
    return error;
  }
  return undefined;
};

describe('checkNvrtc', () => {
  it('returns on NVRTC_SUCCESS', () => {
    expect(() => {
      checkNvrtc(0, 'nvrtcVersion');
    }).not.toThrow();
  });

  it('throws NvrtcError for every non-success code in the table, keeping code and name', () => {
    const failures = NVRTC_RESULT.entries.filter(({ code }) => code !== 0);
    expect(failures.length).toBeGreaterThan(0);
    for (const { code, name } of failures) {
      const error = catchError(() => {
        checkNvrtc(code, 'nvrtcCreateProgram');
      });
      expect(error).toBeInstanceOf(NvrtcError);
      expect(error).toMatchObject({ code, resultName: name, api: 'nvrtcCreateProgram' });
    }
  });

  it('keeps a code newer than the table instead of replacing it', () => {
    expect(
      catchError(() => {
        checkNvrtc(4242, 'nvrtcVersion');
      }),
    ).toMatchObject({ code: 4242, resultName: undefined });
  });

  it('turns a faked NVRTC failure into an NvrtcError (fault injection)', () => {
    const nvrtc = new FakeNvrtc();
    nvrtc.results.nvrtcVersion = NVRTC_RESULT.codeOf('NVRTC_ERROR_INVALID_INPUT');
    expect(
      catchError(() => {
        checkNvrtc(nvrtc.nvrtcVersion([null], [null]), 'nvrtcVersion');
      }),
    ).toMatchObject({ code: 3, resultName: 'NVRTC_ERROR_INVALID_INPUT', api: 'nvrtcVersion' });
  });
});
