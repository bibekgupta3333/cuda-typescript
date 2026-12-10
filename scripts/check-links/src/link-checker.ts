import { posix } from 'node:path';

import { extractAnchors, extractLinks } from './markdown.ts';
import { resolveLink } from './resolve.ts';
import type { BrokenLink, DocumentSource, LinkReference, ResolvedLink } from './types.ts';

const isMarkdown = (path: string): boolean => path.toLowerCase().endsWith('.md');

/** Every directory that holds a file, plus `.` for the repository root. */
const directoriesOf = (files: readonly string[]): Set<string> => {
  const directories = new Set<string>(['.']);
  for (const file of files) {
    for (let dir = posix.dirname(file); dir !== '.'; dir = posix.dirname(dir)) {
      directories.add(dir);
    }
  }
  return directories;
};

/**
 * Checks that every relative link and image in the repository's Markdown files
 * points at an existing file or directory, and that every anchor into a
 * Markdown file names a heading (GitHub slug) or HTML `id` there.
 */
export class LinkChecker {
  readonly #source: DocumentSource;
  readonly #anchors = new Map<string, Set<string>>();

  /** @param source Lists and reads the repository's files. */
  constructor(source: DocumentSource) {
    this.#source = source;
  }

  /** Checks every Markdown file the source lists. Returns the broken links in file and line order. */
  public check(): BrokenLink[] {
    const files = this.#source.listFiles();
    const known = new Set([...files, ...directoriesOf(files)]);
    return files
      .filter(isMarkdown)
      .toSorted()
      .flatMap((file) =>
        extractLinks(this.#source.readFile(file)).flatMap((link) => {
          const reason = this.#problem(file, link, known);
          return reason === undefined ? [] : [{ file, line: link.line, href: link.href, reason }];
        }),
      );
  }

  /** Why `link` in `file` is broken, or `undefined` if it is fine or external. */
  #problem(file: string, link: LinkReference, known: Set<string>): string | undefined {
    const target = resolveLink(file, link.href);
    if (target === undefined) return undefined;
    if (target.path === '..' || target.path.startsWith('../')) {
      return 'points outside the repository';
    }
    if (!known.has(target.path)) return `${target.path} does not exist`;
    return this.#anchorProblem(target);
  }

  #anchorProblem({ path, anchor }: ResolvedLink): string | undefined {
    if (anchor === undefined || !isMarkdown(path)) return undefined;
    return this.#anchorsOf(path).has(anchor) ? undefined : `no heading #${anchor} in ${path}`;
  }

  #anchorsOf(path: string): Set<string> {
    let anchors = this.#anchors.get(path);
    if (anchors === undefined) {
      anchors = extractAnchors(this.#source.readFile(path));
      this.#anchors.set(path, anchors);
    }
    return anchors;
  }
}
