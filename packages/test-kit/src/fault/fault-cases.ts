import type { FaultCall } from './fault-plan.js';

/** One fault-injection test case: fail `api` with `code`. */
export interface FaultCase<Api extends string> {
  readonly api: Api;
  readonly code: number;
}

/** One call to fail in a replayed sequence: call `nth` of `api`. */
export interface FaultPoint<Api extends string> {
  readonly api: Api;
  readonly nth: number;
}

/** Every pairing of `apis` with `codes`, API-major, for "each call × each failure" tables. */
export const faultCases = <Api extends string>(
  apis: readonly Api[],
  codes: readonly number[],
): readonly FaultCase<Api>[] => apis.flatMap((api) => codes.map((code) => ({ api, code })));

/**
 * One fault point per call in a recorded run (`FaultPlan.calls` of a run without
 * faults). Replaying the run once per point, with that call failed, tests the rollback
 * after every step that can fail.
 */
export const faultPoints = <Api extends string>(
  calls: readonly FaultCall<Api>[],
): readonly FaultPoint<Api>[] => calls.map(({ api, nth }) => ({ api, nth }));
