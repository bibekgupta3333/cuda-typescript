import { describe, expect, it } from 'vitest';

import {
  envValue,
  expandSitePackages,
  isSupportedTarget,
  libraryCandidates,
  sitePackagesSearches,
  type LibraryCandidate,
  type SearchInputs,
} from '../src/index.js';

const inputs = (overrides: Partial<SearchInputs> = {}): SearchInputs => ({
  platform: 'linux',
  arch: 'x64',
  env: {},
  sitePackagesDirs: [],
  ...overrides,
});

const render = (candidates: readonly LibraryCandidate[]): string[] =>
  candidates.map(({ kind, path, via }) => `${kind} ${via} ${path}`);

describe('libraryCandidates on Linux', () => {
  it('searches the driver library through the loader, then the driver directories', () => {
    expect(render(libraryCandidates('cuda', inputs()))).toEqual([
      'name system-loader libcuda.so.1',
      'file system-dir /usr/lib/wsl/lib/libcuda.so.1',
      'file system-dir /usr/lib/x86_64-linux-gnu/libcuda.so.1',
      'file system-dir /usr/lib64/libcuda.so.1',
      'file system-dir /usr/lib/libcuda.so.1',
    ]);
  });

  it('uses the aarch64 multiarch directory on arm64', () => {
    const paths = libraryCandidates('cuda', inputs({ arch: 'arm64' })).map(({ path }) => path);
    expect(paths).toContain('/usr/lib/aarch64-linux-gnu/libcuda.so.1');
    expect(paths).not.toContain('/usr/lib/x86_64-linux-gnu/libcuda.so.1');
  });

  it('never searches toolkit locations for the driver library', () => {
    const env = { CUDA_PATH: '/opt/cuda', CONDA_PREFIX: '/opt/conda' };
    const steps = libraryCandidates('cuda', inputs({ env, sitePackagesDirs: ['/venv/site'] })).map(
      ({ via }) => via,
    );
    expect(steps).not.toContain('CUDA_PATH');
    expect(steps).not.toContain('conda');
    expect(steps).not.toContain('site-packages');
  });

  it('searches toolkit libraries in the cuda-python order, newest soname first', () => {
    const candidates = libraryCandidates(
      'nvrtc',
      inputs({
        env: { CONDA_PREFIX: '/conda', LD_LIBRARY_PATH: '/ld', CUDA_PATH: '/cuda-12' },
        sitePackagesDirs: ['/venv/lib/python3.12/site-packages'],
      }),
    );
    expect(render(candidates)).toEqual([
      'file site-packages /venv/lib/python3.12/site-packages/nvidia/cu13/lib/libnvrtc.so.13',
      'file site-packages /venv/lib/python3.12/site-packages/nvidia/cu13/lib/libnvrtc.so.12',
      'file site-packages /venv/lib/python3.12/site-packages/nvidia/cuda_nvrtc/lib/libnvrtc.so.13',
      'file site-packages /venv/lib/python3.12/site-packages/nvidia/cuda_nvrtc/lib/libnvrtc.so.12',
      'file conda /conda/lib64/libnvrtc.so.13',
      'file conda /conda/lib64/libnvrtc.so.12',
      'file conda /conda/lib/libnvrtc.so.13',
      'file conda /conda/lib/libnvrtc.so.12',
      'file LD_LIBRARY_PATH /ld/libnvrtc.so.13',
      'file LD_LIBRARY_PATH /ld/libnvrtc.so.12',
      'name system-loader libnvrtc.so.13',
      'name system-loader libnvrtc.so.12',
      'file CUDA_PATH /cuda-12/lib64/libnvrtc.so.13',
      'file CUDA_PATH /cuda-12/lib64/libnvrtc.so.12',
      'file CUDA_PATH /cuda-12/lib/libnvrtc.so.13',
      'file CUDA_PATH /cuda-12/lib/libnvrtc.so.12',
      'file system-dir /usr/local/cuda/lib64/libnvrtc.so.13',
      'file system-dir /usr/local/cuda/lib64/libnvrtc.so.12',
      'file system-dir /usr/local/cuda/lib/libnvrtc.so.13',
      'file system-dir /usr/local/cuda/lib/libnvrtc.so.12',
    ]);
  });

  it('searches the CUDA 13 wheel layout in every site-packages before the CUDA 12 one', () => {
    const wheels = libraryCandidates(
      'nvrtc',
      inputs({ sitePackagesDirs: ['/venv/sp', '/user/sp'] }),
    ).filter(({ via }) => via === 'site-packages');
    expect(wheels.map(({ path }) => path)).toEqual([
      '/venv/sp/nvidia/cu13/lib/libnvrtc.so.13',
      '/venv/sp/nvidia/cu13/lib/libnvrtc.so.12',
      '/user/sp/nvidia/cu13/lib/libnvrtc.so.13',
      '/user/sp/nvidia/cu13/lib/libnvrtc.so.12',
      '/venv/sp/nvidia/cuda_nvrtc/lib/libnvrtc.so.13',
      '/venv/sp/nvidia/cuda_nvrtc/lib/libnvrtc.so.12',
      '/user/sp/nvidia/cuda_nvrtc/lib/libnvrtc.so.13',
      '/user/sp/nvidia/cuda_nvrtc/lib/libnvrtc.so.12',
    ]);
  });

  it('uses the nvJitLink wheel directories and sonames', () => {
    const paths = libraryCandidates('nvJitLink', inputs({ sitePackagesDirs: ['/sp'] })).map(
      ({ path }) => path,
    );
    expect(paths.slice(0, 4)).toEqual([
      '/sp/nvidia/cu13/lib/libnvJitLink.so.13',
      '/sp/nvidia/cu13/lib/libnvJitLink.so.12',
      '/sp/nvidia/nvjitlink/lib/libnvJitLink.so.13',
      '/sp/nvidia/nvjitlink/lib/libnvJitLink.so.12',
    ]);
  });

  it.each([
    [{ CUDA_PATH: '/a', CUDA_HOME: '/b' }, 'CUDA_PATH', '/a/lib64/libnvrtc.so.13'],
    [{ CUDA_PATH: '', CUDA_HOME: '/b' }, 'CUDA_HOME', '/b/lib64/libnvrtc.so.13'],
    [{ CUDA_HOME: '/b' }, 'CUDA_HOME', '/b/lib64/libnvrtc.so.13'],
  ])('prefers CUDA_PATH over CUDA_HOME (%o)', (env, via, first) => {
    const fromRoot = libraryCandidates('nvrtc', inputs({ env })).filter(
      (candidate) => candidate.via === 'CUDA_PATH' || candidate.via === 'CUDA_HOME',
    );
    expect(fromRoot[0]).toEqual({ kind: 'file', path: first, via });
    expect(new Set(fromRoot.map((candidate) => candidate.via))).toEqual(new Set([via]));
  });

  it('skips empty and relative LD_LIBRARY_PATH entries', () => {
    const fromLd = libraryCandidates(
      'cuda',
      inputs({ env: { LD_LIBRARY_PATH: ':relative/lib::/abs/lib:' } }),
    ).filter((candidate) => candidate.via === 'LD_LIBRARY_PATH');
    expect(fromLd.map(({ path }) => path)).toEqual(['/abs/lib/libcuda.so.1']);
  });

  it('drops duplicates, keeping the first occurrence', () => {
    const candidates = libraryCandidates(
      'nvrtc',
      inputs({ env: { CUDA_PATH: '/usr/local/cuda/' } }),
    );
    const paths = candidates.map(({ path }) => path);
    expect(new Set(paths).size).toBe(paths.length);
    expect(
      candidates.find(({ path }) => path === '/usr/local/cuda/lib64/libnvrtc.so.13')?.via,
    ).toBe('CUDA_PATH');
  });
});

