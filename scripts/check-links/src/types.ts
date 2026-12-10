/** A link or image found in a Markdown document. */
export interface LinkReference {
  /** The destination as written, with angle brackets removed. */
  readonly href: string;
  /** 1-based line of the link in its document. */
  readonly line: number;
}

/** A relative link split into a repository path and an optional anchor. */
export interface ResolvedLink {
  /** Repository-relative POSIX path, normalized. Starts with `..` if it leaves the repository. */
  readonly path: string;
  /** Decoded fragment without `#`, or `undefined` when the link has none. */
  readonly anchor: string | undefined;
}

/** A link that does not resolve, with the reason. */
export interface BrokenLink {
  /** Repository-relative path of the document that holds the link. */
  readonly file: string;
  readonly line: number;
  readonly href: string;
  readonly reason: string;
}

/**
 * Where the checker reads the repository from. Injected so the checker is
 * testable without a git checkout.
 */
export interface DocumentSource {
  /** Every file in the repository, as repository-relative POSIX paths. */
  listFiles(): readonly string[];
  /** The UTF-8 text of a file returned by `listFiles`. */
  readFile(path: string): string;
}
