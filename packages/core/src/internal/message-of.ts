/** What {@link messageOf} returns when no description of the value can be produced. */
export const UNPRINTABLE = '<unprintable>';

/**
 * Describes any thrown value as a string, and never throws itself. Used where a
 * failure must be reported without failing again: `dispose()` and availability probes.
 *
 * Tries, in order, `error.message` for an `Error`, `String(error)`, then
 * `Object.prototype.toString`. Each can throw (a throwing `message` getter or
 * `toString`, a revoked `Proxy`, a throwing `Symbol.toStringTag` getter), so the
 * last resort is {@link UNPRINTABLE}.
 */
export const messageOf = (error: unknown): string => {
  try {
    if (error instanceof Error) return error.message;
    return String(error);
  } catch {
    try {
      return Object.prototype.toString.call(error);
    } catch {
      return UNPRINTABLE;
    }
  }
};
