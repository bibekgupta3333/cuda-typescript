import { describe, expect, it } from 'vitest';

import { GithubSlugger, slugify } from '../src/github-slugger.ts';

describe('slugify', () => {
  it.each([
    ['Definition of Done', 'definition-of-done'],
    ['1.0 Foundation (M0)', '10-foundation-m0'],
    ['2.0 Core API: @cuda-typescript/core (M1b)', '20-core-api-cuda-typescriptcore-m1b'],
    ['Errors and lifecycle', 'errors-and-lifecycle'],
    ['snake_case stays', 'snake_case-stays'],
    ['Already-hyphenated -- twice', 'already-hyphenated----twice'],
    ['Ünïcödé Héading', 'ünïcödé-héading'],
    ['Emoji 🚀 rocket', 'emoji--rocket'],
    ['Q&A? Yes!', 'qa-yes'],
  ])('slugs %j as %j', (text, slug) => {
    expect(slugify(text)).toBe(slug);
  });
});

describe('GithubSlugger', () => {
  it('numbers repeated slugs the way GitHub does', () => {
    const slugger = new GithubSlugger();
    expect(['Usage', 'Usage', 'Usage'].map((text) => slugger.slug(text))).toEqual([
      'usage',
      'usage-1',
      'usage-2',
    ]);
  });

  it('skips a suffix that an earlier heading already took', () => {
    const slugger = new GithubSlugger();
    expect(['Usage 1', 'Usage', 'Usage'].map((text) => slugger.slug(text))).toEqual([
      'usage-1',
      'usage',
      'usage-2',
    ]);
  });

  it('keeps separate counts per instance', () => {
    expect(new GithubSlugger().slug('Usage')).toBe('usage');
    expect(new GithubSlugger().slug('Usage')).toBe('usage');
  });
});
