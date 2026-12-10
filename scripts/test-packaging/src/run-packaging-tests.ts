import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { CommandRunner } from './command-runner.ts';
import { NodeToolchain } from './node-toolchain.ts';
import { PackagingSuite } from './packaging-suite.ts';
import type { Output, PackagingToolchain } from './packaging-suite.ts';

/** Where the command writes: `console` in production, a fake in tests. */
export interface ConsoleOutput extends Output {
  error(message: string): void;
}

/** Exit codes of `pnpm test:packaging`. */
export const EXIT = { ok: 0, failed: 1, crashed: 2 } as const;

/** Set to keep the scratch directory (tarballs and consumer projects) for debugging. */
export const KEEP_DIR_VARIABLE = 'CUDA_TS_KEEP_PACKAGING_DIR';

const TOOLS_DIR = resolve(import.meta.dirname, '..');

/** The real toolchain for this repository, writing into `workDir`. */
export const nodeToolchain = (workDir: string): PackagingToolchain =>
  new NodeToolchain({
    repoRoot: resolve(TOOLS_DIR, '../..'),
    workDir,
    runner: new CommandRunner(),
    toolsDir: TOOLS_DIR,
  });

/**
 * Runs the packaging tests in a fresh scratch directory, prints one
 * `FAIL <package>: <reason>` line per problem and returns the exit code:
 * `ok` when everything passed, `failed` when a check failed, `crashed` when
 * a step could not run at all (for example, `pnpm pack` failed). The scratch
 * directory is deleted afterwards unless `env` sets `CUDA_TS_KEEP_PACKAGING_DIR`.
 */
export const runPackagingTests = async (
  output: ConsoleOutput,
  env: NodeJS.ProcessEnv,
  createToolchain: (workDir: string) => PackagingToolchain = nodeToolchain,
): Promise<number> => {
  const workDir = mkdtempSync(join(tmpdir(), 'cuda-ts-packaging-'));
  try {
    const failures = await new PackagingSuite(createToolchain(workDir), output).run();
    failures.forEach((failure) => {
      output.error(`FAIL ${failure}`);
    });
    if (failures.length > 0) {
      output.error(`Packaging tests failed: ${String(failures.length)} problem(s).`);
      return EXIT.failed;
    }
    output.log('Packaging tests passed.');
    return EXIT.ok;
  } catch (error) {
    output.error(`Packaging tests could not run: ${String(error)}`);
    return EXIT.crashed;
  } finally {
    if (env[KEEP_DIR_VARIABLE] === undefined) rmSync(workDir, { recursive: true, force: true });
    else output.log(`Kept ${workDir}`);
  }
};
