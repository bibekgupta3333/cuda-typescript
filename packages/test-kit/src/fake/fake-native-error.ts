/**
 * The error the fake backend's simulated native layer throws, shaped like the errors
 * real native layers throw (a plain `Error` with the native `code` and the `api` that
 * failed). The fake keeps it unchanged as the `cause` of what it reports, as real
 * backends must.
 */
export class FakeNativeError extends Error {
  /** The simulated native status code, for example `FAKE_RELEASE_FAILED`. */
  public readonly code: string;
  /** The simulated native call that failed. */
  public readonly api: string;

  constructor(message: string, code: string, api: string) {
    super(message);
    this.name = 'FakeNativeError';
    this.code = code;
    this.api = api;
  }
}
