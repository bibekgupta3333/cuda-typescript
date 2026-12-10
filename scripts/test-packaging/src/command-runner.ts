import { spawnSync } from 'node:child_process';

/** Child processes `NodeToolchain` starts; tests pass a recording fake. */
export interface Runner {
  packageManager(command: 'pnpm' | 'npm', args: readonly string[], cwd: string): string;
  node(args: readonly string[], cwd: string, env: NodeJS.ProcessEnv): string;
}

/** Runs child processes synchronously; throws with their output when one fails. */
export class CommandRunner implements Runner {
  readonly #isWindows: boolean;

  /** `isWindows` decides whether package managers start through a shell. */
  constructor(isWindows = process.platform === 'win32') {
    this.#isWindows = isWindows;
  }

  /**
   * Runs pnpm or npm and returns stdout. On Windows they are `.cmd` shims, which
   * only start through a shell, so arguments containing spaces are quoted.
   */
  public packageManager(command: 'pnpm' | 'npm', args: readonly string[], cwd: string): string {
    return this.#spawn(command, this.shellArgs(args), {
      cwd,
      env: process.env,
      shell: this.#isWindows,
    });
  }

  /** Runs the current Node binary directly (never through a shell) with `env`. */
  public node(args: readonly string[], cwd: string, env: NodeJS.ProcessEnv): string {
    return this.#spawn(process.execPath, args, { cwd, env, shell: false });
  }

  /** The arguments as passed to a package manager on this platform. */
  public shellArgs(args: readonly string[]): readonly string[] {
    return this.#isWindows ? args.map((arg) => (/\s/.test(arg) ? `"${arg}"` : arg)) : args;
  }

  #spawn(
    command: string,
    args: readonly string[],
    options: { readonly cwd: string; readonly env: NodeJS.ProcessEnv; readonly shell: boolean },
  ): string {
    const result = spawnSync(command, args, { ...options, encoding: 'utf8' });
    if (result.error !== undefined) throw result.error;
    if (result.status !== 0) {
      throw new Error(
        `${command} ${args.join(' ')} failed in ${options.cwd} (exit ${String(result.status)}):\n${result.stdout}${result.stderr}`,
      );
    }
    return result.stdout;
  }
}
