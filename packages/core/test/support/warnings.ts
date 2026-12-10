import { vi } from 'vitest';

/**
 * Spies on `process.emitWarning` without printing. Returns a function that lists
 * the warnings emitted so far. Restore with `vi.restoreAllMocks()`.
 */
export const captureWarnings = (): (() => unknown[]) => {
  const spy = vi.spyOn(process, 'emitWarning').mockImplementation(() => undefined);
  return () => spy.mock.calls.map(([warning]) => warning);
};
