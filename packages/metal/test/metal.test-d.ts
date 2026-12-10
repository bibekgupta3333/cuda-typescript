import { describe, expectTypeOf, it } from 'vitest';

import type { Availability, Backend, GpuError } from '@cuda-typescript/core';

import {
  type CompletionRecord,
  MetalBackend,
  type MetalBackendOptions,
  type MetalError,
  type MetalNative,
} from '../src/index.js';

describe('public types', () => {
  it('MetalBackend is a core Backend named metal that compiles MSL', () => {
    expectTypeOf<MetalBackend>().toExtend<Backend>();
    expectTypeOf<MetalBackend['name']>().toEqualTypeOf<'metal'>();
    expectTypeOf<MetalBackend['kernelLanguage']>().toEqualTypeOf<'msl'>();
    expectTypeOf<MetalBackend['isAvailable']>().returns.toEqualTypeOf<Promise<Availability>>();
  });

  it('accepts an injected native module and platform, both optional', () => {
    expectTypeOf<MetalBackendOptions>().toEqualTypeOf<{
      readonly loadNative?: () => MetalNative;
      readonly platform?: NodeJS.Platform;
    }>();
    // @ts-expect-error -- the loader must return the native interface
    new MetalBackend({ loadNative: () => ({}) });
  });

  it('CompletionRecord is plain, read-only data (the native struct)', () => {
    expectTypeOf<CompletionRecord>().toEqualTypeOf<{
      readonly id: number;
      readonly status: number;
      readonly errorCode: number;
      readonly errorDomain: string;
      readonly errorMessage: string;
      readonly gpuStartTime: number;
      readonly gpuEndTime: number;
    }>();
  });

  it('MetalError is a GpuError with an optional domain', () => {
    expectTypeOf<MetalError>().toExtend<GpuError>();
    expectTypeOf<MetalError['domain']>().toEqualTypeOf<string | undefined>();
  });
});
