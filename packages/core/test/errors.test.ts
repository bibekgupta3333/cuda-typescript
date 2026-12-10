import { describe, expect, it } from 'vitest';

import {
  BackendUnavailableError,
  CompileError,
  DeviceLostError,
  DisposedError,
  GpuError,
  LaunchError,
  TimeoutError,
  UnsupportedKernelLanguageError,
} from '@cuda-typescript/core';

describe('GpuError', () => {
  it('keeps message, native code, API name and cause', () => {
    const cause = new Error('native');
    const error = new GpuError('allocation failed', {
      code: 'CUDA_ERROR_OUT_OF_MEMORY',
      api: 'cuMemAlloc',
      cause,
    });
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('GpuError');
    expect(error.message).toBe('allocation failed');
    expect(error.code).toBe('CUDA_ERROR_OUT_OF_MEMORY');
    expect(error.api).toBe('cuMemAlloc');
    expect(error.cause).toBe(cause);
  });

  it('leaves code, api and cause unset when not given', () => {
    const error = new GpuError('failed');
    expect(error.code).toBeUndefined();
    expect(error.api).toBeUndefined();
    expect('cause' in error).toBe(false);
  });

  it('keeps an explicit undefined cause', () => {
    expect('cause' in new GpuError('failed', { cause: undefined })).toBe(true);
  });

  it('keeps numeric codes unchanged', () => {
    expect(new GpuError('failed', { code: 2 }).code).toBe(2);
  });
});

const native = { code: 'CODE', api: 'api', cause: new Error('root') } as const;

const subclasses: readonly (readonly [string, string, () => GpuError])[] = [
  ['BackendUnavailableError', 'none', () => new BackendUnavailableError('none', native)],
  ['CompileError', 'bad', () => new CompileError('bad', native)],
  ['LaunchError', 'bad', () => new LaunchError('bad', native)],
  ['DisposedError', 'Buffer has been disposed', () => new DisposedError('Buffer', native)],
  [
    'UnsupportedKernelLanguageError',
    'bad',
    () => new UnsupportedKernelLanguageError('bad', native),
  ],
  ['DeviceLostError', 'lost', () => new DeviceLostError('lost', native)],
  ['TimeoutError', 'Timed out after 5 ms', () => new TimeoutError(5, native)],
];

describe.each(subclasses)('%s', (name, message, create) => {
  it('is a GpuError with its own name, message, code, api and cause', () => {
    const error = create();
    expect(error.message).toBe(message);
    expect(error).toBeInstanceOf(GpuError);
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe(name);
    expect(error.code).toBe('CODE');
    expect(error.api).toBe('api');
    expect(error.cause).toBe(native.cause);
    expect(Object.prototype.toString.call(error)).toBe('[object Error]');
  });
});

describe('subclass details', () => {
  it('BackendUnavailableError freezes a copy of the reasons', () => {
    const reasons = { cuda: 'libcuda not found' };
    const error = new BackendUnavailableError('none', { reasons });
    reasons.cuda = 'changed';
    expect(error.reasons).toEqual({ cuda: 'libcuda not found' });
    expect(Object.isFrozen(error.reasons)).toBe(true);
    expect(new BackendUnavailableError('none').reasons).toEqual({});
  });

  it('CompileError carries the compiler log', () => {
    expect(new CompileError('bad', { log: 'line 1: error' }).log).toBe('line 1: error');
    expect(new CompileError('bad').log).toBe('');
  });

  it('DisposedError names the resource', () => {
    const error = new DisposedError('Buffer');
    expect(error.resource).toBe('Buffer');
    expect(error.message).toBe('Buffer has been disposed');
  });

  it('UnsupportedKernelLanguageError freezes a copy of the supported languages', () => {
    const supported = ['msl'];
    const error = new UnsupportedKernelLanguageError('no msl source', { supported });
    supported.push('cuda');
    expect(error.supported).toEqual(['msl']);
    expect(Object.isFrozen(error.supported)).toBe(true);
    expect(new UnsupportedKernelLanguageError('none').supported).toEqual([]);
  });

  it('TimeoutError records the timeout', () => {
    const error = new TimeoutError(250);
    expect(error.timeoutMs).toBe(250);
    expect(error.message).toBe('Timed out after 250 ms');
  });

  it('argument and abort errors stay outside GpuError', () => {
    expect(new RangeError('bad ordinal')).not.toBeInstanceOf(GpuError);
    expect(new DOMException('aborted', 'AbortError')).not.toBeInstanceOf(GpuError);
  });
});
