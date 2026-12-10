import { existsSync, readdirSync, readFileSync } from 'node:fs';

import { defineConfig } from 'vitest/config';

/** Workspace folders whose sub-directories with a package.json become Vitest projects. */
const PROJECT_ROOTS = ['packages', 'examples'] as const;

/**
 * Backend packages that own `*.native.ts` hardware adapters (WBS 10.15).
 * `vitest --mode hw-<backend>` covers only that backend's adapters.
 */
const HARDWARE_PACKAGES = {
  metal: ['metal'],
  cuda: ['cuda', 'cuda-bindings'],
} as const satisfies Record<string, readonly string[]>;

type HardwareBackend = keyof typeof HARDWARE_PACKAGES;

const HARDWARE_THRESHOLDS = { lines: 90, branches: 85, functions: 90, statements: 90 };

/** One Vitest project per workspace package, named after its npm name, inheriting this root config. */
const workspaceProjects = PROJECT_ROOTS.filter((dir) => existsSync(dir)).flatMap((dir) =>
  readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(`${dir}/${entry.name}/package.json`))
    .map((entry) => {
      const root = `${dir}/${entry.name}`;
      const { name } = JSON.parse(readFileSync(`${root}/package.json`, 'utf8')) as { name: string };
      // Type-level tests (`*.test-d.ts`, WBS 10.2) run where the package's test folder has a
      // tsconfig, so `tsc` sees the same compiler options as typed linting.
      const typecheck = existsSync(`${root}/test/tsconfig.json`)
        ? { enabled: true, include: ['test/**/*.test-d.ts'], tsconfig: 'test/tsconfig.json' }
        : undefined;
      return {
        extends: true as const,
        test: { name, root, ...(typecheck === undefined ? {} : { typecheck }) },
      };
    }),
);

const isHardwareBackend = (name: string): name is HardwareBackend => name in HARDWARE_PACKAGES;

/** Maps `--mode hw-<backend>` to a backend; any other mode is the PR gate. Unknown backends fail loudly. */
const hardwareBackendFor = (mode: string): HardwareBackend | undefined => {
  if (!mode.startsWith('hw-')) return undefined;
  const backend = mode.slice('hw-'.length);
  if (!isHardwareBackend(backend)) {
    throw new Error(
      `Unknown hardware coverage mode "${mode}". Use one of: ${Object.keys(HARDWARE_PACKAGES)
        .map((name) => `hw-${name}`)
        .join(', ')}.`,
    );
  }
  return backend;
};

/** PR gate: no adapters. Hardware run: only the active backend's adapters. */
const nativeExcludes = (backend: HardwareBackend | undefined): string[] => {
  if (backend === undefined) return ['**/*.native.ts'];
  const active = new Set<string>(HARDWARE_PACKAGES[backend]);
  return readdirSync('packages')
    .filter((name) => !active.has(name))
    .map((name) => `packages/${name}/**/*.native.ts`);
};

const hardwareThresholds = (backend: HardwareBackend | undefined): Record<string, object> =>
  backend === undefined
    ? {}
    : Object.fromEntries(
        HARDWARE_PACKAGES[backend].map((name) => [`packages/${name}/src/**`, HARDWARE_THRESHOLDS]),
      );

/**
 * Coverage thresholds implement docs/plan/wbs.md "Coverage targets" (WBS 10.1, 10.15).
 * Change the targets there first, then here.
 */
export default defineConfig(({ mode }) => {
  const backend = hardwareBackendFor(mode);
  return {
    // Tests run in Vite's SSR (Node) environment. Resolve workspace packages from src/
    // (no build needed); the remaining entries are Vite's default server conditions.
    ssr: {
      resolve: {
        conditions: ['@cuda-typescript/source', 'module', 'node', 'development|production'],
      },
    },
    test: {
      projects: workspaceProjects,
      passWithNoTests: true,
      coverage: {
        provider: 'v8',
        include: ['packages/*/src/**/*.ts'],
        exclude: ['**/*.test.ts', '**/*.test-d.ts', '**/*.d.ts', ...nativeExcludes(backend)],
        reporter: ['text-summary', 'html', 'lcov'],
        thresholds: {
          lines: 90,
          branches: 85,
          functions: 90,
          statements: 90,
          'packages/core/src/**': { lines: 95, branches: 90, functions: 95, statements: 95 },
          ...hardwareThresholds(backend),
        },
      },
    },
  };
});
