import { describe, expect, it } from 'vitest';

import { causeChain, FaultPlan } from '../src/index.js';

/** A stand-in native interface: the plan only looks at method names and arguments. */
interface Api {
  readonly version: string;
  open(ordinal: number): number;
  release(handle: number): void;
}

const plan = (): FaultPlan<Api, string> => new FaultPlan<Api, string>();

describe('FaultPlan', () => {
  it('lets calls through and records them when nothing is planned', () => {
    const faults = plan();
    expect(faults.next('open', [0])).toBeUndefined();
    expect(faults.next('release', [1])).toBeUndefined();
    expect(faults.calls).toEqual([
      { method: 'open', args: [0] },
      { method: 'release', args: [1] },
    ]);
    expect(faults.callCount('open')).toBe(1);
    expect(faults.unfired).toEqual([]);
    expect(() => {
      faults.assertAllFired();
    }).not.toThrow();
  });

  it('fails the next call of a method once by default', () => {
    const faults = plan().fail('open', 'E1');
    expect(faults.next('release', [1])).toBeUndefined();
    expect(faults.next('open', [0])).toBe('E1');
    expect(faults.next('open', [0])).toBeUndefined();
  });

  it('skips matching calls first and fails `times` calls', () => {
    const faults = plan().fail('open', 'E', { skip: 1, times: 2 });
    expect([0, 1, 2, 3].map((i) => faults.next('open', [i]))).toEqual([
      undefined,
      'E',
      'E',
      undefined,
    ]);
  });

  it('fails every later call with times: Infinity', () => {
    const faults = plan().fail('open', 'E', { times: Number.POSITIVE_INFINITY });
    expect(faults.unfired).toEqual([{ method: 'open', remaining: Number.POSITIVE_INFINITY }]);
    for (let i = 0; i < 5; i += 1) expect(faults.next('open', [i])).toBe('E');
    expect(faults.unfired).toEqual([]);
  });

  it('matches only calls whose arguments satisfy `when`, and counts skips among them', () => {
    const faults = plan().fail('open', 'odd', { when: (ordinal) => ordinal % 2 === 1, skip: 1 });
    expect([1, 2, 3, 4, 5].map((i) => faults.next('open', [i]))).toEqual([
      undefined,
      undefined,
      'odd',
      undefined,
      undefined,
    ]);
  });

  it('fires the first eligible rule; other matching rules count the call', () => {
    const faults = plan().fail('open', 'A').fail('open', 'B', { skip: 1 });
    expect(faults.next('open', [0])).toBe('A');
    // B skipped the first call, so it fires on the second.
    expect(faults.next('open', [0])).toBe('B');
    expect(faults.next('open', [0])).toBeUndefined();
  });

  it('enumerates fault points by method and occurrence, optionally filtered', () => {
    const faults = plan();
    faults.next('open', [0]);
    faults.next('release', [1]);
    faults.next('open', [1]);
    expect(faults.points()).toEqual([
      { method: 'open', occurrence: 0 },
      { method: 'release', occurrence: 0 },
      { method: 'open', occurrence: 1 },
    ]);
    expect(faults.points(['open'])).toEqual([
      { method: 'open', occurrence: 0 },
      { method: 'open', occurrence: 1 },
    ]);
  });

  it('fails exactly the call at a fault point', () => {
    const faults = plan().failAt({ method: 'open', occurrence: 2 }, 'third');
    expect([0, 1, 2, 3].map((i) => faults.next('open', [i]))).toEqual([
      undefined,
      undefined,
      'third',
      undefined,
    ]);
  });

  it('names the rules that never fired', () => {
    const faults = plan().fail('open', 'E', { times: 2 }).fail('release', 'R');
    faults.next('open', [0]);
    expect(faults.unfired).toEqual([
      { method: 'open', remaining: 1 },
      { method: 'release', remaining: 1 },
    ]);
    expect(() => {
      faults.assertAllFired();
    }).toThrow('Injected faults never fired: open (1 left), release (1 left)');
  });

  it('forgets rules and calls on clear', () => {
    const faults = plan().fail('open', 'E');
    faults.next('release', [1]);
    faults.clear();
    expect(faults.calls).toEqual([]);
    expect(faults.next('open', [0])).toBeUndefined();
  });

  it.each([-1, 1.5, Number.NaN])('rejects skip or times of %s', (value) => {
    expect(() => plan().fail('open', 'E', { skip: value })).toThrow(RangeError);
    expect(() => plan().fail('open', 'E', { times: value })).toThrow(RangeError);
  });
});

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
