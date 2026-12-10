import { describe } from 'vitest';

import type { BackendSuiteHarness } from './backend-suite-harness.js';
import { describeAllocationCases } from './cases/allocation-cases.js';
import { describeCompileCases } from './cases/compile-cases.js';
import { describeDeviceCases } from './cases/device-cases.js';
import { describeInFlightDisposeCases } from './cases/in-flight-dispose-cases.js';
import { describeKernelCases } from './cases/kernel-cases.js';
import { describeLaunchValidationCases } from './cases/launch-validation-cases.js';
import { describeLifecycleCases } from './cases/lifecycle-cases.js';
import { describeOrderingCases } from './cases/ordering-cases.js';
import { describeWaitCases } from './cases/wait-cases.js';
import { SuiteContext } from './suite-context.js';

const DEFAULT_TEST_TIMEOUT_MS = 30_000;

/**
 * Registers the shared backend suite (WBS 2.6) for the backend the harness creates:
 * every behavior in the backend contract's shared-suite list
 * (`docs/architecture/backend-contract.md`). Call it at the top level of a test file,
 * with `await`, from the backend package's own tests; the test-kit never imports a
 * backend, so there is no dependency cycle.
 *
 * It probes `isAvailable()` first. On a host where the backend is unavailable, every
 * case is registered as skipped, with the reason in the suite's title; a hardware run
 * that must not skip checks availability itself.
 *
 * Behaviors whose contract isn't specified yet are `it.todo` naming their WBS task:
 * events (2.1) and device failure (2.10).
 *
 * @example
 * ```ts
 * await describeBackendSuite({ label: 'fake', createBackend: () => new FakeBackend() });
 * ```
 */
export const describeBackendSuite = async (harness: BackendSuiteHarness): Promise<void> => {
  const availability = await harness.createBackend().isAvailable();
  const skipReason = availability.available ? '' : ` (skipped: ${availability.reason})`;
  const options = { timeout: harness.testTimeoutMs ?? DEFAULT_TEST_TIMEOUT_MS };
  describe.skipIf(!availability.available)(
    `shared backend suite: ${harness.label}${skipReason}`,
    options,
    () => {
      const ctx = new SuiteContext(harness);
      ctx.install();
      describeDeviceCases(ctx);
      describeAllocationCases(ctx);
      describeCompileCases(ctx);
      describeKernelCases(ctx);
      describeLaunchValidationCases(ctx);
      describeLifecycleCases(ctx);
      describeOrderingCases(ctx);
      describeWaitCases(ctx);
      describeInFlightDisposeCases(ctx);
    },
  );
};
