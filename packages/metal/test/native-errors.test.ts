import { describe, expect, it } from 'vitest';

import { DeviceLostError, GpuError } from '@cuda-typescript/core';

import { completionError, nativeErrorDetails, toMetalError } from '../src/errors/native-errors.js';
import {
  COMMAND_BUFFER_ERROR,
  COMMAND_BUFFER_STATUS,
  type CompletionRecord,
  MetalError,
} from '../src/index.js';
import { nativeError } from './support/fake-metal-native.js';

const record = (overrides: Partial<CompletionRecord>): CompletionRecord => ({
  id: 1,
  status: COMMAND_BUFFER_STATUS.error,
  errorCode: 0,
  errorDomain: 'MTLCommandBufferErrorDomain',
  errorMessage: 'failed',
  gpuStartTime: 0,
  gpuEndTime: 0,
  ...overrides,
});

describe('MetalError', () => {
  it('is a GpuError that keeps the NSError domain, code and API', () => {
    const cause = new Error('native');
    const error = new MetalError('boom', { domain: 'D', code: 7, api: 'x', cause });
    expect(error).toBeInstanceOf(GpuError);
    expect(error).toMatchObject({ name: 'MetalError', domain: 'D', code: 7, api: 'x', cause });
    expect(new MetalError('plain').domain).toBeUndefined();
  });
});

describe('nativeErrorDetails / toMetalError', () => {
  it('keeps api, code, domain and the original error as cause', () => {
    const error = nativeError({ api: 'newBuffer', code: 3, domain: 'D', message: 'nope' });
    const converted = toMetalError(error, 'fallback');
    expect(converted).toBeInstanceOf(MetalError);
    expect(converted).toMatchObject({
      message: 'newBuffer: nope',
      api: 'newBuffer',
      code: 3,
      domain: 'D',
      cause: error,
    });
  });

  it('falls back to the given API and omits missing fields', () => {
    const { message, options } = nativeErrorDetails(new Error('bare'), 'fallback');
    expect(message).toBe('bare');
    expect(options).toEqual({ api: 'fallback', cause: expect.any(Error) as Error });
  });

  it('handles thrown non-objects and ignores fields of the wrong type', () => {
    expect(nativeErrorDetails('text', 'api').message).toBe('text');
    const odd = Object.assign(new Error('odd'), { api: 1, code: {}, domain: 2 });
    expect(nativeErrorDetails(odd, 'api').options).toEqual({ api: 'api', cause: odd });
  });
});

describe('completionError', () => {
  it('returns undefined for a completed command buffer', () => {
    expect(completionError(record({ status: COMMAND_BUFFER_STATUS.completed }))).toBeUndefined();
  });

  it.each([
    ['timeout', COMMAND_BUFFER_ERROR.timeout],
    ['pageFault', COMMAND_BUFFER_ERROR.pageFault],
    ['accessRevoked', COMMAND_BUFFER_ERROR.accessRevoked],
    ['deviceRemoved', COMMAND_BUFFER_ERROR.deviceRemoved],
  ])('maps %s to DeviceLostError, never TimeoutError', (_, code) => {
    const error = completionError(record({ errorCode: code }));
    expect(error).toBeInstanceOf(DeviceLostError);
    expect(error).toMatchObject({ code, api: 'MTLCommandBuffer' });
  });

  it.each([
    ['internal', COMMAND_BUFFER_ERROR.internal],
    ['notPermitted', COMMAND_BUFFER_ERROR.notPermitted],
    ['outOfMemory', COMMAND_BUFFER_ERROR.outOfMemory],
    ['invalidResource', COMMAND_BUFFER_ERROR.invalidResource],
    ['memoryless', COMMAND_BUFFER_ERROR.memoryless],
    ['stackOverflow', COMMAND_BUFFER_ERROR.stackOverflow],
  ])('maps %s to MetalError with the code and domain', (_, code) => {
    const error = completionError(record({ errorCode: code, errorMessage: 'why' }));
    expect(error).toBeInstanceOf(MetalError);
    expect(error).toMatchObject({
      code,
      domain: 'MTLCommandBufferErrorDomain',
      message: 'Command buffer failed: why',
    });
  });

  it('does not treat a lost-device code from another domain as a lost device', () => {
    const error = completionError(record({ errorDomain: 'Other', errorCode: 3 }));
    expect(error).toBeInstanceOf(MetalError);
    expect(error).toMatchObject({ domain: 'Other', code: 3 });
  });

  it('reports an error status without an NSError', () => {
    const error = completionError(record({ errorDomain: '', errorMessage: '' }));
    expect(error).toBeInstanceOf(MetalError);
    expect(error).toMatchObject({
      domain: undefined,
      message: expect.stringContaining('no NSError') as string,
    });
  });

  it('reports an unexpected status', () => {
    const error = completionError(record({ status: 2 }));
    expect(error).toBeInstanceOf(MetalError);
    expect(error).toMatchObject({
      code: 2,
      message: expect.stringContaining('status 2') as string,
    });
  });
});
