/** Names of the function-valued members of `Api` (the calls a fake can fail). */
export type MethodOf<Api> = {
  [K in keyof Api]-?: Api[K] extends (...args: never[]) => unknown ? K : never;
}[keyof Api] &
  string;

/** The parameter list of `Api[M]`. */
export type ArgsOf<Api, M extends MethodOf<Api>> = Api[M] extends (...args: infer A) => unknown
  ? A
  : never;

/**
 * Which calls of one method a {@link FaultPlan} rule fails.
 */
export interface FaultRuleOptions<Args extends readonly unknown[]> {
  /** Matching calls to let through before the first failure. Default 0. */
  readonly skip?: number;
  /** Matching calls to fail. Default 1; `Infinity` fails every later matching call. */
  readonly times?: number;
  /** Only calls whose arguments satisfy this predicate match. Default: every call. */
  readonly when?: (...args: Args) => boolean;
}

/** One call a fake reported to its plan, in call order. */
export interface RecordedCall<M extends string> {
  readonly method: M;
  readonly args: readonly unknown[];
}

/** The `occurrence`-th call (0-based) of `method`: one place a fault can be injected. */
export interface FaultPoint<M extends string> {
  readonly method: M;
  readonly occurrence: number;
}

/** A rule that has not failed as many calls as it was asked to. */
export interface UnfiredRule<M extends string> {
  readonly method: M;
  /** Calls the rule still had to fail (`Infinity` if it never fired at all). */
  readonly remaining: number;
}

interface Rule<M extends string, Fault> {
  readonly method: M;
  readonly fault: Fault;
  readonly when: (...args: readonly unknown[]) => boolean;
  readonly unbounded: boolean;
  skip: number;
  times: number;
  fired: number;
}

const nonNegativeInteger = (value: number, label: string): number => {
  if (!(Number.isInteger(value) && value >= 0) && value !== Number.POSITIVE_INFINITY) {
    throw new RangeError(
      `${label} must be a non-negative integer or Infinity, got ${String(value)}`,
    );
  }
  return value;
};

/**
 * The fault-injection plan of one fake native layer (WBS 10.5a, 10.5b): which calls
 * fail, and with what. Backend-neutral: `Api` is the native interface the fake
 * implements (for example `MetalNative`) and `Fault` whatever the fake turns into a
 * failure (a thrown error, a `CUresult`, ...). The fake calls {@link FaultPlan.next}
 * at the top of every method and injects the fault it returns.
 *
 * The plan also records every call, so a test can enumerate every place a scenario
 * reaches the native layer ({@link FaultPlan.points}) and fail each one in turn, and
 * can prove that its faults really fired ({@link FaultPlan.assertAllFired}): a fault
 * that never fires makes a test pass without testing anything.
 */
export class FaultPlan<Api extends object, Fault> {
  readonly #rules: Rule<MethodOf<Api>, Fault>[] = [];
  readonly #calls: RecordedCall<MethodOf<Api>>[] = [];

  /** Every call reported through {@link FaultPlan.next}, in order. */
  public get calls(): readonly RecordedCall<MethodOf<Api>>[] {
    return this.#calls;
  }

  /** Rules that have not failed as many calls as they were asked to. */
  public get unfired(): readonly UnfiredRule<MethodOf<Api>>[] {
    return this.#rules
      .filter((rule) => (rule.unbounded ? rule.fired === 0 : rule.times > 0))
      .map((rule) => ({
        method: rule.method,
        remaining: rule.unbounded ? Number.POSITIVE_INFINITY : rule.times,
      }));
  }

  /**
   * Fails calls of `method` with `fault`: by default the next one only.
   *
   * @throws RangeError if `skip` or `times` is negative or not an integer.
   */
  public fail<M extends MethodOf<Api>>(
    method: M,
    fault: Fault,
    options: FaultRuleOptions<ArgsOf<Api, M>> = {},
  ): this {
    const times = nonNegativeInteger(options.times ?? 1, 'times');
    const when = options.when as ((...args: readonly unknown[]) => boolean) | undefined;
    this.#rules.push({
      method,
      fault,
      when: when ?? (() => true),
      unbounded: times === Number.POSITIVE_INFINITY,
      skip: nonNegativeInteger(options.skip ?? 0, 'skip'),
      times,
      fired: 0,
    });
    return this;
  }

  /** Fails exactly the call at `point` (see {@link FaultPlan.points}). */
  public failAt(point: FaultPoint<MethodOf<Api>>, fault: Fault): this {
    return this.fail(point.method, fault, { skip: point.occurrence });
  }

  /**
   * Records a call and returns the fault to inject, or `undefined` to let it through.
   * The first matching rule that has no calls left to skip fires; every other matching
   * rule counts the call against its `skip`.
   */
  public next<M extends MethodOf<Api>>(method: M, args: ArgsOf<Api, M>): Fault | undefined {
    this.#calls.push({ method, args });
    let fired: Rule<MethodOf<Api>, Fault> | undefined;
    for (const rule of this.#rules) {
      if (rule.method !== method || rule.times === 0 || !rule.when(...args)) continue;
      if (rule.skip > 0) {
        rule.skip -= 1;
      } else {
        fired ??= rule;
      }
    }
    if (fired === undefined) return undefined;
    fired.times -= 1;
    fired.fired += 1;
    return fired.fault;
  }

  /** Number of recorded calls of `method`. */
  public callCount(method: MethodOf<Api>): number {
    return this.#calls.filter((call) => call.method === method).length;
  }

  /**
   * Every call recorded so far as a {@link FaultPoint}, in call order, optionally only
   * those of `methods`. Run a scenario once without faults, then fail each point in a
   * fresh run to test every native failure the scenario can meet.
   */
  public points(methods?: readonly MethodOf<Api>[]): FaultPoint<MethodOf<Api>>[] {
    const seen = new Map<MethodOf<Api>, number>();
    return this.#calls.flatMap(({ method }) => {
      const occurrence = seen.get(method) ?? 0;
      seen.set(method, occurrence + 1);
      return methods === undefined || methods.includes(method) ? [{ method, occurrence }] : [];
    });
  }

  /**
   * @throws Error naming every rule that has not fired as often as it was asked to.
   */
  public assertAllFired(): void {
    const unfired = this.unfired;
    if (unfired.length === 0) return;
    const list = unfired
      .map(({ method, remaining }) => `${method} (${String(remaining)} left)`)
      .join(', ');
    throw new Error(`Injected faults never fired: ${list}`);
  }

  /** Forgets every rule and every recorded call. */
  public clear(): void {
    this.#rules.length = 0;
    this.#calls.length = 0;
  }
}
