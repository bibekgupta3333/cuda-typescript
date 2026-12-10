import { PACKAGE_NAME as CORE } from '@cuda-typescript/core';
import { describe, expect, it } from 'vitest';

import { PACKAGE_NAME } from '../src/index.js';

// Smoke test for WBS 1.12: the test-kit runs as a Vitest project and resolves core from source.
describe('test-kit wiring', () => {
  it('exports its package name', () => {
    expect(PACKAGE_NAME).toBe('@cuda-typescript/test-kit');
  });

  it('resolves @cuda-typescript/core through the workspace', () => {
    expect(CORE).toBe('@cuda-typescript/core');
  });
});
