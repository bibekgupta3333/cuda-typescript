/**
 * Pure helpers for scripts/generate-cuda-result-tables.ts (WBS 3.4): parse NVIDIA
 * cuda-python's generated bindings and render the result-code tables. No I/O, so the
 * parsing is unit-tested on fixtures (packages/cuda-bindings/test).
 *
 * cuda-python's `_v2` bindings carry the numeric codes only in their error factories
 * (`status == 700 -> IllegalAddressError`), and the names and descriptions only in
 * their `Result` enums. The two are joined through the generated class names.
 */

export interface Entry {
  readonly code: number;
  readonly name: string;
  readonly description: string;
}

export interface Library {
  readonly source: string;
  /** The public (non-_v2) bindings module whose enum is the completeness oracle. */
  readonly publicSource: string;
  readonly factory: string;
  readonly prefix: string;
  readonly output: string;
  readonly constant: string;
  readonly cType: string;
  readonly parseMembers: (body: string) => readonly (readonly [string, string])[];
}

/** Class names the cuda-python generator chose that don't follow the plain CamelCase rule. */
export const CLASS_NAME_EXCEPTIONS: Readonly<Record<string, string>> = {
  ERROR_FILE_NOT_FOUND: 'DriverFileNotFoundError',
  ERROR_HARDWARE_STACK_ERROR: 'HardwareStackError',
  ERROR_TIMEOUT: 'DriverTimeoutError',
  ERROR_INTERNAL_ERROR: 'InternalError',
};

export const className = (member: string): string =>
  CLASS_NAME_EXCEPTIONS[member] ??
  member
    .replace(/^ERROR_/, '')
    .split('_')
    .map((part) => part.charAt(0) + part.slice(1).toLowerCase())
    .join('') + 'Error';

const resultEnumBody = (source: string): string => {
  const start = source.indexOf('class Result(_cyb_FastEnum):');
  const end = source.indexOf('\nclass ', start + 1);
  if (start === -1 || end === -1) throw new Error('Result enum not found');
  return source.slice(start, end);
};

/** Reads a Python string literal (single or double quoted, with escapes). */
const pythonString = (literal: string): string =>
  literal.slice(1, -1).replace(/\\(.)/g, (_match, char: string) => (char === 'n' ? '\n' : char));

const parseDriverMembers = (body: string): readonly (readonly [string, string])[] =>
  [...body.matchAll(/^ {4}(\w+) = \(cydriver\.cudaError_enum\.\w+, (.*)\)$/gm)].map(
    ([, name = '', literal = '']) => [name, pythonString(literal)] as const,
  );

const parseNvrtcMembers = (body: string): readonly (readonly [string, string])[] =>
  [...body.matchAll(/^ {4}(\w+) = NVRTC_\w+$/gm)].map(([, name = '']) => [name, ''] as const);

/**
 * Joins one library's `_v2` source (codes, names, descriptions) and checks it against
 * the public enum in `publicSource`. Throws if anything doesn't line up.
 */
export const extractEntries = (
  library: Library,
  source: string,
  publicSource: string,
): readonly Entry[] => {
  const factoryStart = source.indexOf(`cdef object ${library.factory}(int status):`);
  if (factoryStart === -1) throw new Error(`${library.source}: ${library.factory} not found`);
  const factory = source.slice(factoryStart, source.indexOf('\n\n', factoryStart));
  const codes = [...factory.matchAll(/status == (\d+):\n\s+return (\w+)\(pystatus\)/g)].map(
    ([, code = '', cls = '']) => [Number(code), cls] as const,
  );
  const members = library.parseMembers(resultEnumBody(source));
  const byClass = new Map(members.map(([name, text]) => [className(name), { name, text }]));
  const success = members.find(([name]) => name === 'SUCCESS');
  if (codes.length === 0 || success === undefined) {
    throw new Error(`${library.source}: no codes or no SUCCESS member`);
  }
  const entries: Entry[] = [
    { code: 0, name: `${library.prefix}SUCCESS`, description: success[1] },
    ...codes.map(([code, cls]) => {
      const member = byClass.get(cls);
      if (member === undefined) throw new Error(`${library.source}: no enum member for ${cls}`);
      return { code, name: `${library.prefix}${member.name}`, description: member.text };
    }),
  ];
  if (entries.length !== members.length) {
    throw new Error(
      `${library.source}: ${String(members.length)} members but ${String(entries.length)} codes`,
    );
  }
  checkAgainstPublicEnum(publicSource, library, entries);
  return entries;
};

/**
 * Completeness check: the joined names must equal the members of the public
 * enum (`class CUresult` / `class nvrtcResult`) in the non-_v2 bindings.
 */
const checkAgainstPublicEnum = (
  source: string,
  library: Library,
  entries: readonly Entry[],
): void => {
  const start = source.indexOf(`class ${library.cType}(_FastEnum):`);
  const end = source.indexOf('\nclass ', start + 1);
  if (start === -1) throw new Error(`${library.publicSource}: class ${library.cType} not found`);
  const names = [
    ...source.slice(start, end).matchAll(new RegExp(`^ {4}(${library.prefix}\\w+) = `, 'gm')),
  ].map(([, name = '']) => name);
  const generated = entries.map(({ name }) => name);
  const missing = names.filter((name) => !generated.includes(name));
  const extra = generated.filter((name) => !names.includes(name));
  if (missing.length > 0 || extra.length > 0) {
    throw new Error(
      `${library.cType} mismatch: missing ${missing.join(', ')}; extra ${extra.join(', ')}`,
    );
  }
};

export const render = (library: Library, entries: readonly Entry[], commit: string): string => {
  const rows = entries.map(
    ({ code, name, description }) =>
      // JSON string literals are valid TypeScript; `pnpm format` normalizes the quotes.
      `  { code: ${String(code)}, name: ${JSON.stringify(name)}, description: ${JSON.stringify(description)} },`,
  );
  return [
    '// GENERATED FILE: do not edit. Regenerate with',
    '// `node scripts/generate-cuda-result-tables.ts <cuda-python clone>` (WBS 3.4).',
    `// Source: NVIDIA/cuda-python commit ${commit}, ${library.source}`,
    `// (\`${library.factory}\` for the codes, the \`Result\` enum for names and descriptions).`,
    '',
    `/** Every \`${library.cType}\` value: numeric code, C enumerator name and NVIDIA's description (empty when the source has none). */`,
    `export const ${library.constant} = Object.freeze([`,
    ...rows,
    '] as const);',
    '',
  ].join('\n');
};

export const LIBRARIES: readonly Library[] = [
  {
    source: 'cuda_bindings_13/cuda/bindings/_v2/driver.pyx',
    publicSource: 'cuda_bindings_13/cuda/bindings/driver.pyx',
    factory: '_driver_error_factory',
    prefix: 'CUDA_',
    output: 'packages/cuda-bindings/src/errors/cu-result.generated.ts',
    constant: 'CU_RESULT_ENTRIES',
    cType: 'CUresult',
    parseMembers: parseDriverMembers,
  },
  {
    source: 'cuda_bindings_13/cuda/bindings/_v2/nvrtc.pyx',
    publicSource: 'cuda_bindings_13/cuda/bindings/nvrtc.pyx',
    factory: '_nvrtc_error_factory',
    prefix: 'NVRTC_',
    output: 'packages/cuda-bindings/src/errors/nvrtc-result.generated.ts',
    constant: 'NVRTC_RESULT_ENTRIES',
    cType: 'nvrtcResult',
    parseMembers: parseNvrtcMembers,
  },
];