describe('libraryCandidates on Windows', () => {
  const windows = (overrides: Partial<SearchInputs> = {}): SearchInputs =>
    inputs({ platform: 'win32', ...overrides });

  it('searches nvcuda.dll through the loader, then System32', () => {
    expect(render(libraryCandidates('cuda', windows({ env: { SystemRoot: 'D:\\Win' } })))).toEqual([
      'name system-loader nvcuda.dll',
      'file system-dir D:\\Win\\System32\\nvcuda.dll',
    ]);
  });

  it('defaults System32 to C:\\Windows', () => {
    expect(libraryCandidates('cuda', windows()).at(-1)?.path).toBe(
      'C:\\Windows\\System32\\nvcuda.dll',
    );
  });

  it('searches x64 toolkit DLLs in wheels, conda, the loader, then CUDA_PATH', () => {
    const candidates = libraryCandidates(
      'nvrtc',
      windows({
        env: { CONDA_PREFIX: 'C:\\conda', CUDA_PATH: 'C:\\CUDA\\v13.0' },
        sitePackagesDirs: ['C:\\venv\\Lib\\site-packages'],
      }),
    );
    expect(render(candidates)).toEqual([
      'file site-packages C:\\venv\\Lib\\site-packages\\nvidia\\cu13\\bin\\x86_64\\nvrtc64_130_0.dll',
      'file site-packages C:\\venv\\Lib\\site-packages\\nvidia\\cu13\\bin\\x86_64\\nvrtc64_120_0.dll',
      'file site-packages C:\\venv\\Lib\\site-packages\\nvidia\\cuda_nvrtc\\bin\\nvrtc64_130_0.dll',
      'file site-packages C:\\venv\\Lib\\site-packages\\nvidia\\cuda_nvrtc\\bin\\nvrtc64_120_0.dll',
      'file conda C:\\conda\\Library\\bin\\x64\\nvrtc64_130_0.dll',
      'file conda C:\\conda\\Library\\bin\\x64\\nvrtc64_120_0.dll',
      'file conda C:\\conda\\Library\\bin\\nvrtc64_130_0.dll',
      'file conda C:\\conda\\Library\\bin\\nvrtc64_120_0.dll',
      'name system-loader nvrtc64_130_0.dll',
      'name system-loader nvrtc64_120_0.dll',
      'file CUDA_PATH C:\\CUDA\\v13.0\\bin\\x64\\nvrtc64_130_0.dll',
      'file CUDA_PATH C:\\CUDA\\v13.0\\bin\\x64\\nvrtc64_120_0.dll',
      'file CUDA_PATH C:\\CUDA\\v13.0\\bin\\nvrtc64_130_0.dll',
      'file CUDA_PATH C:\\CUDA\\v13.0\\bin\\nvrtc64_120_0.dll',
    ]);
  });

  it('uses only the arm64 layouts on Windows on Arm', () => {
    const paths = libraryCandidates(
      'nvJitLink',
      windows({ arch: 'arm64', env: { CUDA_PATH: 'C:\\CUDA' }, sitePackagesDirs: ['C:\\sp'] }),
    ).map(({ path }) => path);
    expect(paths).toContain('C:\\sp\\nvidia\\cu13\\bin\\arm64\\nvJitLink_130_0.dll');
    expect(paths).toContain('C:\\CUDA\\bin\\arm64\\nvJitLink_130_0.dll');
    expect(paths.some((path) => path.includes('\\nvjitlink\\bin\\'))).toBe(false);
    expect(paths.some((path) => path.includes('\\bin\\x64\\'))).toBe(false);
  });

  it('reads environment variables case-insensitively and ignores LD_LIBRARY_PATH', () => {
    const steps = libraryCandidates(
      'nvrtc',
      windows({ env: { cuda_path: 'C:\\CUDA', LD_LIBRARY_PATH: 'C:\\ld' } }),
    ).map(({ via }) => via);
    expect(steps).toContain('CUDA_PATH');
    expect(steps).not.toContain('LD_LIBRARY_PATH');
  });

  it('drops paths that differ only in case', () => {
    const paths = libraryCandidates(
      'nvrtc',
      windows({ sitePackagesDirs: ['C:\\SP', 'c:\\sp'] }),
    ).filter((candidate) => candidate.via === 'site-packages');
    expect(paths).toHaveLength(4);
  });
});

