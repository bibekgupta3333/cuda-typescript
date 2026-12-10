/**
 * Generates the CUresult and nvrtcResult tables in packages/cuda-bindings/src/errors/
 * from NVIDIA cuda-python's generated bindings (WBS 3.4). This stands in for header
 * parsing until WBS 8.1/8.2 generate every table from `cuda.h` and `nvrtc.h`.
 *
 * Usage: node scripts/generate-cuda-result-tables.ts <path to a cuda-python clone>
 *        then `pnpm format`.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { extractEntries, LIBRARIES, render } from './cuda-result-tables.ts';

const root = process.argv[2];
if (root === undefined)
  throw new Error('usage: generate-cuda-result-tables.ts <cuda-python clone>');
const commit = execFileSync('git', ['-C', root, 'rev-parse', '--short', 'HEAD'], {
  encoding: 'utf8',
}).trim();
for (const library of LIBRARIES) {
  const read = (file: string): string => readFileSync(join(root, file), 'utf8');
  const entries = extractEntries(library, read(library.source), read(library.publicSource));
  writeFileSync(library.output, render(library, entries, commit));
  console.log(`${library.output}: ${String(entries.length)} entries`);
}
