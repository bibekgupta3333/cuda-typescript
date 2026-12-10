/**
 * @cuda-typescript/core
 *
 * Backend-agnostic GPU compute API: contracts, backend registry, resource lifecycle, errors.
 *
 * The contracts, lifecycle base and launch helpers are a draft for the walking
 * skeleton (WBS W1) and marked `@experimental`; they are finalized in WBS 2.1.
 */
export const PACKAGE_NAME = '@cuda-typescript/core';

export * from './contracts/index.js';
export * from './errors/index.js';
export * from './launch/index.js';
export * from './lifecycle/index.js';
export * from './registry/index.js';
