import { posix, win32 } from 'node:path';

import {
  NVIDIA_LIBRARIES,
  type NvidiaLibrary,
  type NvidiaLibraryDescriptor,
  type WindowsArch,
} from './nvidia-libraries.js';

/**
 * Pure candidate generation for the pathfinder (WBS 3.1). Nothing here touches the
 * file system or `process`: every input is passed in, so the search order is
 * testable for any platform on any host.
 *
 * The order follows NVIDIA/cuda-python commit c38bf5e,
 * `cuda_pathfinder/cuda/pathfinder/_dynamic_libs/load_nvidia_dynamic_lib.py`
 * (`load_nvidia_dynamic_lib` docstring and `_load_lib_no_cache`).
 */

/** Which search step produced a candidate. Shown in the not-found error. */
export type SearchStep =
  | 'override'
  | 'site-packages'
  | 'conda'
  | 'LD_LIBRARY_PATH'
  | 'system-loader'
  | 'CUDA_PATH'
  | 'CUDA_HOME'
  | 'system-dir';

/**
 * One place to try. A `file` candidate is an absolute path that must exist; a
 * `name` candidate is a bare file name handed to the OS loader (`dlopen` /
 * `LoadLibraryExW`), which applies its own search path.
 */
export interface LibraryCandidate {
  readonly kind: 'file' | 'name';
  readonly path: string;
  readonly via: SearchStep;
}

/** Environment variables, as in `process.env`. */
export type Environment = Readonly<Record<string, string | undefined>>;

/** Everything candidate generation depends on. */
export interface SearchInputs {
  /** `process.platform` of the target. */
  readonly platform: NodeJS.Platform;
  /** `process.arch` of the target. */
  readonly arch: string;
  readonly env: Environment;
  /** Python `site-packages` directories to search for NVIDIA wheels, highest priority first. */
  readonly sitePackagesDirs: readonly string[];
  /** A path or file name the caller chose for this library; tried before anything else. */
  readonly override?: string | undefined;
}

/**
 * A Python `site-packages` location: either a fixed directory, or the versioned
 * sub-directories of `parent` whose names match `pattern` (for example
 * `lib/python3.12`), each followed by `suffix`.
 */
export type SitePackagesSearch =
  | { readonly kind: 'dir'; readonly dir: string }
  | {
      readonly kind: 'versioned';
      readonly parent: string;
      readonly pattern: RegExp;
      readonly suffix: string;
    };

/** Platform-specific layout used to build candidates. */
interface PlatformLayout {
  readonly path: typeof posix;
  readonly fileNames: (descriptor: NvidiaLibraryDescriptor) => readonly string[];
  readonly sitePackagesRelDirs: (descriptor: NvidiaLibraryDescriptor) => readonly string[];
  /** The directory under `$CONDA_PREFIX` that the toolkit anchors hang off. */
  readonly condaRoot: (prefix: string) => string;
  /** Toolkit library directories relative to a toolkit root (`$CUDA_PATH`, conda, `/usr/local/cuda`). */
  readonly ctkAnchors: readonly string[];
  /** Directories from a loader search-path variable (`LD_LIBRARY_PATH`), if the platform has one. */
  readonly loaderPathDirs: (env: Environment) => readonly string[];
  /** Fixed directories where the display driver installs its libraries. */
  readonly driverDirs: (env: Environment) => readonly string[];
  /** Fixed toolkit roots tried last. */
  readonly ctkRoots: readonly string[];
}

/** Debian/Ubuntu multiarch directory names, by `process.arch`. */
const LINUX_MULTIARCH: ReadonlyMap<string, string> = new Map([
  ['x64', 'x86_64-linux-gnu'],
  ['arm64', 'aarch64-linux-gnu'],
]);

const WINDOWS_CTK_ANCHORS: Readonly<Record<WindowsArch, readonly string[]>> = Object.freeze({
  x64: Object.freeze(['bin/x64', 'bin']),
  arm64: Object.freeze(['bin/arm64']),
});

/**
 * Reads an environment variable. Empty values count as unset (no valid path is
 * empty). Windows variable names are case-insensitive.
 */
export const envValue = (
  env: Environment,
  name: string,
  platform: NodeJS.Platform,
): string | undefined => {
  const key =
    platform === 'win32'
      ? Object.keys(env).find((candidate) => candidate.toUpperCase() === name.toUpperCase())
      : name;
  const value = key === undefined ? undefined : env[key];
  return value === undefined || value === '' ? undefined : value;
};

const linuxLayout = (multiarch: string): PlatformLayout => ({
  path: posix,
  fileNames: (descriptor) => descriptor.linuxSonames,
  sitePackagesRelDirs: (descriptor) => descriptor.sitePackagesLinux,
  condaRoot: (prefix) => prefix,
  ctkAnchors: ['lib64', 'lib'],
  // Empty entries mean "current directory" to ld.so; skipping them (and other
  // relative entries) keeps the search independent of the working directory.
  loaderPathDirs: (env) => (envValue(env, 'LD_LIBRARY_PATH', 'linux') ?? '').split(':'),
  driverDirs: () => ['/usr/lib/wsl/lib', `/usr/lib/${multiarch}`, '/usr/lib64', '/usr/lib'],
  ctkRoots: ['/usr/local/cuda'],
});

