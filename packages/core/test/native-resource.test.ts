import { afterEach, describe, expect, it, vi } from 'vitest';

import { DisposedError, GpuError, GpuResourceWarning } from '@cuda-typescript/core';

import { Probe } from './support/probe.js';
import { captureWarnings } from './support/warnings.js';

describe('NativeResource', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('starts live and usable', () => {
    const probe = new Probe();
    expect(probe.disposed).toBe(false);
    expect(probe.use()).toBe('used');
    probe.dispose();
  });

  it('releases once, however often dispose() is called', () => {
    const probe = new Probe();
    probe.dispose();
    probe.dispose();
    probe[Symbol.dispose]();
    expect(probe.disposed).toBe(true);
    expect(probe.releases).toBe(1);
  });

  it('is released by `using`, once, even if dispose() was called inside the scope', () => {
    const probe = new Probe();
    {
      using scoped = probe;
      expect(scoped.use()).toBe('used');
      scoped.dispose();
    }
    expect(probe.disposed).toBe(true);
    expect(probe.releases).toBe(1);
  });

  it('is released by `using` when the scope throws', () => {
    const probe = new Probe();
    expect(() => {
      using scoped = probe;
      scoped.use();
      throw new Error('scope failed');
    }).toThrow('scope failed');
    expect(probe.releases).toBe(1);
  });

  it('throws DisposedError naming the resource after dispose()', () => {
    const probe = new Probe('Buffer');
    probe.dispose();
    expect(() => probe.use()).toThrow(DisposedError);
    expect(() => probe.use()).toThrow(GpuError);
    expect(() => probe.use()).toThrow(
      expect.objectContaining({ resource: 'Buffer', message: 'Buffer has been disposed' }),
    );
  });

  it('turns a failed release into a warning, never a throw, and never retries', () => {
    const warnings = captureWarnings();
    const failure = Object.assign(new Error('cuMemFree failed'), { code: 'CUDA_ERROR_UNKNOWN' });
    const probe = new Probe('Buffer', { failure });
    expect(() => {
      probe.dispose();
    }).not.toThrow();
    probe.dispose();
    expect(probe.releases).toBe(1);
    expect(probe.disposed).toBe(true);
    expect(() => probe.use()).toThrow(DisposedError);

    expect(warnings()).toHaveLength(1);
    const [warning] = warnings();
    expect(warning).toBeInstanceOf(GpuResourceWarning);
    expect(warning).toMatchObject({
      name: 'GpuResourceWarning',
      code: 'GPU_RESOURCE_RELEASE_FAILED',
      resource: 'Buffer',
      message: 'Buffer release failed: cuMemFree failed',
    });
    // The native error, with its code, reaches the listener unchanged.
    expect((warning as GpuResourceWarning).cause).toBe(failure);
  });

  it('reports non-Error release failures as text and keeps them as the cause', () => {
    const warnings = captureWarnings();
    new Probe('Probe', { failure: 'status 7' }).dispose();
    expect(warnings()).toEqual([
      expect.objectContaining({
        code: 'GPU_RESOURCE_RELEASE_FAILED',
        message: 'Probe release failed: status 7',
        cause: 'status 7',
      }),
    ]);
  });

  it.each([
    ['a null-prototype object', () => Object.create(null) as unknown, '[object Object]'],
    [
      'an object whose toString throws',
      () => ({
        toString(): string {
          throw new Error('toString failed');
        },
      }),
      '[object Object]',
    ],
  ])('never throws when the release throws %s', (_, failure, text) => {
    const warnings = captureWarnings();
    const thrown = failure();
    const probe = new Probe('Buffer', { failure: thrown });
    expect(() => {
      probe.dispose();
    }).not.toThrow();
    expect(probe.disposed).toBe(true);
    expect(warnings()).toHaveLength(1);
    const [warning] = warnings();
    expect(warning).toBeInstanceOf(GpuResourceWarning);
    expect(warning).toMatchObject({
      code: 'GPU_RESOURCE_RELEASE_FAILED',
      resource: 'Buffer',
      message: `Buffer release failed: ${text}`,
    });
    expect((warning as GpuResourceWarning).cause).toBe(thrown);
  });

  it('keeps a native GpuError, with its code and api, as the warning cause', () => {
    const warnings = captureWarnings();
    const failure = new GpuError('an illegal memory access was encountered', {
      code: 'CUDA_ERROR_ILLEGAL_ADDRESS',
      api: 'cuMemFree',
    });
    const probe = new Probe('Buffer', { failure });
    expect(() => {
      probe.dispose();
    }).not.toThrow();

    expect(warnings()).toHaveLength(1);
    const [warning] = warnings();
    expect(warning).toBeInstanceOf(GpuResourceWarning);
    expect(warning).toMatchObject({
      code: 'GPU_RESOURCE_RELEASE_FAILED',
      resource: 'Buffer',
      message: 'Buffer release failed: an illegal memory access was encountered',
    });
    const { cause } = warning as GpuResourceWarning;
    expect(cause).toBe(failure);
    expect(cause).toBeInstanceOf(GpuError);
    expect((cause as GpuError).code).toBe('CUDA_ERROR_ILLEGAL_ADDRESS');
    expect((cause as GpuError).api).toBe('cuMemFree');
  });

  it('does not throw from `using` when the release fails', () => {
    const warnings = captureWarnings();
    expect(() => {
      using probe = new Probe('Probe', { failure: new Error('boom') });
      probe.use();
    }).not.toThrow();
    expect(warnings()).toHaveLength(1);
  });

  // A short timeout, so a warning that never arrives fails fast instead of hanging.
  it(
    'reaches the process warning listeners as a GpuResourceWarning',
    { timeout: 500 },
    async () => {
      const received = new Promise<Error>((resolve) => {
        process.once('warning', resolve);
      });
      const failure = new Error('busy');
      new Probe('Stream', { failure }).dispose();
      const warning = await received;
      expect(warning).toBeInstanceOf(GpuResourceWarning);
      expect(warning.message).toBe('Stream release failed: busy');
      expect(warning.cause).toBe(failure);
    },
  );
});
