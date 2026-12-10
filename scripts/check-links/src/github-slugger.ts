/**
 * Characters GitHub drops from a heading slug: everything except letters,
 * combining marks, digits, connector punctuation (`_`), hyphens and spaces.
 * Same rule as the `github-slugger` package GitHub's renderer follows.
 */
const NON_SLUG_CHARACTERS = /[^\p{L}\p{M}\p{N}\p{Pc} -]/gu;

/**
 * Converts plain heading text to a GitHub anchor slug, ignoring duplicates:
 * lowercase, drop punctuation and symbols, then turn each space into `-`.
 * Pass text with Markdown syntax already removed (see `headingText`).
 */
export const slugify = (text: string): string =>
  text.toLowerCase().replace(NON_SLUG_CHARACTERS, '').replaceAll(' ', '-');

/**
 * Hands out GitHub heading slugs for one document. A repeated slug gets a
 * `-1`, `-2`, ... suffix, as on GitHub, so the slugger keeps state per document.
 */
export class GithubSlugger {
  readonly #occurrences = new Map<string, number>();

  /** Returns the anchor GitHub gives the next heading with this plain text. */
  public slug(text: string): string {
    const base = slugify(text);
    let result = base;
    while (this.#occurrences.has(result)) {
      const count = (this.#occurrences.get(base) ?? 0) + 1;
      this.#occurrences.set(base, count);
      result = `${base}-${String(count)}`;
    }
    this.#occurrences.set(result, 0);
    return result;
  }
}
