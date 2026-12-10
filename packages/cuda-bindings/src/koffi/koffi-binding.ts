import { BackendUnavailableError } from '@cuda-typescript/core';

import { symbolOf } from '../driver/driver-declarations.js';

/** The part of the koffi module that declares types. */
export interface KoffiTypeRegistry {
  alias(name: string, type: string): unknown;
  opaque(name: string): unknown;
  pointer(name: string, type: unknown): unknown;
  proto(definition: string): unknown;
}

/** A library loaded by `koffi.load`. */
export interface KoffiLibrary {
  func(signature: string): unknown;
}

/** Named types a declaration table uses, declared with koffi before any function. */
export interface KoffiTypeTable {
  /** Name → existing koffi type (`koffi.alias`). */
  readonly aliases: Readonly<Record<string, string>>;
  /** Handle name → opaque struct name (`koffi.pointer(name, koffi.opaque(struct))`). */
  readonly handles: Readonly<Record<string, string>>;
  /** Callback prototypes (`koffi.proto`). */
  readonly prototypes?: readonly string[];
}

/** koffi keeps one global type namespace per module instance; declare each table into each once. */
const declared = new WeakMap<KoffiTypeRegistry, WeakSet<KoffiTypeTable>>();

/**
 * Declares a type table in a koffi instance. Idempotent per (instance, table), because
 * re-declaring a koffi type name throws.
 */
export const declareTypes = (koffi: KoffiTypeRegistry, table: KoffiTypeTable): void => {
  const tables = declared.get(koffi) ?? new WeakSet<KoffiTypeTable>();
  if (tables.has(table)) return;
  for (const [name, type] of Object.entries(table.aliases)) koffi.alias(name, type);
  for (const [name, struct] of Object.entries(table.handles)) {
    koffi.pointer(name, koffi.opaque(struct));
  }
  for (const prototype of table.prototypes ?? []) koffi.proto(prototype);
  tables.add(table);
  declared.set(koffi, tables);
};

/** How {@link bindTable} binds one library. */
export interface BindTableOptions<Declaration> {
  /** The error message when the library lacks `symbol`. */
  readonly missingSymbol: (symbol: string) => string;
  /** Turns koffi's function into the bound method. Default: the function itself. */
  readonly wrap?: (fn: unknown, declaration: Declaration) => unknown;
}

/**
 * Binds every entry of a declaration table (method → koffi signature) in a loaded
 * library and returns the frozen method table, which the caller casts to its API
 * interface. Call {@link declareTypes} first.
 *
 * @throws {BackendUnavailableError} naming the first symbol the library lacks; `cause`
 *   is koffi's error, unchanged.
 */
export const bindTable = <Declaration extends { readonly signature: string }>(
  library: KoffiLibrary,
  declarations: Readonly<Record<string, Declaration>>,
  options: BindTableOptions<Declaration>,
): Readonly<Record<string, unknown>> => {
  const wrap = options.wrap ?? ((fn: unknown) => fn);
  const bound = Object.entries(declarations).map(([method, declaration]) => {
    let fn: unknown;
    try {
      fn = library.func(declaration.signature);
    } catch (cause) {
      const symbol = symbolOf(declaration);
      throw new BackendUnavailableError(options.missingSymbol(symbol), { api: symbol, cause });
    }
    return [method, wrap(fn, declaration)] as const;
  });
  return Object.freeze(Object.fromEntries(bound));
};
