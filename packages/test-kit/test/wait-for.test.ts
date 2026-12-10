import { TimeoutError } from '@cuda-typescript/core';
import { describe, expect, it } from 'vitest';

import { waitFor } from '../src/fake/wait-for.js';

const never = new Promise<never>(() => undefined);

describe('waitFor (the fake backend wait policy)', () => {
  it('returns the work itself without options', async () => {
    const work = Promise.resolve(1);
    expect(waitFor(work)).toBe(work);
    await expect(waitFor(work, {})).resolves.toBe(1);
  });

  it('resolves and rejects with the work when it settles in time', async () => {
    const signal = new AbortController().signal;
    await expect(waitFor(Promise.resolve(2), { signal, timeoutMs: 1000 })).resolves.toBe(2);
    const failure = new Error('work failed');
    await expect(waitFor(Promise.reject(failure), { signal })).rejects.toBe(failure);
  });

  it('rejects with an AbortError DOMException at once for an aborted signal', async () => {
    await expect(waitFor(never, { signal: AbortSignal.abort() })).rejects.toMatchObject({
      name: 'AbortError',
    });
  });

  it('rejects with AbortError when the signal aborts during the wait', async () => {
    const controller = new AbortController();
    const waiting = waitFor(never, { signal: controller.signal });
    controller.abort();
    const error: unknown = await waiting.catch((thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(DOMException);
    expect(error).toMatchObject({ name: 'AbortError' });
  });

  it('rejects with TimeoutError after timeoutMs', async () => {
    const error: unknown = await waitFor(never, { timeoutMs: 1 }).catch(
      (thrown: unknown) => thrown,
    );
    expect(error).toBeInstanceOf(TimeoutError);
    expect(error).toMatchObject({ timeoutMs: 1 });
  });

  it.each([-1, Number.NaN, Number.POSITIVE_INFINITY])(
    'rejects timeoutMs %s with RangeError',
    async (timeoutMs) => {
      await expect(waitFor(never, { timeoutMs })).rejects.toThrow(RangeError);
    },
  );
});
