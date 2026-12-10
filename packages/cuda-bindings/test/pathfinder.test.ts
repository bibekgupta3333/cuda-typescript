import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BackendUnavailableError, GpuError } from '@cuda-typescript/core';
import { afterAll, describe, expect, it, vi } from 'vitest';

import {
  LibraryNotFoundError,
  NodeFileSystemProbe,
  Pathfinder,
  type FileSystemProbe,
  type PathfinderOptions,
} from '../src/index.js';

/** An in-memory file system: a set of files and a map of directory listings. */
class FakeProbe implements FileSystemProbe {
  public readonly listed: string[] = [];

  constructor(
    private readonly files: readonly string[] = [],
    private readonly dirs: Readonly<Record<string, readonly string[]>> = {},
  ) {}

  public isFile(path: string): boolean {
    return this.files.includes(path);
  }

  public listDirectory(dir: string): readonly string[] {
    this.listed.push(dir);
    return this.dirs[dir] ?? [];
  }
}

const linux = (options: PathfinderOptions = {}): Pathfinder =>
  new Pathfinder({ platform: 'linux', arch: 'x64', env: {}, probe: new FakeProbe(), ...options });

const failingOpen = (path: string): never => {
  throw new Error(`dlopen ${path}: cannot open shared object file`);
};

const catchError = (action: () => unknown): unknown => {
  try {
    action();
  } catch (error) {
    return error;
  }
  throw new Error('expected an error');
};

describe('Pathfinder.load', () => {
  it('loads the first existing file and reports where it came from', () => {
    const probe = new FakeProbe(['/conda/lib/libnvrtc.so.12', '/cuda/lib64/libnvrtc.so.13']);
    const open = vi.fn((path: string) => ({ path }));
    const loaded = linux({ probe, env: { CONDA_PREFIX: '/conda', CUDA_PATH: '/cuda' } }).load(
      'nvrtc',
      open,
    );
    expect(loaded).toEqual({
      library: 'nvrtc',
      path: '/conda/lib/libnvrtc.so.12',
      via: 'conda',
      handle: { path: '/conda/lib/libnvrtc.so.12' },
    });
    expect(open).toHaveBeenCalledOnce();
  });

  it('hands bare names to the OS loader without checking the disk', () => {
    const open = vi.fn((path: string) => path);
    expect(linux().load('cuda', open)).toMatchObject({
      path: 'libcuda.so.1',
      via: 'system-loader',
    });
    expect(open).toHaveBeenCalledWith('libcuda.so.1');
  });

  it('continues after a candidate that exists but fails to load', () => {
    const probe = new FakeProbe(['/ld/libcuda.so.1', '/usr/lib64/libcuda.so.1']);
    const open = (path: string): string => {
      if (path !== '/usr/lib64/libcuda.so.1') failingOpen(path);
      return 'handle';
    };
    const loaded = linux({ probe, env: { LD_LIBRARY_PATH: '/ld' } }).load('cuda', open);
    expect(loaded).toMatchObject({ path: '/usr/lib64/libcuda.so.1', via: 'system-dir' });
  });

  it('throws LibraryNotFoundError listing every location tried, in order', () => {
    const pathfinder = linux({ env: { CUDA_HOME: '/cuda' } });
    const error = catchError(() => pathfinder.load('nvrtc', failingOpen));
    expect(error).toBeInstanceOf(LibraryNotFoundError);
    expect(error).toBeInstanceOf(BackendUnavailableError);
    expect(error).toBeInstanceOf(GpuError);
    const notFound = error as LibraryNotFoundError;
    expect(notFound.library).toBe('nvrtc');
    expect(notFound.attempts.map(({ candidate }) => candidate)).toEqual(
      pathfinder.candidates('nvrtc'),
    );
    for (const { candidate } of notFound.attempts)
      expect(notFound.message).toContain(candidate.path);
    expect(notFound.message).toContain('on linux/x64');
    expect(notFound.message).toContain('/cuda/lib64/libnvrtc.so.13 (CUDA_HOME): not found');
    expect(notFound.message).toContain(
      'libnvrtc.so.13 (system-loader): load failed: dlopen libnvrtc.so.13: cannot open shared object file',
    );
  });

  it('chains every loader error as an AggregateError cause', () => {
    const error = catchError(() => linux().load('cuda', failingOpen)) as LibraryNotFoundError;
    expect(error.cause).toBeInstanceOf(AggregateError);
    expect((error.cause as AggregateError).errors).toHaveLength(1);
  });

  it('reports a non-Error throw by its string form', () => {
    const error = catchError(() =>
      linux().load('cuda', () => {
        // eslint-disable-next-line @typescript-eslint/only-throw-error -- a foreign loader might throw anything
        throw 'boom';
      }),
    ) as LibraryNotFoundError;
    expect(error.attempts[0]?.outcome).toBe('load failed: boom');
  });

  it('has no cause when nothing existed to load', () => {
    // On macOS only the override is a candidate, so no loader call can happen.
    const pathfinder = new Pathfinder({
      platform: 'darwin',
      arch: 'arm64',
      env: {},
      probe: new FakeProbe(),
      overrides: { cuda: '/missing/libcuda.dylib' },
    });
    const error = catchError(() => pathfinder.load('cuda', () => 'never')) as LibraryNotFoundError;
    expect(error.attempts).toEqual([
      {
        candidate: { kind: 'file', path: '/missing/libcuda.dylib', via: 'override' },
        outcome: 'not found',
      },
    ]);
    expect(error.cause).toBeUndefined();
  });

  it('explains that CUDA is unavailable on macOS', () => {
    const pathfinder = new Pathfinder({ platform: 'darwin', arch: 'arm64', env: {} });
    const error = catchError(() => pathfinder.load('cuda', failingOpen)) as LibraryNotFoundError;
    expect(error.attempts).toEqual([]);
    expect(error.message).toBe(
      'Cannot load the NVIDIA library "cuda": CUDA is not available on darwin/arm64 and no override path was given.',
    );
  });

  it('freezes the attempts', () => {
    const error = catchError(() => linux().load('cuda', failingOpen)) as LibraryNotFoundError;
    expect(Object.isFrozen(error.attempts)).toBe(true);
  });
});

