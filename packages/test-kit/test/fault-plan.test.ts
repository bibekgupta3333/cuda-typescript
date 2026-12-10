import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { assertProperty, FaultPlan, faultCases, faultPoints } from '../src/index.js';

type Api = 'create' | 'use' | 'destroy';

/** A fake call whose behavior returns `status` and counts how often it ran. */
const fakeCall = (plan: FaultPlan<Api>, api: Api, status = 0) => {
  let ran = 0;
  const result = plan.call(api, [api], () => {
    ran += 1;
    return status;
  });
  return { result, ran };
};

describe('FaultPlan', () => {
  it('runs the fake and logs its result when no fault is planned', () => {
    const plan = new FaultPlan<Api>();
    expect(fakeCall(plan, 'create', 0)).toEqual({ result: 0, ran: 1 });
    expect(fakeCall(plan, 'use', 400)).toEqual({ result: 400, ran: 1 });
    expect(plan.calls).toEqual([
      { sequence: 1, api: 'create', nth: 1, args: ['create'], result: 0, injected: false },
      { sequence: 2, api: 'use', nth: 1, args: ['use'], result: 400, injected: false },
    ]);
    expect(plan.injected()).toEqual([]);
  });

  it('fails exactly call N of an API, without running the fake for it', () => {
    const plan = new FaultPlan<Api>().failCall('use', 2, 2);
    expect(fakeCall(plan, 'use')).toEqual({ result: 0, ran: 1 });
    expect(fakeCall(plan, 'create')).toEqual({ result: 0, ran: 1 });
    expect(fakeCall(plan, 'use')).toEqual({ result: 2, ran: 0 });
    expect(fakeCall(plan, 'use')).toEqual({ result: 0, ran: 1 });
    expect(plan.injected()).toMatchObject([{ api: 'use', nth: 2, sequence: 3, result: 2 }]);
    expect(plan.pending()).toEqual([]);
  });

  it('fails every call of an API until the faults are cleared', () => {
    const plan = new FaultPlan<Api>().failEveryCall('destroy', 700);
    expect([fakeCall(plan, 'destroy'), fakeCall(plan, 'destroy')]).toEqual([
      { result: 700, ran: 0 },
      { result: 700, ran: 0 },
    ]);
    expect(plan.pending()).toEqual([{ api: 'destroy', nth: 'every', code: 700 }]);
    plan.clearFaults();
    expect(fakeCall(plan, 'destroy')).toEqual({ result: 0, ran: 1 });
    expect(plan.countOf('destroy')).toBe(3);
  });

  it('prefers a specific-call fault over an every-call fault', () => {
    const plan = new FaultPlan<Api>().failEveryCall('use', 1).failCall('use', 2, 999);
    expect([1, 2, 3].map(() => fakeCall(plan, 'use').result)).toEqual([1, 999, 1]);
  });

  it('replaces an earlier fault for the same call', () => {
    const plan = new FaultPlan<Api>().failCall('use', 1, 1).failCall('use', 1, 3);
    expect(fakeCall(plan, 'use').result).toBe(3);
  });

  it('counts calls over its lifetime, so a fault planned for a past call never fires', () => {
    const plan = new FaultPlan<Api>();
    fakeCall(plan, 'create');
    plan.failCall('create', 1, 2);
    expect(fakeCall(plan, 'create')).toEqual({ result: 0, ran: 1 });
    expect(plan.pending()).toEqual([{ api: 'create', nth: 1, code: 2 }]);
  });

  it('reports the per-API log, the call sequence and counts', () => {
    const plan = new FaultPlan<Api>();
    for (const api of ['create', 'use', 'use', 'destroy'] as const) fakeCall(plan, api);
    expect(plan.sequence()).toEqual(['create', 'use', 'use', 'destroy']);
    expect(plan.callsOf('use').map(({ nth, sequence }) => [nth, sequence])).toEqual([
      [1, 2],
      [2, 3],
    ]);
    expect(plan.countOf('use')).toBe(2);
    expect(plan.countOf('create')).toBe(1);
    expect(new FaultPlan<Api>().countOf('use')).toBe(0);
  });

  it('freezes logged calls', () => {
    const plan = new FaultPlan<Api>();
    fakeCall(plan, 'create');
    expect(Object.isFrozen(plan.calls[0])).toBe(true);
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])('rejects call number %s', (nth) => {
    expect(() => new FaultPlan<Api>().failCall('use', nth, 1)).toThrow(RangeError);
  });

  it.each([0, 1.5, Number.NaN])(
    'rejects injecting status %s (success or not an integer)',
    (code) => {
      const plan = new FaultPlan<Api>();
      expect(() => plan.failCall('use', 1, code)).toThrow(/other than success \(0\)/);
      expect(() => plan.failEveryCall('use', code)).toThrow(RangeError);
    },
  );

  it('honors a custom success code', () => {
    const plan = new FaultPlan<Api>({ successCode: 1 });
    expect(plan.successCode).toBe(1);
    expect(() => plan.failCall('use', 1, 1)).toThrow(/other than success \(1\)/);
    expect(() => plan.failCall('use', 1, 0)).not.toThrow();
  });

  it('fails only the planned call in any call sequence (property)', () => {
    const apis: readonly Api[] = ['create', 'use', 'destroy'];
    assertProperty(
      fc.property(
        fc.array(fc.constantFrom(...apis), { minLength: 1, maxLength: 30 }),
        fc.constantFrom(...apis),
        fc.integer({ min: 1, max: 10 }),
        fc.integer({ min: 1, max: 1000 }),
        (sequence, api, nth, code) => {
          const plan = new FaultPlan<Api>().failCall(api, nth, code);
          const results = sequence.map((name) => fakeCall(plan, name).result);
          const target = plan.calls.findIndex((call) => call.api === api && call.nth === nth);
          results.forEach((result, index) => {
            expect(result).toBe(index === target ? code : 0);
          });
          expect(plan.pending().length).toBe(target === -1 ? 1 : 0);
        },
      ),
    );
  });
});

describe('faultCases', () => {
  it('pairs every API with every code, API-major', () => {
    expect(faultCases(['create', 'use'], [1, 2])).toEqual([
      { api: 'create', code: 1 },
      { api: 'create', code: 2 },
      { api: 'use', code: 1 },
      { api: 'use', code: 2 },
    ]);
    expect(faultCases([], [1])).toEqual([]);
  });
});

describe('faultPoints', () => {
  it('turns a recorded run into one fault point per call', () => {
    const plan = new FaultPlan<Api>();
    for (const api of ['create', 'use', 'create'] as const) fakeCall(plan, api);
    expect(faultPoints(plan.calls)).toEqual([
      { api: 'create', nth: 1 },
      { api: 'use', nth: 1 },
      { api: 'create', nth: 2 },
    ]);
  });
});
