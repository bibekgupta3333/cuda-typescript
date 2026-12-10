// Leak warning under forced GC (WBS 2.2). The core Vitest project runs with
// `--expose-gc` (vitest.config.ts), so `globalThis.gc` exists.
import { setTimeout as delay } from 'node:timers/promises';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { GpuResourceWarning } from '@cuda-typescript/core';

import { Probe, type ReleaseLedger } from './support/probe.js';
import { captureWarnings } from './support/warnings.js';

/** Attempts before a test gives up waiting for the GC; each attempt is one full GC. */
const MAX_GC_ATTEMPTS = 50;

/**
 * Runs a full GC from a task with an empty stack. A synchronous `gc()` on Node 26
 * scans the stack conservatively and can keep the probes alive.
 */
const forceGc = async (): Promise<void> => {
  const { gc } = globalThis;
  if (gc === undefined) throw new Error('Run the core tests with --expose-gc (vitest.config.ts)');
  await gc({ type: 'major', execution: 'async' });
};

/**
 * Creates a probe in its own frame, runs `use` on it, and returns only a weak
 * reference, so nothing on the test's stack keeps the probe alive.
 */
const abandon = (
  kind: string,
  ledger: ReleaseLedger,
  use: (probe: Probe) => void = () => undefined,
  failure?: unknown,
): WeakRef<Probe> => {
  const probe = new Probe(kind, { ledger, failure });
  use(probe);
  return new WeakRef(probe);
};

const leakWarnings = (warnings: readonly unknown[], kind: string): GpuResourceWarning[] =>
  warnings.filter(
    (warning): warning is GpuResourceWarning =>
      warning instanceof GpuResourceWarning &&
      warning.code === 'GPU_RESOURCE_LEAKED' &&
      warning.resource === kind,
  );

/**
 * Abandons an undisposed sentinel next to `refs`, then forces GC until every probe
 * is collected and the sentinel's leak warning has arrived.
 *
 * Every resource shares one `FinalizationRegistry`, and that registry's cleanup
 * task handles all of its cleared cells. So once the sentinel's warning has arrived
 * and every probe is collected, a missing warning for another probe means none was
 * emitted, not that it is late. Not verified against V8 documentation: this relies
 * on observed V8 behavior and on the probes being cleared no later than the sentinel.
 */
const collect = async (
  warnings: () => readonly unknown[],
  ...refs: WeakRef<Probe>[]
): Promise<void> => {
  const sentinel = abandon('Sentinel', { releases: 0 });
  for (let attempt = 0; attempt < MAX_GC_ATTEMPTS; attempt += 1) {
    await forceGc();
    await delay(1);
    const collected = [sentinel, ...refs].every((ref) => ref.deref() === undefined);
    if (collected && leakWarnings(warnings(), 'Sentinel').length > 0) return;
  }
  throw new Error('the probes were not garbage-collected');
};

describe('NativeResource leak warning (forced GC)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('warns once when a resource is collected without dispose(), and never releases it', async () => {
    const warnings = captureWarnings();
    const ledger = { releases: 0 };

    await collect(warnings, abandon('LeakedBuffer', ledger));

    const leaks = leakWarnings(warnings(), 'LeakedBuffer');
    expect(leaks).toHaveLength(1);
    expect(leaks[0]?.name).toBe('GpuResourceWarning');
    expect(leaks[0]?.message).toBe(
      'LeakedBuffer was garbage-collected without dispose(); its native handle was leaked, not released. Call dispose() or declare it with `using`.',
    );
    // A leak is preferred to a use-after-free: the finalizer never frees.
    expect(ledger.releases).toBe(0);
  });

  it('does not warn for a resource that was disposed, or released by `using`', async () => {
    const warnings = captureWarnings();
    const ledger = { releases: 0 };

    await collect(
      warnings,
      abandon('DisposedBuffer', ledger, (probe) => {
        probe.dispose();
      }),
      abandon('ScopedBuffer', ledger, (probe) => {
        using scoped = probe;
        scoped.use();
      }),
    );

    expect(leakWarnings(warnings(), 'DisposedBuffer')).toEqual([]);
    expect(leakWarnings(warnings(), 'ScopedBuffer')).toEqual([]);
    expect(ledger.releases).toBe(2);
  });

  // The spy keeps the release-failed warning. This also checks that a kept warning
  // does not keep the resource alive through its unformatted V8 stack.
  it('reports a failed release once, from dispose(), and not again as a leak', async () => {
    const warnings = captureWarnings();
    const ledger = { releases: 0 };

    await collect(
      warnings,
      abandon(
        'FailingBuffer',
        ledger,
        (probe) => {
          probe.dispose();
        },
        new Error('busy'),
      ),
    );

    expect(leakWarnings(warnings(), 'FailingBuffer')).toEqual([]);
    expect(warnings()).toContainEqual(
      expect.objectContaining({ code: 'GPU_RESOURCE_RELEASE_FAILED', resource: 'FailingBuffer' }),
    );
    expect(ledger.releases).toBe(1);
  });
});
