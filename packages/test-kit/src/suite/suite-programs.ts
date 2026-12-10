import { type KernelLanguage, Program } from '@cuda-typescript/core';

const MSL_PRELUDE = '#include <metal_stdlib>\nusing namespace metal;\n';

/** CUDA C++ and MSL source of each suite kernel. Each pair computes the same thing. */
const SOURCES = {
  vectorAdd: {
    cuda: `extern "C" __global__ void vectorAdd(const float* a, const float* b, float* c, unsigned int n) {
  unsigned int i = blockIdx.x * blockDim.x + threadIdx.x;
  if (i < n) c[i] = a[i] + b[i];
}`,
    metal: `${MSL_PRELUDE}kernel void vectorAdd(device const float* a [[buffer(0)]],
                      device const float* b [[buffer(1)]],
                      device float* c [[buffer(2)]],
                      constant uint& n [[buffer(3)]],
                      uint i [[thread_position_in_grid]]) {
  if (i < n) c[i] = a[i] + b[i];
}`,
  },
  affine: {
    cuda: `extern "C" __global__ void affine(unsigned int* x, unsigned int a, unsigned int b) {
  if (blockIdx.x == 0 && threadIdx.x == 0) x[0] = x[0] * a + b;
}`,
    metal: `${MSL_PRELUDE}kernel void affine(device uint* x [[buffer(0)]],
                   constant uint& a [[buffer(1)]],
                   constant uint& b [[buffer(2)]],
                   uint i [[thread_position_in_grid]]) {
  if (i == 0) x[0] = x[0] * a + b;
}`,
  },
  spin: {
    cuda: `extern "C" __global__ void spin(unsigned int* x, unsigned int n) {
  if (blockIdx.x != 0 || threadIdx.x != 0) return;
  unsigned int v = x[0];
  for (unsigned int k = 0; k < n; ++k) v = v * 1664525u + 1013904223u;
  x[0] = v;
}`,
    metal: `${MSL_PRELUDE}kernel void spin(device uint* x [[buffer(0)]],
                 constant uint& n [[buffer(1)]],
                 uint i [[thread_position_in_grid]]) {
  if (i != 0) return;
  uint v = x[0];
  for (uint k = 0; k < n; k++) v = v * 1664525u + 1013904223u;
  x[0] = v;
}`,
  },
  echoScalars: {
    cuda: `extern "C" __global__ void echoScalars(unsigned int* out, int a, unsigned int b, float c,
                                       unsigned long long d) {
  if (blockIdx.x != 0 || threadIdx.x != 0) return;
  out[0] = (unsigned int)a;
  out[1] = b;
  out[2] = __float_as_uint(c);
  out[3] = (unsigned int)(d & 0xffffffffull);
  out[4] = (unsigned int)(d >> 32);
}`,
    metal: `${MSL_PRELUDE}kernel void echoScalars(device uint* out [[buffer(0)]],
                        constant int& a [[buffer(1)]],
                        constant uint& b [[buffer(2)]],
                        constant float& c [[buffer(3)]],
                        constant ulong& d [[buffer(4)]],
                        uint i [[thread_position_in_grid]]) {
  if (i != 0) return;
  out[0] = as_type<uint>(a);
  out[1] = b;
  out[2] = as_type<uint>(c);
  out[3] = uint(d & 0xffffffffull);
  out[4] = uint(d >> 32);
}`,
  },
} as const;

const program = (entryPoint: keyof typeof SOURCES): Program =>
  new Program(SOURCES[entryPoint], { entryPoint });

/**
 * The programs of the shared backend suite, with CUDA C++ and MSL source. The fake
 * backend runs the same kernels as built-ins.
 *
 * | Program             | Parameters                         | Computes                                              |
 * | ------------------- | ---------------------------------- | ----------------------------------------------------- |
 * | `vectorAdd`         | `f32* a, f32* b, f32* c, u32 n`    | `c[i] = a[i] + b[i]` for `i < n`                      |
 * | `affine`            | `u32* x, u32 a, u32 b`             | `x[0] = x[0] * a + b` (one thread; `affineU32`)       |
 * | `spin`              | `u32* x, u32 n`                    | `n` LCG steps on `x[0]` (one thread; `spinU32`): slow |
 * | `echoScalars`       | `u32* out, i32, u32, f32, u64`     | the bits of each scalar into `out[0..4]`              |
 * | `broken`            | -                                  | doesn't compile                                       |
 * | `missingEntryPoint` | -                                  | valid source without its entry point                  |
 */
export const SUITE_PROGRAMS = Object.freeze({
  vectorAdd: program('vectorAdd'),
  affine: program('affine'),
  spin: program('spin'),
  echoScalars: program('echoScalars'),
  broken: new Program(
    { cuda: 'extern "C" __global__ void broken( {', metal: 'kernel void broken( {' },
    { entryPoint: 'broken' },
  ),
  missingEntryPoint: new Program(SOURCES.affine, { entryPoint: 'notInTheSource' }),
});

/** The `affine` program with source only in the language other than `language`. */
export const affineWithout = (language: KernelLanguage): Program =>
  new Program(
    language === 'msl' ? { cuda: SOURCES.affine.cuda } : { metal: SOURCES.affine.metal },
    { entryPoint: 'affine' },
  );