const windowsLayout = (arch: WindowsArch): PlatformLayout => ({
  path: win32,
  fileNames: (descriptor) => descriptor.windowsDlls,
  sitePackagesRelDirs: (descriptor) => descriptor.sitePackagesWindows[arch],
  condaRoot: (prefix) => win32.join(prefix, 'Library'),
  ctkAnchors: WINDOWS_CTK_ANCHORS[arch],
  // The OS loader already walks PATH; listing every PATH entry would bury the useful lines.
  loaderPathDirs: () => [],
  driverDirs: (env) => [
    win32.join(envValue(env, 'SystemRoot', 'win32') ?? 'C:\\Windows', 'System32'),
  ],
  ctkRoots: [],
});

const isWindowsArch = (arch: string): arch is WindowsArch => arch === 'x64' || arch === 'arm64';

/** The layout for a supported target (64-bit Linux or Windows), or `undefined`. */
const layoutFor = (platform: NodeJS.Platform, arch: string): PlatformLayout | undefined => {
  const multiarch = LINUX_MULTIARCH.get(arch);
  if (platform === 'linux' && multiarch !== undefined) return linuxLayout(multiarch);
  if (platform === 'win32' && isWindowsArch(arch)) return windowsLayout(arch);
  return undefined;
};

/** Whether CUDA libraries can exist on this platform and architecture at all. */
export const isSupportedTarget = (platform: NodeJS.Platform, arch: string): boolean =>
  layoutFor(platform, arch) !== undefined;

const pathModuleFor = (platform: NodeJS.Platform): typeof posix =>
  platform === 'win32' ? win32 : posix;

const overrideCandidates = (inputs: SearchInputs): readonly LibraryCandidate[] => {
  if (inputs.override === undefined || inputs.override === '') return [];
  const kind = pathModuleFor(inputs.platform).isAbsolute(inputs.override) ? 'file' : 'name';
  return [{ kind, path: inputs.override, via: 'override' }];
};

/** File candidates for every name in every directory, directory-major (cuda-python order). */
const filesIn = (
  layout: PlatformLayout,
  descriptor: NvidiaLibraryDescriptor,
  dirs: readonly string[],
  via: SearchStep,
): readonly LibraryCandidate[] =>
  dirs
    .filter((dir) => layout.path.isAbsolute(dir))
    .flatMap((dir) =>
      layout.fileNames(descriptor).map((name): LibraryCandidate => ({
        kind: 'file',
        path: layout.path.join(dir, name),
        via,
      })),
    );

const underAnchors = (layout: PlatformLayout, roots: readonly string[]): readonly string[] =>
  roots.flatMap((root) => layout.ctkAnchors.map((anchor) => layout.path.join(root, anchor)));

const loaderNames = (
  layout: PlatformLayout,
  descriptor: NvidiaLibraryDescriptor,
): readonly LibraryCandidate[] =>
  layout
    .fileNames(descriptor)
    .map((name): LibraryCandidate => ({ kind: 'name', path: name, via: 'system-loader' }));

/** `$CUDA_PATH` wins over `$CUDA_HOME`; only the first set one is used (cuda-python `get_cuda_path_or_home`). */
const cudaRoot = (inputs: SearchInputs): { readonly root: string; readonly via: SearchStep }[] => {
  const cudaPath = envValue(inputs.env, 'CUDA_PATH', inputs.platform);
  if (cudaPath !== undefined) return [{ root: cudaPath, via: 'CUDA_PATH' }];
  const cudaHome = envValue(inputs.env, 'CUDA_HOME', inputs.platform);
  return cudaHome === undefined ? [] : [{ root: cudaHome, via: 'CUDA_HOME' }];
};

/** Driver libraries ship with the display driver: no wheel, conda or toolkit search. */
const driverCandidates = (
  layout: PlatformLayout,
  descriptor: NvidiaLibraryDescriptor,
  inputs: SearchInputs,
): readonly LibraryCandidate[] => [
  ...filesIn(layout, descriptor, layout.loaderPathDirs(inputs.env), 'LD_LIBRARY_PATH'),
  ...loaderNames(layout, descriptor),
  ...filesIn(layout, descriptor, layout.driverDirs(inputs.env), 'system-dir'),
];

const toolkitCandidates = (
  layout: PlatformLayout,
  descriptor: NvidiaLibraryDescriptor,
  inputs: SearchInputs,
): readonly LibraryCandidate[] => {
  const condaPrefix = envValue(inputs.env, 'CONDA_PREFIX', inputs.platform);
  // Wheel layout outermost, as in cuda-python `find_lib_in_site_packages`: a CUDA 13
  // wheel in any site-packages wins over a CUDA 12 wheel in any of them.
  const wheelDirs = layout
    .sitePackagesRelDirs(descriptor)
    .flatMap((rel) =>
      inputs.sitePackagesDirs.map((sitePackages) => layout.path.join(sitePackages, rel)),
    );
  const condaDirs =
    condaPrefix === undefined ? [] : underAnchors(layout, [layout.condaRoot(condaPrefix)]);
  return [
    ...filesIn(layout, descriptor, wheelDirs, 'site-packages'),
    ...filesIn(layout, descriptor, condaDirs, 'conda'),
    ...filesIn(layout, descriptor, layout.loaderPathDirs(inputs.env), 'LD_LIBRARY_PATH'),
    ...loaderNames(layout, descriptor),
    ...cudaRoot(inputs).flatMap(({ root, via }) =>
      filesIn(layout, descriptor, underAnchors(layout, [root]), via),
    ),
    ...filesIn(layout, descriptor, underAnchors(layout, layout.ctkRoots), 'system-dir'),
  ];
};