describe('libraryCandidates on unsupported targets', () => {
  it.each([
    ['darwin', 'arm64'],
    ['darwin', 'x64'],
    ['linux', 'ia32'],
    ['linux', 'ppc64'],
    ['win32', 'ia32'],
    ['freebsd', 'x64'],
  ] as const)('yields nothing on %s/%s', (platform, arch) => {
    expect(isSupportedTarget(platform, arch)).toBe(false);
    expect(
      libraryCandidates('nvrtc', inputs({ platform, arch, env: { CUDA_PATH: '/cuda' } })),
    ).toEqual([]);
  });

  it('still tries an explicit override on macOS', () => {
    expect(
      libraryCandidates(
        'cuda',
        inputs({ platform: 'darwin', arch: 'arm64', override: '/x.dylib' }),
      ),
    ).toEqual([{ kind: 'file', path: '/x.dylib', via: 'override' }]);
  });
});

describe('overrides', () => {
  it('tries an absolute override as a file before anything else', () => {
    expect(libraryCandidates('cuda', inputs({ override: '/opt/libcuda.so.1' }))[0]).toEqual({
      kind: 'file',
      path: '/opt/libcuda.so.1',
      via: 'override',
    });
  });

  it('hands a bare override name to the OS loader', () => {
    expect(
      libraryCandidates('nvrtc', inputs({ platform: 'win32', override: 'nvrtc64_131_0.dll' }))[0],
    ).toEqual({ kind: 'name', path: 'nvrtc64_131_0.dll', via: 'override' });
  });

  it('ignores an empty override', () => {
    expect(libraryCandidates('cuda', inputs({ override: '' }))[0]?.via).toBe('system-loader');
  });
});

