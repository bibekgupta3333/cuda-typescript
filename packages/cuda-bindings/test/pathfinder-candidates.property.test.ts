import { posix, win32 } from 'node:path';

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  libraryCandidates,
  NVIDIA_LIBRARIES,
  type NvidiaLibrary,
  type SearchInputs,
} from '../src/index.js';

const LIBRARIES = Object.keys(NVIDIA_LIBRARIES) as NvidiaLibrary[];
const TOOLKIT_ONLY_STEPS = new Set(['site-packages', 'conda', 'CUDA_PATH', 'CUDA_HOME']);

const segment = fc.stringMatching(/^[A-Za-z0-9._-]{1,8}$/);
const posixDir = fc
  .array(segment, { minLength: 1, maxLength: 3 })
  .map((parts) => `/${parts.join('/')}`);
const windowsDir = fc
  .tuple(fc.constantFrom('C:', 'D:', 'c:'), fc.array(segment, { minLength: 1, maxLength: 3 }))
  .map(([drive, parts]) => `${drive}\\${parts.join('\\')}`);
/** Any directory string, including relative and empty ones. */
const anyDir = fc.oneof(posixDir, windowsDir, segment, fc.constant(''));

const envArb = fc.record(
  {
    CUDA_PATH: anyDir,
    CUDA_HOME: anyDir,
    CONDA_PREFIX: anyDir,
    LD_LIBRARY_PATH: fc.array(anyDir, { maxLength: 4 }).map((dirs) => dirs.join(':')),
    SystemRoot: windowsDir,
  },
  { requiredKeys: [] },
);

const inputsArb: fc.Arbitrary<SearchInputs> = fc.record({
  platform: fc.constantFrom<NodeJS.Platform>('linux', 'win32', 'darwin', 'freebsd'),
  arch: fc.constantFrom('x64', 'arm64', 'ia32', 'ppc64'),
  env: envArb,
  sitePackagesDirs: fc.array(anyDir, { maxLength: 3 }),
  override: fc.option(fc.oneof(posixDir, windowsDir, segment), { nil: undefined }),
});

const pathModule = (platform: NodeJS.Platform): typeof posix =>
  platform === 'win32' ? win32 : posix;

const fileNamesFor = (library: NvidiaLibrary, platform: NodeJS.Platform): readonly string[] =>
  platform === 'win32'
    ? NVIDIA_LIBRARIES[library].windowsDlls
    : NVIDIA_LIBRARIES[library].linuxSonames;

describe('libraryCandidates properties', () => {
  it('only produces absolute file candidates named after the library', () => {
    fc.assert(
      fc.property(fc.constantFrom(...LIBRARIES), inputsArb, (library, inputs) => {
        const path = pathModule(inputs.platform);
        for (const candidate of libraryCandidates(library, inputs)) {
          if (candidate.via === 'override') continue;
          expect(fileNamesFor(library, inputs.platform)).toContain(path.basename(candidate.path));
          if (candidate.kind === 'file') expect(path.isAbsolute(candidate.path)).toBe(true);
        }
      }),
    );
  });

  it('never repeats a path', () => {
    fc.assert(
      fc.property(fc.constantFrom(...LIBRARIES), inputsArb, (library, inputs) => {
        const keys = libraryCandidates(library, inputs).map(({ path }) =>
          inputs.platform === 'win32' ? path.toLowerCase() : path,
        );
        expect(new Set(keys).size).toBe(keys.length);
      }),
    );
  });

  it('puts the override first and keeps it exactly as given', () => {
    fc.assert(
      fc.property(fc.constantFrom(...LIBRARIES), inputsArb, (library, inputs) => {
        const [first] = libraryCandidates(library, inputs);
        if (inputs.override !== undefined) expect(first?.path).toBe(inputs.override);
        else expect(first?.via).not.toBe('override');
      }),
    );
  });

  it('never searches toolkit locations for the driver library', () => {
    fc.assert(
      fc.property(inputsArb, (inputs) => {
        const steps = libraryCandidates('cuda', inputs).map(({ via }) => via);
        expect(steps.filter((step) => TOOLKIT_ONLY_STEPS.has(step))).toEqual([]);
      }),
    );
  });

  it('tries the OS loader before CUDA_PATH and CUDA_HOME', () => {
    fc.assert(
      fc.property(fc.constantFrom(...LIBRARIES), inputsArb, (library, inputs) => {
        const steps = libraryCandidates(library, inputs).map(({ via }) => via);
        const loader = steps.indexOf('system-loader');
        const root = steps.findIndex((step) => step === 'CUDA_PATH' || step === 'CUDA_HOME');
        if (root !== -1) expect(loader).toBeGreaterThanOrEqual(0);
        if (root !== -1) expect(loader).toBeLessThan(root);
      }),
    );
  });

  it('is deterministic and leaves its inputs untouched', () => {
    fc.assert(
      fc.property(fc.constantFrom(...LIBRARIES), inputsArb, (library, inputs) => {
        const snapshot = structuredClone(inputs);
        const first = libraryCandidates(library, inputs);
        expect(libraryCandidates(library, inputs)).toEqual(first);
        expect(inputs).toEqual(snapshot);
        expect(Object.isFrozen(first)).toBe(true);
      }),
    );
  });
});
