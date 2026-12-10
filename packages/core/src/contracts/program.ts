import { UnsupportedKernelLanguageError } from '../errors/unsupported-kernel-language-error.js';

/**
 * A kernel language a backend compiles: CUDA C++ (NVRTC) or Metal Shading Language.
 *
 * @experimental Draft contract (WBS W1).
 */
export type KernelLanguage = 'cuda-cpp' | 'msl';

/**
 * Kernel source per backend dialect (ADR 0006): `cuda` is CUDA C++, `metal` is MSL.
 * At least one dialect is required.
 *
 * @experimental Draft contract (WBS W1).
 */
export type KernelSource =
  | { readonly cuda: string; readonly metal?: string }
  | { readonly cuda?: string; readonly metal: string };

/**
 * Options for a {@link Program}.
 *
 * @experimental Draft contract (WBS W1).
 */
export interface ProgramOptions {
  /**
   * Name of the kernel function to compile, the same in every dialect. CUDA C++
   * kernels must be declared `extern "C"` so the name isn't mangled.
   */
  readonly entryPoint: string;
}

/** Which {@link KernelSource} key holds the source for each kernel language. */
const SOURCE_KEYS = { 'cuda-cpp': 'cuda', msl: 'metal' } as const satisfies Record<
  KernelLanguage,
  'cuda' | 'metal'
>;

const LANGUAGES = Object.keys(SOURCE_KEYS) as readonly KernelLanguage[];

/**
 * Kernel source plus its entry point: an immutable value object a device compiles
 * with `device.compile(program)`. Holds no native resources.
 *
 * @experimental Draft contract (WBS W1); finalized in WBS 2.1.
 */
export class Program {
  /** Name of the kernel function to compile. */
  public readonly entryPoint: string;
  /** The languages this program has source for, in a fixed order. */
  public readonly languages: readonly KernelLanguage[];
  readonly #sources: ReadonlyMap<KernelLanguage, string>;

  /**
   * @throws TypeError if no dialect is given, a dialect is not a string, or `entryPoint`
   *   is not a non-empty string.
   */
  constructor(source: KernelSource, options: ProgramOptions) {
    const entries = LANGUAGES.flatMap((language) => {
      const text: unknown = (source as Partial<Record<string, unknown>>)[SOURCE_KEYS[language]];
      if (text === undefined) return [];
      if (typeof text !== 'string') {
        throw new TypeError(`Program source.${SOURCE_KEYS[language]} must be a string`);
      }
      return [[language, text] as const];
    });
    if (entries.length === 0) {
      throw new TypeError('Program needs source for at least one of: cuda, metal');
    }
    const entryPoint: unknown = options.entryPoint;
    if (typeof entryPoint !== 'string' || entryPoint === '') {
      throw new TypeError('Program entryPoint must be a non-empty string');
    }
    this.entryPoint = entryPoint;
    this.#sources = new Map(entries);
    this.languages = Object.freeze(entries.map(([language]) => language));
    Object.freeze(this);
  }

  /**
   * The source in `language`, for the backend that compiles it.
   *
   * @throws {@link UnsupportedKernelLanguageError} if the program has no source in `language`.
   */
  public sourceFor(language: KernelLanguage): string {
    const text = this.#sources.get(language);
    if (text === undefined) {
      throw new UnsupportedKernelLanguageError(
        `Program "${this.entryPoint}" has no ${language} source (it has: ${this.languages.join(', ')})`,
        { supported: [language] },
      );
    }
    return text;
  }
}
