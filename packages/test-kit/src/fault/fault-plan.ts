/** One call a fake made through a {@link FaultPlan}, in call order. */
export interface FaultCall<Api extends string> {
  /** 1-based position among all calls through the plan. */
  readonly sequence: number;
  readonly api: Api;
  /** 1-based position among the calls of `api`. */
  readonly nth: number;
  readonly args: readonly unknown[];
  /** The status the call returned (injected or produced by the fake). */
  readonly result: number;
  /** `true` when the plan injected `result` and the fake's behavior did not run. */
  readonly injected: boolean;
}

/** A planned failure: call `nth` of `api` returns `code`; `nth` is `'every'` for every call. */
export interface PlannedFault<Api extends string> {
  readonly api: Api;
  readonly nth: number | 'every';
  readonly code: number;
}

/** Options for {@link FaultPlan}. */
export interface FaultPlanOptions {
  /**
   * The status that means success, which a fault can't inject. Default `0`
   * (`CUDA_SUCCESS`, `NVRTC_SUCCESS`).
   */
  readonly successCode?: number;
}

const assertPositiveInteger = (nth: number): void => {
  if (!Number.isSafeInteger(nth) || nth < 1) {
    throw new RangeError(`nth must be a positive integer (calls count from 1), got ${String(nth)}`);
  }
};

/**
 * A fault-injection plan for a fake native API whose calls return integer status codes
 * (WBS 10.5a, 10.5b). It knows nothing about CUDA, NVRTC or Metal: a fake routes every
 * call through {@link FaultPlan.call}, and the plan either injects a planned failure
 * (the fake's behavior doesn't run, so a failed create creates nothing) or runs the fake
 * and records what it returned.
 *
 * ```ts
 * const plan = new FaultPlan<'cuInit' | 'cuMemAlloc'>();
 * plan.failCall('cuMemAlloc', 2, 2); // the second cuMemAlloc returns CUDA_ERROR_OUT_OF_MEMORY
 * plan.failEveryCall('cuInit', 100); // every cuInit returns CUDA_ERROR_NO_DEVICE
 * ```
 *
 * A fault for a specific call wins over a fault for every call of the same API.
 */
export class FaultPlan<Api extends string> {
  /** The status that means success. */
  public readonly successCode: number;
  readonly #nthFaults = new Map<Api, Map<number, number>>();
  readonly #everyFaults = new Map<Api, number>();
  readonly #calls: FaultCall<Api>[] = [];
  readonly #counts = new Map<Api, number>();

  constructor(options: FaultPlanOptions = {}) {
    this.successCode = options.successCode ?? 0;
  }

  /** Every call so far, in order. */
  public get calls(): readonly FaultCall<Api>[] {
    return this.#calls;
  }

  /**
   * Makes call `nth` (counting from 1, over the plan's lifetime) of `api` return `code`.
   * Replaces an earlier fault for the same call.
   *
   * @throws {RangeError} if `nth` isn't a positive integer, or `code` isn't an integer
   *   other than {@link FaultPlan.successCode}
   */
  public failCall(api: Api, nth: number, code: number): this {
    assertPositiveInteger(nth);
    this.#assertFailureCode(code);
    let faults = this.#nthFaults.get(api);
    if (faults === undefined) {
      faults = new Map();
      this.#nthFaults.set(api, faults);
    }
    faults.set(nth, code);
    return this;
  }

  /**
   * Makes every later call of `api` return `code`, until {@link FaultPlan.clearFaults}.
   *
   * @throws {RangeError} if `code` isn't an integer other than {@link FaultPlan.successCode}
   */
  public failEveryCall(api: Api, code: number): this {
    this.#assertFailureCode(code);
    this.#everyFaults.set(api, code);
    return this;
  }

  /** Removes every planned fault. The call log and call counts are kept. */
  public clearFaults(): this {
    this.#nthFaults.clear();
    this.#everyFaults.clear();
    return this;
  }

  /**
   * Routes one call of a fake: returns the planned failure code without running `run`,
   * or else runs `run` and returns its status. Either way the call is logged.
   */
  public call(api: Api, args: readonly unknown[], run: () => number): number {
    const nth = (this.#counts.get(api) ?? 0) + 1;
    this.#counts.set(api, nth);
    const planned = this.#nthFaults.get(api)?.get(nth) ?? this.#everyFaults.get(api);
    if (planned !== undefined) this.#nthFaults.get(api)?.delete(nth);
    const result = planned ?? run();
    this.#calls.push(
      Object.freeze({
        sequence: this.#calls.length + 1,
        api,
        nth,
        args,
        result,
        injected: planned !== undefined,
      }),
    );
    return result;
  }

  /** How many times `api` has been called. */
  public countOf(api: Api): number {
    return this.#counts.get(api) ?? 0;
  }

  /** The calls of `api`, in order. */
  public callsOf(api: Api): readonly FaultCall<Api>[] {
    return this.#calls.filter((call) => call.api === api);
  }

  /** The API names in call order, for asserting a call sequence. */
  public sequence(): readonly Api[] {
    return this.#calls.map((call) => call.api);
  }

  /** The calls whose result was injected. */
  public injected(): readonly FaultCall<Api>[] {
    return this.#calls.filter((call) => call.injected);
  }

  /**
   * Planned faults that haven't fired: every specific-call fault whose call hasn't
   * happened, and every every-call fault. A test asserts this is free of specific-call
   * faults to prove the failure it planned was actually reached.
   */
  public pending(): readonly PlannedFault<Api>[] {
    const specific = [...this.#nthFaults].flatMap(([api, faults]) =>
      [...faults].map(([nth, code]) => ({ api, nth, code })),
    );
    const every = [...this.#everyFaults].map(([api, code]) => ({
      api,
      nth: 'every' as const,
      code,
    }));
    return [...specific, ...every];
  }

  #assertFailureCode(code: number): void {
    if (!Number.isSafeInteger(code) || code === this.successCode) {
      throw new RangeError(
        `A fault must inject an integer status other than success (${String(this.successCode)}), got ${String(code)}`,
      );
    }
  }
}
