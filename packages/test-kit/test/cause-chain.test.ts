import { describe, expect, it } from 'vitest';

import { causeChain } from '../src/index.js';

describe('causeChain', () => {
  it('lists an error and its causes in order', () => {
    const root = new Error('native');
    const middle = new Error('mapped', { cause: root });
    const top = new Error('top', { cause: middle });
    expect(causeChain(top)).toEqual([top, middle, root]);
  });

  it('stops at non-objects and at cycles', () => {
    expect(causeChain('text')).toEqual(['text']);
    expect(causeChain(null)).toEqual([null]);
    const a = new Error('a');
    const b = new Error('b', { cause: a });
    Object.assign(a, { cause: b });
    expect(causeChain(b)).toEqual([b, a]);
    const withPrimitiveCause = new Error('x', { cause: 7 });
    expect(causeChain(withPrimitiveCause)).toEqual([withPrimitiveCause, 7]);
  });
});
