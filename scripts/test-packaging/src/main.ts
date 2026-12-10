import { runPackagingTests } from './run-packaging-tests.ts';

// Entry point for `pnpm test:packaging` (which builds first). It runs
// unconditionally, with no `import.meta.main` guard: that property is missing
// before Node 24.2, where a guard would turn the run into a silent pass.
// Import `runPackagingTests` instead.
process.exitCode = await runPackagingTests(console, process.env);
