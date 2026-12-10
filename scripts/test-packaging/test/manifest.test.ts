import { describe, expect, it } from 'vitest';

import {
  consumerManifest,
  entrySpecifiers,
  exportTargets,
  fileSpecifier,
  internalDependencyProblems,
  registryInstalls,
  SOURCE_CONDITION,
} from '../src/manifest.ts';

describe('exportTargets', () => {
  it('collects nested condition targets and skips the source condition', () => {
    const exports = {
      '.': {
        [SOURCE_CONDITION]: './src/index.ts',
        types: './dist/index.d.ts',
        default: './dist/index.js',
      },
      './extra': { import: { types: './dist/extra.d.ts', default: './dist/extra.js' } },
    };
    expect(exportTargets(exports)).toEqual([
      './dist/index.d.ts',
      './dist/index.js',
      './dist/extra.d.ts',
      './dist/extra.js',
    ]);
  });

  it('accepts a string and ignores missing or null exports', () => {
    expect(exportTargets('./index.js')).toEqual(['./index.js']);
    expect(exportTargets(undefined)).toEqual([]);
    expect(exportTargets(null)).toEqual([]);
    expect(exportTargets({ '.': null })).toEqual([]);
  });
});

describe('entrySpecifiers', () => {
  it('maps subpaths to bare specifiers, skipping patterns and ./package.json', () => {
    const manifest = {
      name: '@scope/pkg',
      version: '1.0.0',
      exports: {
        '.': './a.js',
        './sub': './b.js',
        './*': './c/*.js',
        './package.json': './package.json',
      },
    };
    expect(entrySpecifiers(manifest)).toEqual(['@scope/pkg', '@scope/pkg/sub']);
  });

  it('uses the package name when exports has no subpath map', () => {
    expect(entrySpecifiers({ name: 'a', version: '1.0.0' })).toEqual(['a']);
    expect(entrySpecifiers({ name: 'a', version: '1.0.0', exports: './a.js' })).toEqual(['a']);
    expect(
      entrySpecifiers({ name: 'a', version: '1.0.0', exports: { default: './a.js' } }),
    ).toEqual(['a']);
  });
});

describe('internalDependencyProblems', () => {
  const versions = new Map([['@x/core', '1.2.3']]);

  it('accepts the forms pnpm writes for workspace:*, workspace:^ and workspace:~', () => {
    for (const spec of ['1.2.3', '^1.2.3', '~1.2.3']) {
      expect(
        internalDependencyProblems(
          { name: 'p', version: '1.0.0', dependencies: { '@x/core': spec } },
          versions,
        ),
      ).toEqual([]);
    }
  });

  it('ignores external dependencies', () => {
    expect(
      internalDependencyProblems(
        { name: 'p', version: '1.0.0', dependencies: { koffi: '^2.0.0' } },
        versions,
      ),
    ).toEqual([]);
  });

  it('reports a surviving workspace: specifier in any dependency field', () => {
    const manifest = {
      name: 'p',
      version: '1.0.0',
      dependencies: { '@x/core': 'workspace:*' },
      peerDependencies: { '@x/other': 'workspace:^' },
    };
    expect(internalDependencyProblems(manifest, versions)).toEqual([
      'dependencies.@x/core is still "workspace:*" in the tarball',
      'peerDependencies.@x/other is still "workspace:^" in the tarball',
    ]);
  });

  it('reports an internal dependency that does not match the packed version', () => {
    const manifest = { name: 'p', version: '1.0.0', optionalDependencies: { '@x/core': '2.0.0' } };
    expect(internalDependencyProblems(manifest, versions)).toEqual([
      'optionalDependencies.@x/core is "2.0.0" but the packed version is 1.2.3',
    ]);
  });
});

describe('registryInstalls', () => {
  const internal = new Set(['@x/core', 'umbrella']);

  it('reports internal packages that did not come from a file: tarball, at any depth', () => {
    const lock = {
      packages: {
        '': {},
        'node_modules/umbrella': { resolved: 'file:../tarballs/umbrella-1.0.0.tgz' },
        'node_modules/umbrella/node_modules/@x/core': {
          resolved: 'https://registry.npmjs.org/@x/core/-/core-1.0.0.tgz',
        },
        'node_modules/@x/core': {},
        'node_modules/koffi': { resolved: 'https://registry.npmjs.org/koffi/-/koffi-2.0.0.tgz' },
      },
    };
    expect(registryInstalls(lock, internal)).toEqual([
      'node_modules/umbrella/node_modules/@x/core came from https://registry.npmjs.org/@x/core/-/core-1.0.0.tgz, not a tarball',
      'node_modules/@x/core came from an unknown source, not a tarball',
    ]);
  });
});

describe('consumerManifest', () => {
  const packed = [
    { name: '@x/core', version: '1.0.0', tarball: 'C:\\tmp\\x-core-1.0.0.tgz' },
    { name: 'umbrella', version: '1.0.0', tarball: '/tmp/umbrella-1.0.0.tgz' },
  ];

  it('depends on the target only and overrides every internal package to its tarball', () => {
    expect(consumerManifest('umbrella', packed)).toEqual({
      name: 'packaging-consumer',
      private: true,
      type: 'module',
      dependencies: { umbrella: 'file:/tmp/umbrella-1.0.0.tgz' },
      overrides: {
        '@x/core': 'file:C:/tmp/x-core-1.0.0.tgz',
        umbrella: 'file:/tmp/umbrella-1.0.0.tgz',
      },
    });
  });

  it('throws for a package that was not packed', () => {
    expect(() => consumerManifest('missing', packed)).toThrow('missing was not packed');
  });

  it('writes file: specifiers with forward slashes', () => {
    expect(fileSpecifier('D:\\a\\b.tgz')).toBe('file:D:/a/b.tgz');
  });
});
