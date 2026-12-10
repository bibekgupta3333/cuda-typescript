/**
 * The NVIDIA libraries this package loads, and the file names and wheel layouts
 * used to find them.
 *
 * Source: NVIDIA/cuda-python commit c38bf5e,
 * `cuda_pathfinder/cuda/pathfinder/_dynamic_libs/descriptor_catalog.py`
 * (descriptors `cuda`, `nvrtc` and `nvJitLink`). File names are in preference
 * order, newest CUDA major first.
 */

/** Short name of a library the pathfinder can locate. */
export type NvidiaLibrary = 'cuda' | 'nvrtc' | 'nvJitLink';

/** Where a library comes from: the display driver, or the CUDA Toolkit (CTK). */
export type PackagedWith = 'driver' | 'ctk';

/** Static search data for one library. */
export interface NvidiaLibraryDescriptor {
  readonly name: NvidiaLibrary;
  readonly packagedWith: PackagedWith;
  /** Linux sonames, most preferred first. */
  readonly linuxSonames: readonly string[];
  /** Windows DLL names, most preferred first. */
  readonly windowsDlls: readonly string[];
  /** Directories under a Python `site-packages` folder that hold the Linux wheel libraries. */
  readonly sitePackagesLinux: readonly string[];
  /** The same for Windows, per architecture. */
  readonly sitePackagesWindows: Readonly<Record<WindowsArch, readonly string[]>>;
}

/** Windows architectures CUDA supports. */
export type WindowsArch = 'x64' | 'arm64';

const NO_WHEEL_DIRS = Object.freeze({ x64: Object.freeze([]), arm64: Object.freeze([]) });

/** CUDA 13 wheels first; the x64-only CUDA 12 wheel is an x64 fallback (cuda-python `_ctk_windows_wheel_dirs`). */
const ctkWindowsWheelDirs = (cuda12Dir: string): NvidiaLibraryDescriptor['sitePackagesWindows'] =>
  Object.freeze({
    x64: Object.freeze(['nvidia/cu13/bin/x86_64', cuda12Dir]),
    arm64: Object.freeze(['nvidia/cu13/bin/arm64']),
  });

const describe = (descriptor: NvidiaLibraryDescriptor): NvidiaLibraryDescriptor =>
  Object.freeze({
    ...descriptor,
    linuxSonames: Object.freeze([...descriptor.linuxSonames]),
    windowsDlls: Object.freeze([...descriptor.windowsDlls]),
    sitePackagesLinux: Object.freeze([...descriptor.sitePackagesLinux]),
  });

/** Search data for every {@link NvidiaLibrary}. Frozen; the single source for file names. */
export const NVIDIA_LIBRARIES: Readonly<Record<NvidiaLibrary, NvidiaLibraryDescriptor>> =
  Object.freeze({
    cuda: describe({
      name: 'cuda',
      packagedWith: 'driver',
      linuxSonames: ['libcuda.so.1'],
      windowsDlls: ['nvcuda.dll'],
      sitePackagesLinux: [],
      sitePackagesWindows: NO_WHEEL_DIRS,
    }),
    nvrtc: describe({
      name: 'nvrtc',
      packagedWith: 'ctk',
      linuxSonames: ['libnvrtc.so.13', 'libnvrtc.so.12'],
      windowsDlls: ['nvrtc64_130_0.dll', 'nvrtc64_120_0.dll'],
      sitePackagesLinux: ['nvidia/cu13/lib', 'nvidia/cuda_nvrtc/lib'],
      sitePackagesWindows: ctkWindowsWheelDirs('nvidia/cuda_nvrtc/bin'),
    }),
    nvJitLink: describe({
      name: 'nvJitLink',
      packagedWith: 'ctk',
      linuxSonames: ['libnvJitLink.so.13', 'libnvJitLink.so.12'],
      windowsDlls: ['nvJitLink_130_0.dll', 'nvJitLink_120_0.dll'],
      sitePackagesLinux: ['nvidia/cu13/lib', 'nvidia/nvjitlink/lib'],
      sitePackagesWindows: ctkWindowsWheelDirs('nvidia/nvjitlink/bin'),
    }),
  });
