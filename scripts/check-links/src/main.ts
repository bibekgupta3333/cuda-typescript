import { runLinkCheck } from './run-link-check.ts';

// Entry point for `pnpm check:links`. It runs unconditionally, with no
// `import.meta.main` guard: that property is missing before Node 24.2, where
// a guard would turn the check into a silent pass. Import `runLinkCheck` instead.
process.exitCode = runLinkCheck(process.cwd(), console);
