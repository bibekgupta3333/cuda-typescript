/**
 * Describes any thrown value as a string, and never throws itself. Used where a
 * failure must be reported without failing again: `dispose()` and availability probes.
 */
export const messageOf = (error: unknown): string => {
  try {
    if (error instanceof Error) return error.message;
    return String(error);
  } catch {
    return Object.prototype.toString.call(error);
  }
};
