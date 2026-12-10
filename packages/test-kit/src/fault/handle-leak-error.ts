import type { InvalidRelease, LiveHandle } from './handle-ledger.js';

const describeHandle = ({ kind, handle }: { kind: string; handle: bigint }): string =>
  `${kind} 0x${handle.toString(16)}`;

/**
 * A fault-injection test left native handles live, or released one that wasn't. The
 * message lists each, so the leak is diagnosable from CI logs.
 */
export class HandleLeakError extends Error {
  /** Handles still live. */
  public readonly live: readonly LiveHandle<string>[];
  /** Releases of handles that weren't live (double free or use-after-free). */
  public readonly invalidReleases: readonly InvalidRelease<string>[];

  constructor(
    live: readonly LiveHandle<string>[],
    invalidReleases: readonly InvalidRelease<string>[],
  ) {
    const parts = [
      ...(live.length > 0
        ? [
            `leaked: ${live
              .map((entry) => `${describeHandle(entry)} (${String(entry.references)} ref)`)
              .join(', ')}`,
          ]
        : []),
      ...(invalidReleases.length > 0
        ? [`released while not live: ${invalidReleases.map(describeHandle).join(', ')}`]
        : []),
    ];
    super(`Native handles not cleaned up; ${parts.join('; ')}`);
    this.name = 'HandleLeakError';
    this.live = live;
    this.invalidReleases = invalidReleases;
  }
}
