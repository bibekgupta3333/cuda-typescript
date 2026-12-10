// Builds the Metal addon (native/binding.gyp) with node-gyp. macOS only: on any other
// platform it prints why and exits 0, so `pnpm build:native` is safe to run everywhere.
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

if (process.platform !== 'darwin') {
  process.stdout.write(
    `build:native: skipped, the Metal addon needs macOS (this host is ${process.platform}).\n`,
  );
  process.exit(0);
}

const packageRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const nodeGyp = createRequire(import.meta.url).resolve('node-gyp/bin/node-gyp.js');
const result = spawnSync(
  process.execPath,
  [nodeGyp, 'rebuild', '--directory', join(packageRoot, 'native')],
  { stdio: 'inherit' },
);
process.exit(result.status ?? 1);
