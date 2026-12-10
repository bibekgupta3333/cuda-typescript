/** Runs `action` and returns what it threw, or `undefined` if it returned normally. */
export const catchError = (action: () => unknown): unknown => {
  try {
    action();
  } catch (error) {
    return error;
  }
  return undefined;
};

/**
 * Awaits `promise` and returns its rejection reason.
 *
 * @throws {Error} if the promise resolves
 */
export const rejectionOf = async (promise: Promise<unknown>): Promise<unknown> => {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('expected a rejection');
};
