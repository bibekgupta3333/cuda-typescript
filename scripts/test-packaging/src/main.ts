import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { CommandRunner } from './command-runner.ts';
import { NodeToolchain } from './node-toolchain.ts';
import { PackagingSuite } from './packaging-suite.ts';

// Entry point for `pnpm test:packaging` (which builds first). It runs
// unconditionally, with no `import.meta.main` guard: that property is missing
// before Node 24.2. Set CUDA_TS_KEEP_PACKAGING_DIR=1 to keep the scratch directory.
const toolsDir = resolve(import.meta.dirname, '..');
const workDir = mkdtempSync(join(tmpdir(), 'cuda-ts-packaging-'));
try {
  const toolchain = new NodeToolchain({
    repoRoot: resolve(toolsDir, '../..'),
    workDir,
    runner: new CommandRunner(),
    toolsDir,
  });
  const failures = await new PackagingSuite(toolchain, console).run();
  failures.forEach((failure) => {
    console.error(`FAIL ${failure}`);
  });
  console.log(failures.length === 0 ? 'Packaging tests passed.' : 'Packaging tests failed.');
  process.exitCode = failures.length === 0 ? 0 : 1;
} finally {
  if (process.env.CUDA_TS_KEEP_PACKAGING_DIR === undefined)
    rmSync(workDir, { recursive: true, force: true });
  else console.log(`Kept ${workDir}`);
}
