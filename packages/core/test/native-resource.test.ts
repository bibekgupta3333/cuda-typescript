import { afterEach, describe, expect, it, vi } from 'vitest';

import { DisposedError, NativeResource } from '@cuda-typescript/core';

/** Test double: counts releases and can make the release fail. */
class Probe extends NativeResource {
  public releases = 0;
  readonly #failure: unknown;

  constructor(failure?: unknown) {
    super('Probe');
    this.#failure = failure;
  }

  public use(): string {
    this.assertNotDisposed();
    return 'used';
  }

  protected releaseNative(): void {
    this.releases += 1;
    // Native layers can fail with values that aren't Error objects.
    // eslint-disable-next-line @typescript-eslint/only-throw-error
    if (this.#failure !== undefined) throw this.#failure;
  }
}

describe('NativeResource', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('starts live and usable', () => {
    const probe = new Probe();
    expect(probe.disposed).toBe(false);
    expect(probe.use()).toBe('used');
  });

  it('releases once, however often dispose() is called', () => {
    const probe = new Probe();
    probe.dispose();
    probe.dispose();
    expect(probe.disposed).toBe(true);
    expect(probe.releases).toBe(1);
  });

  it('is released by `using`', () => {
    const probe = new Probe();
    {
      using scoped = probe;
      expect(scoped.use()).toBe('used');
    }
    expect(probe.disposed).toBe(true);
    expect(probe.releases).toBe(1);
  });

  it('throws DisposedError naming the resource after dispose()', () => {
    const probe = new Probe();
    probe.dispose();
    expect(() => probe.use()).toThrow(DisposedError);
    expect(() => probe.use()).toThrow('Probe has been disposed');
  });

  it('turns a failed release into a warning, never a throw, and never retries', () => {
    const warn = vi.spyOn(process, 'emitWarning').mockImplementation(() => undefined);
    const probe = new Probe(new Error('cuMemFree failed'));
    expect(() => {
      probe.dispose();
    }).not.toThrow();
    probe.dispose();
    expect(probe.releases).toBe(1);
    expect(probe.disposed).toBe(true);
    expect(warn).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledWith('Probe release failed: cuMemFree failed', {
      type: 'GpuResourceWarning',
    });
  });

  it('reports non-Error release failures as text', () => {
    const warn = vi.spyOn(process, 'emitWarning').mockImplementation(() => undefined);
    new Probe('status 7').dispose();
    expect(warn).toHaveBeenCalledWith('Probe release failed: status 7', {
      type: 'GpuResourceWarning',
    });
  });
});
