import fc from 'fast-check';

/**
 * The run parameters a failing property is replayed with. fast-check prints them
 * in its failure message, for example `{ seed: -538203562, path: "1:1:0", endOnFailure: true }`.
 */
export interface PropertyParameters {
  /** Seed of the random generator. */
  readonly seed?: number;
  /** Replay path to the failing (shrunk) case; needs `seed`. */
  readonly path?: string;
  /** Number of generated cases. */
  readonly numRuns?: number;
}

/** Environment variables read by {@link propertyParameters}. */
export const PROPERTY_ENV = Object.freeze({
  seed: 'FC_SEED',
  path: 'FC_PATH',
  numRuns: 'FC_NUM_RUNS',
} as const);

/**
 * Reads replay parameters from the environment: `FC_SEED`, `FC_PATH` and
 * `FC_NUM_RUNS`. Pure: it reads only `env`. Unset or empty variables are left out.
 *
 * @throws Error if a variable is malformed, or `FC_PATH` is set without `FC_SEED`.
 */
export const propertyParameters = (
  env: Readonly<Record<string, string | undefined>>,
): PropertyParameters => {
  const seed = readInteger(env, PROPERTY_ENV.seed, -(2 ** 31), 2 ** 31 - 1);
  const numRuns = readInteger(env, PROPERTY_ENV.numRuns, 1, Number.MAX_SAFE_INTEGER);
  const path = read(env, PROPERTY_ENV.path);
  if (path !== undefined && !/^\d+(?::\d+)*$/.test(path)) {
    throw new Error(`${PROPERTY_ENV.path} must look like "3:0:1", got "${path}"`);
  }
  if (path !== undefined && seed === undefined) {
    throw new Error(
      `${PROPERTY_ENV.path} replays a case of one seed; set ${PROPERTY_ENV.seed} too`,
    );
  }
  return Object.freeze({
    ...(seed === undefined ? {} : { seed }),
    ...(path === undefined ? {} : { path }),
    ...(numRuns === undefined ? {} : { numRuns }),
  });
};

/**
 * Runs `property` with `fc.assert`, after applying the replay parameters from the
 * environment ({@link propertyParameters}), which win over `params`. Use it instead
 * of `fc.assert` so every property can be replayed from the seed in its failure message:
 *
 * ```sh
 * FC_SEED=-538203562 FC_PATH="1:1:0" pnpm vitest run path/to/file.test.ts -t "name"
 * ```
 *
 * @throws Error from fast-check with the seed, the path and the counterexample if the property fails.
 */
export const assertProperty = <Ts>(
  property: fc.IProperty<Ts>,
  params: fc.Parameters<Ts> = {},
): void => {
  fc.assert(property, { ...params, ...propertyParameters(process.env) });
};

const read = (
  env: Readonly<Record<string, string | undefined>>,
  name: string,
): string | undefined => {
  const value = env[name]?.trim();
  return value === undefined || value === '' ? undefined : value;
};

const readInteger = (
  env: Readonly<Record<string, string | undefined>>,
  name: string,
  min: number,
  max: number,
): number | undefined => {
  const text = read(env, name);
  if (text === undefined) return undefined;
  const value = /^-?\d+$/.test(text) ? Number(text) : Number.NaN;
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(
      `${name} must be an integer from ${String(min)} to ${String(max)}, got "${text}"`,
    );
  }
  return value;
};
