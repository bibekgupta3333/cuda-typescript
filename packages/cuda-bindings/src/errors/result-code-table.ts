/** One result code: the numeric value, the C enumerator name and a description. */
export interface ResultCodeEntry<Name extends string = string> {
  readonly code: number;
  readonly name: Name;
  /** NVIDIA's description; empty when the source has none. */
  readonly description: string;
}

/**
 * A frozen lookup over a generated result-code list (`CUresult`, `nvrtcResult`).
 * Construction fails if a code or a name appears twice, so a bad table can't load.
 */
export class ResultCodeTable<Name extends string> {
  /** The C type the codes belong to, for example `CUresult`. */
  public readonly type: string;
  /** Every entry, in source order. */
  public readonly entries: readonly ResultCodeEntry<Name>[];
  readonly #byCode: ReadonlyMap<number, ResultCodeEntry<Name>>;
  readonly #byName: ReadonlyMap<string, ResultCodeEntry<Name>>;

  constructor(type: string, entries: readonly ResultCodeEntry<Name>[]) {
    this.type = type;
    this.entries = Object.freeze(entries.map((entry) => Object.freeze({ ...entry })));
    this.#byCode = new Map(this.entries.map((entry) => [entry.code, entry]));
    this.#byName = new Map(this.entries.map((entry) => [entry.name, entry]));
    if (this.#byCode.size !== entries.length || this.#byName.size !== entries.length) {
      throw new Error(`${type} table has duplicate codes or names`);
    }
  }

  /** The entry for a numeric code, or `undefined` for a code this table doesn't know. */
  public byCode(code: number): ResultCodeEntry<Name> | undefined {
    return this.#byCode.get(code);
  }

  /**
   * The numeric code of an enumerator name.
   *
   * @throws {RangeError} if the name isn't in the table (only possible by bypassing the types).
   */
  public codeOf(name: Name): number {
    const entry = this.#byName.get(name);
    if (entry === undefined) throw new RangeError(`${name} is not a ${this.type} name`);
    return entry.code;
  }

  /**
   * The `GpuError` constructor arguments for a failed call, shared by every error class
   * built on a result table: the message, the numeric code unchanged, the API name and
   * the `cause` (only if given).
   */
  public errorArgs(
    result: number,
    api: string,
    options: { readonly cause?: unknown },
  ): [string, { code: number; api: string; cause?: unknown }] {
    return [
      `${api} failed with ${this.describe(result)}`,
      { code: result, api, ...('cause' in options ? { cause: options.cause } : {}) },
    ];
  }

  /**
   * Describes a code for an error message, keeping the numeric value:
   * `CUDA_ERROR_OUT_OF_MEMORY (2): <description>`, or `unrecognized CUresult (12345)`
   * for a code newer than the table.
   */
  public describe(code: number): string {
    const entry = this.#byCode.get(code);
    if (entry === undefined) return `unrecognized ${this.type} (${String(code)})`;
    const head = `${entry.name} (${String(code)})`;
    return entry.description === '' ? head : `${head}: ${entry.description}`;
  }
}
