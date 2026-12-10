# check-links

Private repository script (WBS 1.11). Fails when a relative link or image in a
Markdown file does not resolve, so a broken doc link fails `pnpm check` and CI.

```sh
pnpm check:links    # from the repository root
```

Output is one `file:line: href: reason` line per broken link. Exit codes: `0`
all links resolve, `1` broken links, `2` the repository could not be read
(for example, not a git checkout).

## What it checks

- Every Markdown file git knows about: tracked files plus untracked files that
  are not ignored, so a new doc is checked before its first commit.
- Inline links and images (`[text](path)`, `![alt](path)`) and reference
  definitions (`[label]: path`) must point at an existing file or directory.
  A path starting with `/` is relative to the repository root, as on GitHub.
  Links that leave the repository fail.
- A `#anchor` into a Markdown file (or `#anchor` alone, for the same file) must
  match a heading's GitHub slug (lowercase, punctuation dropped, spaces to `-`,
  repeats numbered `-1`, `-2`) or an HTML `id`/`name` attribute. Anchors
  are case-sensitive. Anchors into other file types (`x.ts#L10`) are not checked.

Ignored: links with a URL scheme (`https:`, `mailto:`, ...), anything in fenced
code, inline code or HTML comments. Not supported: setext headings
(`Title` underlined with `===`) and links written as raw HTML (`<a href>`).

## Layout

| File                         | Role                                                                                                     |
| ---------------------------- | -------------------------------------------------------------------------------------------------------- |
| `src/markdown.ts`            | Pure: mask code, extract links, extract heading anchors                                                  |
| `src/github-slugger.ts`      | Pure: GitHub heading slugs, with per-document duplicate numbering                                        |
| `src/resolve.ts`             | Pure: turn a link into a repository path and anchor                                                      |
| `src/link-checker.ts`        | `LinkChecker`: checks every document of an injected `DocumentSource`                                     |
| `src/git-document-source.ts` | I/O: lists files with `git ls-files`, reads them from disk                                               |
| `src/run-link-check.ts`      | `runLinkCheck`: wires the git source, prints results, returns the exit code                              |
| `src/main.ts`                | Entry point: always runs `runLinkCheck` (no `import.meta.main` guard, which is missing before Node 24.2) |

Node runs `src/main.ts` directly by type stripping (no build), so relative
imports use `.ts` extensions; see the
[coding standards](../../docs/standards/coding-standards.md#modules-and-naming).
Tests are in `test/` and run as the `@cuda-typescript/check-links` Vitest
project under the normal coverage gate.
