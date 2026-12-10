import { posix } from 'node:path';

import type { ResolvedLink } from './types.ts';

/** A URI scheme (`https:`, `mailto:`, ...) or a protocol-relative `//host` link. */
const EXTERNAL = /^(?:[a-z][a-z\d+.-]*:|\/\/)/i;

/** Decodes `%20`-style escapes; a malformed escape is kept as written. */
const decode = (text: string): string => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

/**
 * Resolves a link found in `fromFile` (a repository-relative POSIX path) to the
 * repository path and anchor it points at. Returns `undefined` for links the
 * checker ignores: external URLs (any scheme, such as `https:` or `mailto:`)
 * and empty links. A link that starts with `/` is relative to the repository
 * root, as on GitHub. A query string is dropped.
 */
export const resolveLink = (fromFile: string, href: string): ResolvedLink | undefined => {
  if (href === '' || EXTERNAL.test(href)) return undefined;
  const hashIndex = href.indexOf('#');
  const target = hashIndex === -1 ? href : href.slice(0, hashIndex);
  const fragment = hashIndex === -1 ? '' : href.slice(hashIndex + 1);
  const pathPart = decode(target.split('?')[0] ?? '');
  const anchor = fragment === '' ? undefined : decode(fragment);
  if (pathPart === '') return { path: fromFile, anchor };
  const joined = pathPart.startsWith('/')
    ? pathPart.slice(1)
    : posix.join(posix.dirname(fromFile), pathPart);
  const path = posix.normalize(joined === '' ? '.' : joined).replace(/\/$/, '');
  return { path, anchor };
};
