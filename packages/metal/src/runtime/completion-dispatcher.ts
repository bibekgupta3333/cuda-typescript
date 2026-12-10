import { toMetalError } from '../errors/native-errors.js';
import type { CompletionRecord, MetalNative } from '../native/metal-native-api.js';

/** Schedules the drain; `setImmediate` in production (the check phase, after I/O). */
export type DrainScheduler = (drain: () => void) => void;

const scheduleImmediate: DrainScheduler = (drain) => {
  setImmediate(drain);
};

/**
 * Routes completion records from the addon to the code waiting for them (ADR 0009,
 * Metal mechanism; spike S2).
 *
 * - {@link CompletionDispatcher.receive} is the threadsafe-function callback. It only
 *   queues the record; handlers run in a `setImmediate` drain. Settling inside the
 *   callback let Node's dispatch loop chain completions and new submissions and
 *   stalled timers for about 11 ms; the drain kept them under 2 ms (S2 Q3).
 * - The completion channel is ref'd only while at least one wait is pending
 *   ({@link CompletionDispatcher.keepAliveWhile}), so in-flight work nobody waits on never
 *   keeps the process alive.
 * - A completion that never arrives leaves its handler registered and its wait pending:
 *   nothing times it out before `WaitOptions` are honored (WBS 2.9).
 */
export class CompletionDispatcher {
  readonly #native: Pick<MetalNative, 'setKeepAlive'>;
  readonly #schedule: DrainScheduler;
  readonly #handlers = new Map<number, (record: CompletionRecord) => void>();
  #ready: CompletionRecord[] = [];
  #drainScheduled = false;
  #nextId = 1;
  #waits = 0;

  constructor(
    native: Pick<MetalNative, 'setKeepAlive'>,
    schedule: DrainScheduler = scheduleImmediate,
  ) {
    this.#native = native;
    this.#schedule = schedule;
  }

  /** Number of submissions whose completion hasn't been handled yet. */
  public get pending(): number {
    return this.#handlers.size;
  }

  /**
   * The completion callback given to `MetalNative.init`. Never throws and settles
   * nothing: it queues the record and schedules a drain.
   */
  public readonly receive = (record: CompletionRecord): void => {
    this.#ready.push(record);
    if (this.#drainScheduled) return;
    this.#drainScheduled = true;
    this.#schedule(() => {
      this.#drain();
    });
  };

  /** Registers `handler` for the next submission and returns the submission id. */
  public expect(handler: (record: CompletionRecord) => void): number {
    const id = this.#nextId;
    this.#nextId += 1;
    this.#handlers.set(id, handler);
    return id;
  }

  /** Forgets a submission that was never committed (its dispatch failed). */
  public cancel(id: number): void {
    this.#handlers.delete(id);
  }

  /**
   * Resolves or rejects like `wait`, keeping the process alive meanwhile: the
   * completion channel is ref'd while at least one such wait is pending.
   *
   * @throws `MetalError` (as a rejection) if the channel can't be ref'd; nothing
   *   is waited for then. A failure to unref it afterwards doesn't change the result:
   *   the `MetalError` is emitted as a process warning instead.
   */
  public async keepAliveWhile<T>(wait: Promise<T>): Promise<T> {
    if (this.#waits === 0) this.#ref();
    this.#waits += 1;
    try {
      return await wait;
    } finally {
      this.#waits -= 1;
      if (this.#waits === 0) this.#unref();
    }
  }

  #ref(): void {
    try {
      this.#native.setKeepAlive(true);
    } catch (error) {
      throw toMetalError(error, 'setKeepAlive');
    }
  }

  #unref(): void {
    try {
      this.#native.setKeepAlive(false);
    } catch (error) {
      // The wait has settled and its result stands; the channel may still keep the
      // process alive, which the warning (the MetalError itself) explains.
      process.emitWarning(toMetalError(error, 'setKeepAlive'));
    }
  }

  /**
   * Runs the handler of every queued record. A handler that throws doesn't stop the
   * batch: the others still run, then the error (an `AggregateError` if several
   * handlers threw) is rethrown, so it surfaces as an uncaught exception, never lost.
   */
  #drain(): void {
    this.#drainScheduled = false;
    const records = this.#ready;
    this.#ready = [];
    const failures: unknown[] = [];
    for (const record of records) {
      const handler = this.#handlers.get(record.id);
      if (handler === undefined) {
        process.emitWarning(
          `Metal completion for unknown submission ${String(record.id)} was dropped`,
          { type: 'MetalWarning', code: 'METAL_UNKNOWN_COMPLETION' },
        );
        continue;
      }
      this.#handlers.delete(record.id);
      try {
        handler(record);
      } catch (error) {
        failures.push(error);
      }
    }
    if (failures.length === 1) throw failures[0];
    if (failures.length > 1) {
      throw new AggregateError(
        failures,
        `${String(failures.length)} Metal completion handlers threw`,
      );
    }
  }
}
