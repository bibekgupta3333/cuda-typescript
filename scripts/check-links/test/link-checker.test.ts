import { describe, expect, it } from 'vitest';

import { LinkChecker } from '../src/link-checker.ts';
import type { DocumentSource } from '../src/types.ts';

/** An in-memory repository: path to contents. */
const repository = (files: Record<string, string>): DocumentSource & { reads: string[] } => {
  const reads: string[] = [];
  return {
    reads,
    listFiles: () => Object.keys(files),
    readFile: (path) => {
      reads.push(path);
      const text = files[path];
      if (text === undefined) throw new Error(`no such file: ${path}`);
      return text;
    },
  };
};

const check = (files: Record<string, string>): ReturnType<LinkChecker['check']> =>
  new LinkChecker(repository(files)).check();

describe('LinkChecker', () => {
  it('accepts links to existing files, directories, the root and headings', () => {
    expect(
      check({
        'README.md':
          '[docs](docs/README.md) [root](/) [pkg](packages/core/) [src](packages/core/src/index.ts)',
        'docs/README.md':
          '# Docs\n\n## Maintenance rules\n\n[up](..) [self](#maintenance-rules) [plan](plan/wbs.md#risks) [img](img/a.png)',
        'docs/plan/wbs.md': '# WBS\n\n## Risks\n',
        'docs/img/a.png': '',
        'packages/core/src/index.ts': '',
      }),
    ).toEqual([]);
  });

  it('reports a missing file with file, line and href', () => {
    expect(check({ 'docs/a.md': '# A\n\nSee [gone](gone.md).\n' })).toEqual([
      { file: 'docs/a.md', line: 3, href: 'gone.md', reason: 'docs/gone.md does not exist' },
    ]);
  });

  it('reports a missing image', () => {
    expect(check({ 'a.md': '![x](img/x.png)' })).toEqual([
      { file: 'a.md', line: 1, href: 'img/x.png', reason: 'img/x.png does not exist' },
    ]);
  });

  it('reports a missing anchor in another file and in the same file', () => {
    expect(
      check({
        'a.md': '# A\n[x](b.md#nope)\n[y](#also-nope)\n[z](#a)',
        'b.md': '# B',
      }),
    ).toEqual([
      { file: 'a.md', line: 2, href: 'b.md#nope', reason: 'no heading #nope in b.md' },
      { file: 'a.md', line: 3, href: '#also-nope', reason: 'no heading #also-nope in a.md' },
    ]);
  });

  it('matches anchors case-sensitively, as slugs are lowercase', () => {
    expect(check({ 'a.md': '## Risks\n[x](#Risks)' })).toHaveLength(1);
  });

  it('accepts anchors from HTML ids and numbered duplicate headings', () => {
    expect(
      check({ 'a.md': '<a id="here"></a>\n## Usage\n## Usage\n[x](#here) [y](#usage-1)' }),
    ).toEqual([]);
  });

  it('does not check anchors into non-Markdown files or directories', () => {
    expect(check({ 'a.md': '[x](src/x.ts#L10) [y](src#readme)', 'src/x.ts': '' })).toEqual([]);
  });

  it('reports links that leave the repository', () => {
    expect(check({ 'docs/a.md': '[x](../../elsewhere/README.md) [y](../..)' })).toEqual([
      {
        file: 'docs/a.md',
        line: 1,
        href: '../../elsewhere/README.md',
        reason: 'points outside the repository',
      },
      { file: 'docs/a.md', line: 1, href: '../..', reason: 'points outside the repository' },
    ]);
  });

  it('ignores external links and links in code', () => {
    expect(
      check({ 'a.md': '[x](https://example.com/gone.md) `[y](gone.md)`\n```\n[z](gone.md)\n```' }),
    ).toEqual([]);
  });

  it('reports in file order and checks only Markdown files', () => {
    const broken = check({
      'z.md': '[x](missing.md)',
      'a.md': '[x](missing.md)',
      'notes.txt': '[x](missing.md)',
      'B.MD': '[x](missing.md)',
    });
    expect(broken.map(({ file }) => file)).toEqual(['B.MD', 'a.md', 'z.md']);
  });

  it('reads each anchor target once', () => {
    const source = repository({ 'a.md': '[x](b.md#b) [y](b.md#b) [z](b.md#c)', 'b.md': '# B' });
    new LinkChecker(source).check();
    expect(source.reads.filter((path) => path === 'b.md')).toHaveLength(2);
  });

  it('propagates a read failure', () => {
    const source: DocumentSource = {
      listFiles: () => ['a.md'],
      readFile: () => {
        throw new Error('EACCES');
      },
    };
    expect(() => new LinkChecker(source).check()).toThrow('EACCES');
  });
});
