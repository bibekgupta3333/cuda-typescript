/** The environment variable that forces a backend by name, for example `CUDA_TS_BACKEND=metal`. */
export const BACKEND_ENV_VAR = 'CUDA_TS_BACKEND';

/**
 * A read-only view of environment variables. `process.env` satisfies it; tests pass
 * a plain object, so selection logic never reads `process.env` directly.
 */
export type EnvironmentSource = Readonly<Record<string, string | undefined>>;

/**
 * The backend name forced by {@link BACKEND_ENV_VAR}, or `undefined` when it is
 * unset or blank. Surrounding whitespace is ignored. Pure.
 */
export const backendOverride = (env: EnvironmentSource): string | undefined => {
  const value = env[BACKEND_ENV_VAR]?.trim();
  return value === undefined || value === '' ? undefined : value;
};