describe('envValue', () => {
  it.each([
    [{ A: 'x' }, 'A', 'linux', 'x'],
    [{ a: 'x' }, 'A', 'linux', undefined],
    [{ a: 'x' }, 'A', 'win32', 'x'],
    [{ A: '' }, 'A', 'linux', undefined],
    [{}, 'A', 'win32', undefined],
  ] as const)('reads %o[%s] on %s as %s', (env, name, platform, expected) => {
    expect(envValue(env, name, platform)).toBe(expected);
  });
});

describe('Python site-packages discovery', () => {
  it('looks in the conda env and the user site on Linux', () => {
    const searches = sitePackagesSearches('linux', { CONDA_PREFIX: '/conda', HOME: '/home/u' });
    expect(searches.map((search) => (search.kind === 'versioned' ? search.parent : ''))).toEqual([
      '/conda/lib',
      '/home/u/.local/lib',
    ]);
  });

  it('skips the user site inside a virtualenv on Linux, like Python', () => {
    const searches = sitePackagesSearches('linux', {
      VIRTUAL_ENV: '/venv',
      CONDA_PREFIX: '/conda',
      HOME: '/home/u',
    });
    expect(searches.map((search) => (search.kind === 'versioned' ? search.parent : ''))).toEqual([
      '/venv/lib',
      '/conda/lib',
    ]);
  });

  it('looks in Lib\\site-packages and the APPDATA user site on Windows', () => {
    const searches = sitePackagesSearches('win32', {
      CONDA_PREFIX: 'C:\\conda',
      APPDATA: 'C:\\Users\\u\\AppData\\Roaming',
    });
    expect(searches).toEqual([
      { kind: 'dir', dir: 'C:\\conda\\Lib\\site-packages' },
      expect.objectContaining({
        kind: 'versioned',
        parent: 'C:\\Users\\u\\AppData\\Roaming\\Python',
      }),
    ]);
  });

  it('skips the APPDATA user site inside a virtualenv on Windows', () => {
    expect(sitePackagesSearches('win32', { VIRTUAL_ENV: 'C:\\venv', APPDATA: 'C:\\AD' })).toEqual([
      { kind: 'dir', dir: 'C:\\venv\\Lib\\site-packages' },
    ]);
  });

  it('finds nothing without any Python environment', () => {
    expect(sitePackagesSearches('linux', {})).toEqual([]);
    expect(sitePackagesSearches('win32', {})).toEqual([]);
  });

  it('expands versioned Linux directories, newest Python first', () => {
    const [search] = sitePackagesSearches('linux', { VIRTUAL_ENV: '/v' });
    expect(search).toBeDefined();
    if (search === undefined) return;
    expect(
      expandSitePackages(search, 'linux', [
        'python3.9',
        'python3.13t',
        'python3.12',
        'python3.13',
        'pkgconfig',
        'python2.7',
      ]),
    ).toEqual([
      '/v/lib/python3.13/site-packages',
      '/v/lib/python3.13t/site-packages',
      '/v/lib/python3.12/site-packages',
      '/v/lib/python3.9/site-packages',
    ]);
  });

  it('expands the Windows user site, newest Python first', () => {
    const search = sitePackagesSearches('win32', { APPDATA: 'C:\\AD' }).at(0);
    expect(search).toBeDefined();
    if (search === undefined) return;
    expect(expandSitePackages(search, 'win32', ['Python311', 'Python313-arm64', 'Other'])).toEqual([
      'C:\\AD\\Python\\Python313-arm64\\site-packages',
      'C:\\AD\\Python\\Python311\\site-packages',
    ]);
  });

  it('returns a fixed directory as is', () => {
    expect(expandSitePackages({ kind: 'dir', dir: 'C:\\sp' }, 'win32', ['ignored'])).toEqual([
      'C:\\sp',
    ]);
  });
});
