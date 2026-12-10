import { describe, expect, it } from 'vitest';

import { resolveLink } from '../src/resolve.ts';

describe('resolveLink', () => {
  it.each([
    'https://example.com/a.md',
    'http://example.com',
    'mailto:someone@example.com',
    'vscode://file/x',
    '//cdn.example.com/x.png',
    '',
  ])('ignores %j', (href) => {
    expect(resolveLink('docs/a.md', href)).toBeUndefined();
  });

  it.each([
    ['docs/guides/testing.md', '../plan/wbs.md', 'docs/plan/wbs.md'],
    ['docs/README.md', 'adr/README.md', 'docs/adr/README.md'],
    ['docs/README.md', './adr/', 'docs/adr'],
    ['docs/README.md', '../AGENTS.md', 'AGENTS.md'],
    ['docs/README.md', '..', '.'],
    ['README.md', '/docs/plan/wbs.md', 'docs/plan/wbs.md'],
    ['README.md', '/', '.'],
    ['docs/a.md', 'my%20file.md', 'docs/my file.md'],
    ['docs/a.md', 'b.md?plain=1', 'docs/b.md'],
    ['docs/a.md', 'bad%zzescape.md', 'docs/bad%zzescape.md'],
    ['docs/a.md', '../../outside.md', '../outside.md'],
  ])('resolves %j + %j to %j', (from, href, path) => {
    expect(resolveLink(from, href)).toEqual({ path, anchor: undefined });
  });

  it('splits off and decodes the anchor', () => {
    expect(resolveLink('docs/guides/testing.md', '../plan/wbs.md#coverage-targets')).toEqual({
      path: 'docs/plan/wbs.md',
      anchor: 'coverage-targets',
    });
    expect(resolveLink('docs/a.md', 'b.md#caf%C3%A9')).toEqual({
      path: 'docs/b.md',
      anchor: 'café',
    });
  });

  it('points a bare anchor at the linking file', () => {
    expect(resolveLink('docs/plan/wbs.md', '#risks')).toEqual({
      path: 'docs/plan/wbs.md',
      anchor: 'risks',
    });
  });

  it('treats an empty fragment as no anchor', () => {
    expect(resolveLink('docs/a.md', 'b.md#')).toEqual({ path: 'docs/b.md', anchor: undefined });
  });
});
