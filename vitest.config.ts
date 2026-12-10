import { readdirSync, readFileSync } from 'node:fs';

import { defineConfig } from 'vitest/config';

/** One Vitest project per package, named after its npm name, inheriting this root config. */
const packageProjects = readdirSync('packages', { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => {
    const root = `packages/${entry.name}`;
    const { name } = JSON.parse(readFileSync(`${root}/package.json`, 'utf8')) as { name: string };
    return { extends: true, test: { name, root } };
  });

/**
 * Coverage thresholds implement docs/plan/wbs.md "Coverage targets" (WBS 10.1).
 * Change the targets there first, then here.
 */
export default defineConfig({
  // Tests run in Vite's SSR (Node) environment. Resolve workspace packages from src/
  // (no build needed); the remaining entries are Vite's default server conditions.
  ssr: {
    resolve: {
      conditions: ['@cuda-typescript/source', 'module', 'node', 'development|production'],
    },
  },
  test: {
    projects: packageProjects,
    passWithNoTests: true,
    coverage: {
      provider: 'v8',
      include: ['packages/*/src/**/*.ts'],
      // *.native.ts files are thin adapters over real native libraries (WBS 10.15).
      // They need a GPU, so only hardware runs cover them.
      exclude: [
        '**/*.test.ts',
        '**/*.test-d.ts',
        '**/*.d.ts',
        ...(process.env.CUDA_TS_HARDWARE_COVERAGE === '1' ? [] : ['**/*.native.ts']),
      ],
      reporter: ['text-summary', 'html', 'lcov'],
      thresholds: {
        lines: 90,
        branches: 85,
        functions: 90,
        statements: 90,
        'packages/core/src/**': { lines: 95, branches: 90, functions: 95, statements: 95 },
      },
    },
  },
});
