import { GithubSlugger } from './github-slugger.ts';
import type { LinkReference } from './types.ts';

/** Opening line of a fenced code block: up to 3 spaces, then 3+ backticks or tildes. */
const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})/;

/** ATX heading: `# Title`, with an optional closing run of `#`. */
const ATX_HEADING = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;

/**
 * Inline link or image: `[text](dest "title")` / `![alt](dest)`. The text may
 * hold one level of nested brackets (badges); the destination is either
 * `<...>` or a run without spaces that may hold balanced parentheses.
 */
const INLINE_LINK =
  /!?\[(?:\\.|[^[\]\\]|\[(?:\\.|[^[\]\\])*\])*\]\(\s*(?:<([^<>\n]*)>|((?:\\.|[^\s()\\]|\((?:\\.|[^\s()\\])*\))*))(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*\)/g;

/** Reference definition: `[label]: dest`. */
const REFERENCE_DEFINITION = /^ {0,3}\[(?:\\.|[^\]\\])+\]:[ \t]*(?:<([^<>\n]*)>|(\S+))/gm;

/** An HTML element with an `id` or `name` attribute, which also defines an anchor. */
const HTML_ANCHOR = /<[a-z][^>]*?\s(?:id|name)\s*=\s*["']([^"']+)["']/gi;

const HTML_COMMENT = /<!--[\s\S]*?-->/g;

/**
 * Code span: a backtick run, content, and a closing run of the same length.
 * The content may wrap lines but not cross a blank line (a paragraph break).
 */
const CODE_SPAN = /(?<!`)(`+)(?!`)((?:(?!\n[ \t]*\n)[\s\S])*?[^`])\1(?!`)/g;

/** Replaces every character except newlines with a space, so offsets and line numbers survive. */
const blank = (text: string): string => text.replace(/[^\n]/g, ' ');

/** Normalizes line endings so the rest of the parser only sees `\n`. */
const normalizeNewlines = (markdown: string): string => markdown.replace(/\r\n?/g, '\n');

/**
 * Blanks fenced code blocks (including their fence lines). An unclosed fence
 * runs to the end of the document, as in CommonMark.
 */
export const maskFencedCode = (markdown: string): string => {
  let fence: string | undefined;
  return normalizeNewlines(markdown)
    .split('\n')
    .map((line) => {
      if (fence === undefined) {
        const marker = FENCE_OPEN.exec(line)?.[1];
        if (marker === undefined) return line;
        fence = marker;
        return blank(line);
      }
      const closing = new RegExp(`^ {0,3}${fence[0] ?? ''}{${String(fence.length)},}[ \\t]*$`);
      if (closing.test(line)) fence = undefined;
      return blank(line);
    })
    .join('\n');
};

/**
 * Blanks inline code spans: a run of N backticks up to the next run of exactly
 * N backticks. A run without a partner is literal text and is kept.
 */
export const maskInlineCode = (markdown: string): string => markdown.replace(CODE_SPAN, blank);

/** Blanks everything that cannot hold a live link: code fences, inline code and HTML comments. */
const maskNonProse = (markdown: string): string =>
  maskInlineCode(maskFencedCode(markdown)).replace(HTML_COMMENT, blank);

const lineAt = (text: string, offset: number): number => text.slice(0, offset).split('\n').length;

/**
 * Finds every inline link, image and reference definition outside code and
 * comments, in document order. External links are included; filter them with
 * `resolveLink`.
 */
export const extractLinks = (markdown: string): LinkReference[] => {
  const text = maskNonProse(markdown);
  const found: { readonly offset: number; readonly href: string }[] = [];
  // Resume each search just inside the previous link's text, not after it, so
  // a link nested in another link's text (a badge) is found too.
  const inline = new RegExp(INLINE_LINK);
  for (let match = inline.exec(text); match !== null; match = inline.exec(text)) {
    found.push({ offset: match.index, href: match[1] ?? match[2] ?? '' });
    inline.lastIndex = match.index + (match[0].startsWith('!') ? 2 : 1);
  }
  for (const match of text.matchAll(REFERENCE_DEFINITION)) {
    found.push({ offset: match.index, href: match[1] ?? match[2] ?? '' });
  }
  return found
    .toSorted((a, b) => a.offset - b.offset)
    .map(({ offset, href }) => ({ href, line: lineAt(text, offset) }));
};

/** Link and image syntax becomes its text; HTML tags and emphasis markers go. */
const stripInlineMarkup = (text: string): string =>
  text
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/!?\[([^\]]*)\]\[[^\]]*\]/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/[*~]/g, '')
    .replace(/(^|[^\p{L}\p{N}])_+|_+(?=[^\p{L}\p{N}]|$)/gu, '$1');

/**
 * Reduces heading Markdown to the text GitHub renders and slugs: link and image
 * syntax becomes its text, HTML tags and emphasis markers go, code spans keep
 * their content verbatim.
 */
export const headingText = (heading: string): string => {
  let text = '';
  let last = 0;
  for (const span of heading.matchAll(CODE_SPAN)) {
    text += stripInlineMarkup(heading.slice(last, span.index)) + (span[2] ?? '');
    last = span.index + span[0].length;
  }
  return (text + stripInlineMarkup(heading.slice(last))).trim();
};

/**
 * Every anchor a document defines: the GitHub slug of each ATX heading
 * (duplicates numbered) and every HTML `id` or `name` attribute.
 */
export const extractAnchors = (markdown: string): Set<string> => {
  const slugger = new GithubSlugger();
  const prose = maskFencedCode(markdown);
  const anchors = new Set<string>();
  for (const line of prose.split('\n')) {
    const heading = ATX_HEADING.exec(line);
    const text = headingText(heading?.[2] ?? '');
    if (heading !== null && text !== '') anchors.add(slugger.slug(text));
  }
  for (const match of maskNonProse(markdown).matchAll(HTML_ANCHOR)) {
    if (match[1] !== undefined) anchors.add(match[1]);
  }
  return anchors;
};
