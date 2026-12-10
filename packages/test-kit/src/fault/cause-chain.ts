/**
 * `error` followed by its `cause`, the cause's `cause`, and so on. Pure; stops at a
 * value without a `cause` or at a cycle. A fault-injection test uses it to prove that
 * the injected native error was kept, not swallowed or replaced
 * (`causeChain(thrown).includes(injected)`).
 */
export const causeChain = (error: unknown): readonly unknown[] => {
  const chain: unknown[] = [];
  let current: unknown = error;
  while (!chain.includes(current)) {
    chain.push(current);
    if (typeof current !== 'object' || current === null || !('cause' in current)) break;
    current = current.cause;
  }
  return chain;
};
