import { NativeResource } from '@cuda-typescript/core';

/** Counts native releases outside the resource, so it outlives a collected probe. */
export interface ReleaseLedger {
  releases: number;
}

/** Test double of a native resource: counts releases and can make the release fail. */
export class Probe extends NativeResource {
  readonly #ledger: ReleaseLedger;
  readonly #failure: unknown;

  constructor(kind = 'Probe', options: { ledger?: ReleaseLedger; failure?: unknown } = {}) {
    super(kind);
    this.#ledger = options.ledger ?? { releases: 0 };
    this.#failure = options.failure;
  }

  public get releases(): number {
    return this.#ledger.releases;
  }

  public use(): string {
    this.assertNotDisposed();
    return 'used';
  }

  protected releaseNative(): void {
    this.#ledger.releases += 1;
    // Native layers can fail with values that aren't Error objects.
    // eslint-disable-next-line @typescript-eslint/only-throw-error
    if (this.#failure !== undefined) throw this.#failure;
  }
}
