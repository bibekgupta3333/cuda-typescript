import type { Backend } from '@cuda-typescript/core';

/**
 * Contract features a backend may not implement yet, each with what it covers. A
 * backend lists the ones it lacks in {@link BackendSuiteHarness.gaps}.
 */
export const SUITE_FEATURES = Object.freeze({
  waitOptions: 'abort and timeout of every wait (WBS 2.9)',
} as const);

/** A contract feature that a backend may list as a known gap. */
export type SuiteFeature = keyof typeof SUITE_FEATURES;

/** Injects native release failures into a backend, for the lifecycle cases. */
export interface ReleaseFaultInjector {
  /**
   * Makes the next native release of a resource of `backend` fail, without releasing
   * the handle.
   *
   * @returns The native error code the failure carries, which the warning's `cause` must keep.
   */
  readonly failNextRelease: (backend: Backend) => string | number;
}

/**
 * How the shared suite reaches one backend. A backend package's own test passes this
 * to `describeBackendSuite`, so the test-kit never imports a backend.
 */
export interface BackendSuiteHarness {
  /** Shown in the suite's title, for example `metal`. */
  readonly label: string;
  /**
   * Creates a fresh backend. Called once for the suite, and again by the cases that
   * dispose a device, so it must be cheap and must not share devices between calls.
   */
  readonly createBackend: () => Backend;
  /**
   * Fault injection for the failed-release cases. Without it those cases are skipped
   * (fault injection for each backend is WBS 10.5a and 10.5b).
   */
  readonly faults?: ReleaseFaultInjector;
  /**
   * Features the backend doesn't implement yet, each mapped to the follow-up that will
   * (for example `'WBS 2.9'`). Their cases run as expected failures (`it.fails`), so
   * they are still executed, and the run fails once the feature works and the gap
   * entry is stale.
   */
  readonly gaps?: Readonly<Partial<Record<SuiteFeature, string>>>;
  /**
   * Iterations of the `spin` kernel. One launch must take far longer than a 1 ms
   * timeout (at least about 20 ms). Default {@link DEFAULT_SPIN_ITERATIONS}.
   */
  readonly spinIterations?: number;
  /** Per-test timeout, in milliseconds. Default 30,000. */
  readonly testTimeoutMs?: number;
}

/** Default iterations of the `spin` kernel: about 130 ms on an Apple M4 Pro (2026-12-10). */
export const DEFAULT_SPIN_ITERATIONS = 10_000_000;
