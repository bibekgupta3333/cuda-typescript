// The suite's own helpers must fail loudly when a backend misbehaves; the fake never
// triggers these paths, so they are tested directly.
import { describe, expect, it } from 'vitest';

import { firstDifference, SuiteContext, thrownBy } from '../src/suite/suite-context.js';
import { FakeBackend } from '../src/index.js';

const context = (): SuiteContext =>
  new SuiteContext({ label: 'unit', createBackend: () => new FakeBackend() });

describe('SuiteContext.rejectionOf', () => {
  it('returns the rejection reason', async () => {
    const reason = new Error('no');
    await expect(context().rejectionOf(() => Promise.reject(reason))).resolves.toBe(reason);
  });

  it('fails when the call throws synchronously instead of rejecting', async () => {
    const thrown = new Error('sync');
    await expect(
      context().rejectionOf(() => {
        throw thrown;
      }),
    ).rejects.toMatchObject({
      message: expect.stringContaining('synchronously') as string,
      cause: thrown,
    });
  });

  it('fails when the promise resolves', async () => {
    await expect(context().rejectionOf(() => Promise.resolve(1))).rejects.toThrow(/resolved/);
  });

  it('throws when used outside a test', () => {
    expect(() => context().backend).toThrow(/outside a test/);
  });
});

describe('thrownBy', () => {
  it('returns what the call throws, and fails if it returns', () => {
    const error = new Error('x');
    expect(
      thrownBy(() => {
        throw error;
      }),
    ).toBe(error);
    expect(() => thrownBy(() => 1)).toThrow(/expected the call to throw/);
  });
});

describe('firstDifference', () => {
  it('finds the first differing byte, or -1', () => {
    expect(firstDifference(new Uint8Array([1, 2]), new Uint8Array([1, 2]))).toBe(-1);
    expect(firstDifference(new Uint8Array([1, 2]), new Uint8Array([1, 3]))).toBe(1);
    expect(firstDifference(new Uint8Array([1]), new Uint8Array([1, 2]))).toBe(1);
  });
});

describe('SuiteContext.casesOf', () => {
  it('names the follow-up of a gap in the title', () => {
    const ctx = new SuiteContext({
      label: 'unit',
      createBackend: () => new FakeBackend(),
      gaps: { waitOptions: 'WBS 2.9' },
    });
    expect(ctx.casesOf('waitOptions').titleSuffix).toContain('WBS 2.9');
    expect(context().casesOf('waitOptions').titleSuffix).toBe('');
  });
});
