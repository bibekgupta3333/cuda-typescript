import { GitDocumentSource } from './git-document-source.ts';
import { LinkChecker } from './link-checker.ts';

/** Where the command writes: `console` in production, a fake in tests. */
export interface Output {
  log(message: string): void;
  error(message: string): void;
}

/** Exit codes of `pnpm check:links`. */
export const EXIT = { ok: 0, broken: 1, failed: 2 } as const;

/**
 * Checks the Markdown links of the git working tree at `root` and prints one
 * `file:line: href: reason` line per broken link. Returns the process exit code.
 */
export const runLinkCheck = (root: string, output: Output): number => {
  try {
    const broken = new LinkChecker(new GitDocumentSource(root)).check();
    for (const { file, line, href, reason } of broken) {
      output.error(`${file}:${String(line)}: ${href}: ${reason}`);
    }
    if (broken.length > 0) {
      output.error(`check-links: ${String(broken.length)} broken link(s)`);
      return EXIT.broken;
    }
    output.log('check-links: all relative links and anchors resolve');
    return EXIT.ok;
  } catch (error) {
    output.error(`check-links: could not read the repository: ${String(error)}`);
    return EXIT.failed;
  }
};

if (import.meta.main) {
  process.exitCode = runLinkCheck(process.cwd(), console);
}
