import { PACKAGE_NAME as CORE } from '@cuda-typescript/core';
import { PACKAGE_NAME as CUDA } from '@cuda-typescript/cuda';
import { PACKAGE_NAME as CUDA_BINDINGS } from '@cuda-typescript/cuda-bindings';
import { PACKAGE_NAME as METAL } from '@cuda-typescript/metal';
import { describe, expect, it } from 'vitest';

import { PACKAGE_NAME } from '../src/index.js';

// Smoke test for WBS 1.4: workspace links and the source export condition resolve.
describe('workspace wiring', () => {
  it('resolves every package from source', () => {
    expect([PACKAGE_NAME, CORE, CUDA_BINDINGS, CUDA, METAL]).toEqual([
      'cuda-typescript',
      '@cuda-typescript/core',
      '@cuda-typescript/cuda-bindings',
      '@cuda-typescript/cuda',
      '@cuda-typescript/metal',
    ]);
  });
});