/** Keeps the first occurrence of each path (case-insensitively on Windows). */
const dedupe = (
  candidates: readonly LibraryCandidate[],
  platform: NodeJS.Platform,
): readonly LibraryCandidate[] => {
  const keyOf = (candidate: LibraryCandidate): string =>
    platform === 'win32' ? candidate.path.toLowerCase() : candidate.path;
  return candidates.filter(
    (candidate, index) =>
      candidates.findIndex((other) => keyOf(other) === keyOf(candidate)) === index,
  );
};

/**
 * Every place to look for `library`, in search order, without duplicates.
 *
 * Order (cuda-python `load_nvidia_dynamic_lib`, plus the explicit `override` first):
 *
 * - Driver library (`cuda`): `LD_LIBRARY_PATH` entries, the OS loader by name,
 *   then the driver's fixed system directories (WSL, multiarch, `System32`).
 * - Toolkit libraries (`nvrtc`, `nvJitLink`): pip wheels in `site-packages`,
 *   `$CONDA_PREFIX`, `LD_LIBRARY_PATH` entries, the OS loader by name,
 *   `$CUDA_PATH` (or else `$CUDA_HOME`), then `/usr/local/cuda` on Linux.
 *
 * Unsupported targets (anything but 64-bit Linux and Windows) yield only the override.
 * Relative directories are skipped, so the search never depends on the working directory.
 */
export const libraryCandidates = (
  library: NvidiaLibrary,
  inputs: SearchInputs,
): readonly LibraryCandidate[] => {
  const descriptor = NVIDIA_LIBRARIES[library];
  const layout = layoutFor(inputs.platform, inputs.arch);
  const searched =
    layout === undefined
      ? []
      : descriptor.packagedWith === 'driver'
        ? driverCandidates(layout, descriptor, inputs)
        : toolkitCandidates(layout, descriptor, inputs);
  return Object.freeze(dedupe([...overrideCandidates(inputs), ...searched], inputs.platform));
};

/**
 * Where Python keeps `site-packages` for the active virtualenv, conda env and the
 * user site, in that order (the order of Python's own `sys.path`). Inside a virtualenv
 * the user site is skipped, as Python does (`site.ENABLE_USER_SITE` is false there by
 * default).
 */
export const sitePackagesSearches = (
  platform: NodeJS.Platform,
  env: Environment,
): readonly SitePackagesSearch[] => {
  const read = (name: string): string | undefined => envValue(env, name, platform);
  const virtualEnv = read('VIRTUAL_ENV');
  const roots = [virtualEnv, read('CONDA_PREFIX')].filter(
    (root): root is string => root !== undefined,
  );
  const userSite = (name: string): string | undefined =>
    virtualEnv === undefined ? read(name) : undefined;
  if (platform === 'win32') {
    const appData = userSite('APPDATA');
    return [
      ...roots.map((root): SitePackagesSearch => ({
        kind: 'dir',
        dir: win32.join(root, 'Lib', 'site-packages'),
      })),
      ...(appData === undefined
        ? []
        : [
            {
              kind: 'versioned' as const,
              parent: win32.join(appData, 'Python'),
              pattern: /^Python3\d+t?(?:-arm64)?$/i,
              suffix: 'site-packages',
            },
          ]),
    ];
  }
  const home = userSite('HOME');
  const parents = [...roots, ...(home === undefined ? [] : [posix.join(home, '.local')])];
  return parents.map((root): SitePackagesSearch => ({
    kind: 'versioned',
    parent: posix.join(root, 'lib'),
    pattern: /^python3\.\d+t?$/,
    suffix: 'site-packages',
  }));
};

/** The Python minor version in `python3.12`, `python3.13t` or `Python313-arm64`. */
const versionOf = (name: string): number => Number(/3\.?(\d+)/.exec(name)?.[1]);

/**
 * Expands a versioned search with the entries of its parent directory: matching
 * entries, newest Python first.
 */
export const expandSitePackages = (
  search: SitePackagesSearch,
  platform: NodeJS.Platform,
  entries: readonly string[],
): readonly string[] => {
  if (search.kind === 'dir') return [search.dir];
  const path = pathModuleFor(platform);
  return entries
    .filter((entry) => search.pattern.test(entry))
    .toSorted((a, b) => versionOf(b) - versionOf(a) || a.localeCompare(b))
    .map((entry) => path.join(search.parent, entry, search.suffix));
};
