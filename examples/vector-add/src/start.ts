import { main } from './main.ts';

// Entry point for `pnpm start`. It runs unconditionally, with no `import.meta.main`
// guard (missing before Node 24.2); import `main` from `./main.ts` instead.
try {
  const { backend, elements } = await main();
  console.log(`vectorAdd: ${String(elements)} elements on ${backend} match the CPU`);
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
