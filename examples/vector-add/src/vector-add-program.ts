import { Program } from '@cuda-typescript/core';

/**
 * `c[i] = a[i] + b[i]` for `i < n`. The launch rounds the thread count up to whole
 * blocks, so the kernel checks the bound itself.
 *
 * Arguments bind by position: `a`, `b`, `c` and then the scalar `n`. In MSL every
 * argument, the scalar too, takes the next `[[buffer(i)]]` slot. WBS 5.3 adds the
 * CUDA C++ source with the same entry point and parameter order.
 */
export const VECTOR_ADD = new Program(
  {
    metal: `#include <metal_stdlib>
using namespace metal;

kernel void vectorAdd(device const float* a [[buffer(0)]],
                      device const float* b [[buffer(1)]],
                      device float* c [[buffer(2)]],
                      constant uint& n [[buffer(3)]],
                      uint i [[thread_position_in_grid]]) {
  if (i < n) c[i] = a[i] + b[i];
}
`,
  },
  { entryPoint: 'vectorAdd' },
);
