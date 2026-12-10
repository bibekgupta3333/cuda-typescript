import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

interface ExportsManifest {
  readonly exports: Readonly<Record<string, unknown>>;
  readonly publishConfig: { readonly exports: Readonly<Record<string, unknown>> };
}

const manifest = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
) as ExportsManifest;

// ADR 0010: `./testing` is workspace-only. pnpm packs `publishConfig.exports` in place of
// `exports`, so the published manifest must be `exports` without that subpath.
describe('the workspace-only testing export', () => {
  it('maps only the source condition to test/support', () => {
    expect(manifest.exports['./testing']).toEqual({
      '@cuda-typescript/source': './test/support/index.ts',
    });
  });

  it('is left out of the published exports, which otherwise match', () => {
    const published = Object.entries(manifest.exports).filter(([path]) => path !== './testing');
    expect(manifest.publishConfig.exports).toEqual(Object.fromEntries(published));
  });
});
