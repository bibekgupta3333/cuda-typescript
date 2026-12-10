import { describe, expect, it } from 'vitest';

import {
  extractAnchors,
  extractLinks,
  headingText,
  maskFencedCode,
  maskInlineCode,
} from '../src/markdown.ts';

const lines = (...text: string[]): string => text.join('\n');

describe('extractLinks', () => {
  it('finds inline links and images with their line numbers', () => {
    const markdown = lines(
      '# Title',
      'See [the plan](plan/wbs.md) and ![diagram](img/arch.png "Architecture").',
      '',
      'Also [home](../README.md#top).',
    );
    expect(extractLinks(markdown)).toEqual([
      { href: 'plan/wbs.md', line: 2 },
      { href: 'img/arch.png', line: 2 },
      { href: '../README.md#top', line: 4 },
    ]);
  });

  it('keeps external links (resolveLink filters them)', () => {
    expect(extractLinks('[x](https://example.com) [m](mailto:a@b.c)')).toEqual([
      { href: 'https://example.com', line: 1 },
      { href: 'mailto:a@b.c', line: 1 },
    ]);
  });

  it('reads angle-bracket destinations, titles and balanced parentheses', () => {
    expect(
      extractLinks(
        lines(
          "[a](<my file.md> 'title')",
          '[b](wiki/Foo_(bar).md)',
          '[c]( spaced.md )',
          '[d](e.md (paren title))',
        ),
      ),
    ).toEqual([
      { href: 'my file.md', line: 1 },
      { href: 'wiki/Foo_(bar).md', line: 2 },
      { href: 'spaced.md', line: 3 },
      { href: 'e.md', line: 4 },
    ]);
  });

  it('finds an image nested in a link (a badge)', () => {
    expect(extractLinks('[![build](badge.svg)](ci.md)')).toEqual([
      { href: 'ci.md', line: 1 },
      { href: 'badge.svg', line: 1 },
    ]);
  });

  it('finds links whose text holds inline code', () => {
    expect(extractLinks('[`AGENTS.md`](../AGENTS.md)')).toEqual([
      { href: '../AGENTS.md', line: 1 },
    ]);
  });

  it('finds reference definitions', () => {
    expect(extractLinks(lines('Text [ref][r].', '', '[r]: docs/x.md', '[s]: <y z.md>'))).toEqual([
      { href: 'docs/x.md', line: 3 },
      { href: 'y z.md', line: 4 },
    ]);
  });

  it('ignores links in fenced code, inline code and HTML comments', () => {
    const markdown = lines(
      '```md',
      '[fenced](missing-1.md)',
      '```',
      '~~~',
      '[tilde](missing-2.md)',
      '~~~',
      'Inline `[code](missing-3.md)` and ``[double](missing-4.md)``.',
      '<!-- [comment](missing-5.md) -->',
      '[live](found.md)',
    );
    expect(extractLinks(markdown)).toEqual([{ href: 'found.md', line: 9 }]);
  });

  it('ignores things that only look like links', () => {
    expect(extractLinks('[not a link] (x.md) and [label] alone and plain(x.md)')).toEqual([]);
  });

  it('counts lines in documents with CRLF line endings', () => {
    expect(extractLinks('a\r\n\r\n[x](y.md)\r\n')).toEqual([{ href: 'y.md', line: 3 }]);
  });
});

describe('maskFencedCode', () => {
  it('blanks fences and their content but keeps line count', () => {
    const masked = maskFencedCode(lines('before', '```ts', 'code', '```', 'after'));
    expect(masked.split('\n')).toEqual(['before', '     ', '    ', '   ', 'after']);
  });

  it('needs a closing fence of the same character and at least the same length', () => {
    const masked = maskFencedCode(lines('````', '```', '~~~~', 'still code', '`````', 'prose'));
    expect(masked.split('\n').at(-1)).toBe('prose');
    expect(masked).not.toContain('still code');
  });

  it('runs an unclosed fence to the end of the document', () => {
    expect(maskFencedCode(lines('```', '[x](y.md)')).trim()).toBe('');
  });

  it('does not treat a fence with closing text as a close', () => {
    expect(maskFencedCode(lines('```', '``` not a close', '[x](y.md)'))).not.toContain('y.md');
  });
});

describe('maskInlineCode', () => {
  it('blanks matched backtick runs of equal length', () => {
    expect(maskInlineCode('a `b` c ``d ` e`` f')).toBe(`a${' '.repeat(5)}c${' '.repeat(11)}f`);
  });

  it('keeps a backtick run that has no partner', () => {
    expect(maskInlineCode('a `` b ` c')).toBe('a `` b ` c');
  });

  it('does not pair backticks across a paragraph break', () => {
    expect(extractLinks('a stray ` here\n\n[x](y.md) and `code`')).toEqual([
      { href: 'y.md', line: 3 },
    ]);
  });

  it('blanks a code span that wraps onto the next line, keeping the newline', () => {
    expect(maskInlineCode('a `b\nc` d')).toBe('a   \n   d');
  });
});

describe('headingText', () => {
  it.each([
    ['Plain', 'Plain'],
    ['Uses `dispose()`', 'Uses dispose()'],
    ['Code ``a`b``', 'Code a`b'],
    ['See [the guide](x.md)', 'See the guide'],
    ['Logo ![alt](x.png)', 'Logo alt'],
    ['Ref [text][id]', 'Ref text'],
    ['**Bold** and *em* and ~~gone~~', 'Bold and em and gone'],
    ['_em_ and snake_case', 'em and snake_case'],
    ['`__init__` keeps underscores', '__init__ keeps underscores'],
    ['Tag <code>x</code>', 'Tag x'],
  ])('reduces %j to %j', (heading, text) => {
    expect(headingText(heading)).toBe(text);
  });
});

describe('extractAnchors', () => {
  it('slugs non-empty ATX headings, numbering duplicates', () => {
    const markdown = lines(
      '# Title',
      '## 1.0 Foundation (M0)',
      '### Usage',
      '### Usage ###',
      '#### `dispose()` rules',
      '#',
      '#hashtag is not a heading',
      '    # indented code, not a heading',
    );
    expect(extractAnchors(markdown)).toEqual(
      new Set(['title', '10-foundation-m0', 'usage', 'usage-1', 'dispose-rules']),
    );
  });

  it('ignores headings in fenced code', () => {
    expect(extractAnchors(lines('```sh', '# comment', '```', '## Real'))).toEqual(
      new Set(['real']),
    );
  });

  it('adds HTML id and name anchors outside code', () => {
    const markdown = lines(
      '<a id="custom"></a>',
      "<span name='other'>x</span>",
      '`<a id="in-code"></a>`',
    );
    expect(extractAnchors(markdown)).toEqual(new Set(['custom', 'other']));
  });
});
