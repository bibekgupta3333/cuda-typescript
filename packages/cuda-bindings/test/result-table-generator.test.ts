import { describe, expect, it } from 'vitest';

import {
  className,
  extractEntries,
  LIBRARIES,
  render,
} from '../../../scripts/cuda-result-tables.js';

const [DRIVER] = LIBRARIES;
if (DRIVER === undefined) throw new Error('no driver library config');

/** A trimmed-down `_v2/driver.pyx` in cuda-python's generated layout. */
const v2Source = (factoryBody: string): string =>
  [
    'class Result(_cyb_FastEnum):',
    "    SUCCESS = (cydriver.cudaError_enum.CUDA_SUCCESS, 'No errors.')",
    `    ERROR_INVALID_VALUE = (cydriver.cudaError_enum.CUDA_ERROR_INVALID_VALUE, "It's invalid.")`,
    "    ERROR_TIMEOUT = (cydriver.cudaError_enum.CUDA_ERROR_TIMEOUT, 'Line one\\nline two.')",
    'class DriverError(Exception):',
    '    pass',
    'cdef object _driver_error_factory(int status):',
    '    cdef object pystatus = status',
    factoryBody,
    '',
    '',
  ].join('\n');

const FACTORY = [
  '    if status == 1:',
  '        return InvalidValueError(pystatus)',
  '    elif status == 909:',
  '        return DriverTimeoutError(pystatus)',
].join('\n');

const publicSource = (names: readonly string[]): string =>
  ['class CUresult(_FastEnum):', ...names.map((name) => `    ${name} = (`), 'class Next:'].join(
    '\n',
  );

const PUBLIC = publicSource(['CUDA_SUCCESS', 'CUDA_ERROR_INVALID_VALUE', 'CUDA_ERROR_TIMEOUT']);

describe('className', () => {
  it.each([
    ['ERROR_INVALID_VALUE', 'InvalidValueError'],
    ['ERROR_LAUNCH_OUT_OF_RESOURCES', 'LaunchOutOfResourcesError'],
    ['ERROR_FILE_NOT_FOUND', 'DriverFileNotFoundError'],
    ['ERROR_HARDWARE_STACK_ERROR', 'HardwareStackError'],
    ['ERROR_TIMEOUT', 'DriverTimeoutError'],
    ['ERROR_INTERNAL_ERROR', 'InternalError'],
  ])('maps %s to %s', (member, expected) => {
    expect(className(member)).toBe(expected);
  });
});

describe('extractEntries', () => {
  it('joins factory codes with enum names and descriptions', () => {
    expect(extractEntries(DRIVER, v2Source(FACTORY), PUBLIC)).toEqual([
      { code: 0, name: 'CUDA_SUCCESS', description: 'No errors.' },
      { code: 1, name: 'CUDA_ERROR_INVALID_VALUE', description: "It's invalid." },
      { code: 909, name: 'CUDA_ERROR_TIMEOUT', description: 'Line one\nline two.' },
    ]);
  });

  it('fails when the error factory is missing', () => {
    expect(() =>
      extractEntries(DRIVER, v2Source(FACTORY).replace('_driver_error_factory', '_other'), PUBLIC),
    ).toThrow('_driver_error_factory not found');
  });

  it('fails when the factory has no codes', () => {
    expect(() => extractEntries(DRIVER, v2Source('    pass'), PUBLIC)).toThrow('no codes');
  });

  it('fails when a factory class has no enum member', () => {
    const factory = `${FACTORY}\n    elif status == 2:\n        return OutOfMemoryError(pystatus)`;
    expect(() => extractEntries(DRIVER, v2Source(factory), PUBLIC)).toThrow(
      'no enum member for OutOfMemoryError',
    );
  });

  it('fails when an enum member has no code', () => {
    const factory = FACTORY.split('\n').slice(0, 2).join('\n');
    expect(() => extractEntries(DRIVER, v2Source(factory), PUBLIC)).toThrow(
      '3 members but 2 codes',
    );
  });

  it('fails when the result differs from the public enum', () => {
    const publicWithExtra = publicSource([
      'CUDA_SUCCESS',
      'CUDA_ERROR_INVALID_VALUE',
      'CUDA_ERROR_TIMEOUT',
      'CUDA_ERROR_NEW',
    ]);
    expect(() => extractEntries(DRIVER, v2Source(FACTORY), publicWithExtra)).toThrow(
      'missing CUDA_ERROR_NEW',
    );
  });
});

describe('render', () => {
  it('writes a sealed, frozen table', () => {
    const output = render(
      DRIVER,
      [{ code: 0, name: 'CUDA_SUCCESS', description: 'ok' }],
      'abc1234',
    );
    expect(output).toMatch(/^\/\/ GENERATED FILE: do not edit/);
    expect(output).toContain('commit abc1234');
    expect(output).toContain('export const CU_RESULT_ENTRIES = Object.freeze([');
    expect(output).toContain('{ code: 0, name: "CUDA_SUCCESS", description: "ok" },');
  });
});
