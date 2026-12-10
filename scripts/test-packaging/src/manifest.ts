/** The `package.json` fields the packaging tests read. */
export interface Manifest {
  readonly name: string;
  readonly version: string;
  readonly private?: boolean;
  readonly exports?: unknown;
  readonly dependencies?: Readonly<Record<string, string>>;
  readonly optionalDependencies?: Readonly<Record<string, string>>;
  readonly peerDependencies?: Readonly<Record<string, string>>;
}

/** A packed tarball of one workspace package. */
export interface PackedPackage {
  readonly name: string;
  readonly version: string;
  /** Absolute path of the `.tgz` file. */
  readonly tarball: string;
}

/** The part of an npm `package-lock.json` (v3) the tests read. */
export interface Lockfile {
  readonly packages: Readonly<Record<string, { readonly resolved?: string }>>;
}

/** Points workspace tooling at `src/`; `src/` is not shipped, so consumers never resolve it. */
export const SOURCE_CONDITION = '@cuda-typescript/source';

const DEPENDENCY_FIELDS = ['dependencies', 'optionalDependencies', 'peerDependencies'] as const;
const NODE_MODULES = 'node_modules/';

/**
 * Every file target in an `exports` value, except the dev-only source condition.
 * Remove that exemption once WBS 10.17 strips the condition from published manifests.
 */
export const exportTargets = (exports: unknown): readonly string[] => {
  if (typeof exports === 'string') return [exports];
  if (exports === null || typeof exports !== 'object') return [];
  return Object.entries(exports).flatMap(([key, value]) =>
    key === SOURCE_CONDITION ? [] : exportTargets(value),
  );
};

/**
 * Bare specifiers for every importable entry point: `.` → `name`, `./x` →
 * `name/x`. Pattern subpaths (`./*`) and `./package.json` are skipped. A manifest
 * without a subpath map (no `exports`, a string, or conditions only) has one
 * entry point, the package name.
 */
export const entrySpecifiers = (manifest: Manifest): readonly string[] => {
  const { exports, name } = manifest;
  const keys = exports !== null && typeof exports === 'object' ? Object.keys(exports) : [];
  if (!keys.some((key) => key.startsWith('.'))) return [name];
  return keys
    .filter((subpath) => !subpath.includes('*') && subpath !== './package.json')
    .map((subpath) => (subpath === '.' ? name : `${name}${subpath.slice(1)}`));
};

/**
 * Problems with dependency specifiers in a packed manifest: a `workspace:`
 * specifier pnpm did not rewrite, or an internal dependency that does not match
 * the version that was packed (pnpm writes `x`, `^x` or `~x` for
 * `workspace:*`, `workspace:^` and `workspace:~`).
 */
export const internalDependencyProblems = (
  manifest: Manifest,
  packedVersions: ReadonlyMap<string, string>,
): readonly string[] =>
  DEPENDENCY_FIELDS.flatMap((field) =>
    Object.entries(manifest[field] ?? {}).flatMap(([dep, spec]) => {
      if (spec.startsWith('workspace:'))
        return [`${field}.${dep} is still "${spec}" in the tarball`];
      const packed = packedVersions.get(dep);
      if (packed !== undefined && ![packed, `^${packed}`, `~${packed}`].includes(spec)) {
        return [`${field}.${dep} is "${spec}" but the packed version is ${packed}`];
      }
      return [];
    }),
  );

/** Lockfile entries of internal packages that were not installed from a local tarball. */
export const registryInstalls = (
  lock: Lockfile,
  internal: ReadonlySet<string>,
): readonly string[] =>
  Object.entries(lock.packages)
    .filter(([path]) => {
      const at = path.lastIndexOf(NODE_MODULES);
      return at >= 0 && internal.has(path.slice(at + NODE_MODULES.length));
    })
    .filter(([, entry]) => entry.resolved?.startsWith('file:') !== true)
    .map(
      ([path, entry]) =>
        `${path} came from ${entry.resolved ?? 'an unknown source'}, not a tarball`,
    );

/** An npm `file:` specifier for a tarball, with forward slashes on every OS. */
export const fileSpecifier = (tarball: string): string => `file:${tarball.replaceAll('\\', '/')}`;

/**
 * `package.json` of a consumer project that depends only on `target`. Every
 * internal package is overridden to its tarball, because those versions are not
 * on the registry.
 */
export const consumerManifest = (target: string, packed: readonly PackedPackage[]): object => {
  const overrides = Object.fromEntries(packed.map((pkg) => [pkg.name, fileSpecifier(pkg.tarball)]));
  const spec = overrides[target];
  if (spec === undefined) throw new Error(`${target} was not packed`);
  return {
    name: 'packaging-consumer',
    private: true,
    type: 'module',
    dependencies: { [target]: spec },
    overrides,
  };
};