describe('Pathfinder site-packages', () => {
  it('lists the Python lib directories and searches explicit directories first', () => {
    const probe = new FakeProbe([], { '/venv/lib': ['python3.12', 'pkgconfig'] });
    const pathfinder = linux({
      probe,
      env: { VIRTUAL_ENV: '/venv' },
      sitePackages: ['/explicit'],
    });
    const wheelDirs = pathfinder
      .candidates('nvJitLink')
      .filter(({ via }) => via === 'site-packages')
      .map(({ path }) => path);
    expect(wheelDirs[0]).toBe('/explicit/nvidia/cu13/lib/libnvJitLink.so.13');
    expect(wheelDirs).toContain(
      '/venv/lib/python3.12/site-packages/nvidia/nvjitlink/lib/libnvJitLink.so.12',
    );
    expect(probe.listed).toEqual(['/venv/lib']);
  });

  it('does not list fixed Windows site-packages directories', () => {
    const probe = new FakeProbe();
    const pathfinder = new Pathfinder({
      platform: 'win32',
      arch: 'x64',
      env: { VIRTUAL_ENV: 'C:\\venv' },
      probe,
    });
    expect(pathfinder.candidates('nvrtc')[0]?.path).toBe(
      'C:\\venv\\Lib\\site-packages\\nvidia\\cu13\\bin\\x86_64\\nvrtc64_130_0.dll',
    );
    expect(probe.listed).toEqual([]);
  });
});

describe('Pathfinder defaults', () => {
  it('searches for the current process', () => {
    expect(new Pathfinder().target).toBe(`${process.platform}/${process.arch}`);
  });
});

describe('NodeFileSystemProbe', () => {
  const root = mkdtempSync(join(tmpdir(), 'cuda-ts-pathfinder-'));
  mkdirSync(join(root, 'dir'));
  writeFileSync(join(root, 'dir', 'libfake.so.1'), '');
  const probe = new NodeFileSystemProbe();

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('reports files, but not directories or missing paths', () => {
    expect(probe.isFile(join(root, 'dir', 'libfake.so.1'))).toBe(true);
    expect(probe.isFile(join(root, 'dir'))).toBe(false);
    expect(probe.isFile(join(root, 'missing'))).toBe(false);
  });

  it('treats a path the OS rejects as missing instead of throwing', () => {
    expect(probe.isFile(join(root, 'bad\0name'))).toBe(false);
    expect(probe.listDirectory(join(root, 'bad\0name'))).toEqual([]);
  });

  it('treats a path through a file as missing', () => {
    expect(probe.isFile(join(root, 'dir', 'libfake.so.1', 'child'))).toBe(false);
  });

  it('lists a directory, and an empty list for anything else', () => {
    expect(probe.listDirectory(join(root, 'dir'))).toEqual(['libfake.so.1']);
    expect(probe.listDirectory(join(root, 'missing'))).toEqual([]);
    expect(probe.listDirectory(join(root, 'dir', 'libfake.so.1'))).toEqual([]);
  });
});
