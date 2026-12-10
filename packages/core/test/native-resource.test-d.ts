// Type-level tests (WBS 10.2) for the lifecycle base (WBS 2.2). Vitest type-checks
// this file without running it; each `@ts-expect-error` must flag real invalid usage.
//
// Disposed handles are not typed `never`. `dispose(): asserts this is never` would
// reject valid code: TypeScript needs an explicit type annotation on every
// inferred local before an assertion call (TS2775), so `const b = device.allocate(n);
// b.dispose();` would not compile, and a second `dispose()` or a `disposed` check
// after it would be errors although both are valid. It also misses aliases and
// `using`. The runtime check (`DisposedError`) stays the guard.
import { describe, expectTypeOf, it } from 'vitest';

import {
  type Buffer,
  type GpuResourceWarning,
  type GpuResourceWarningCode,
  NativeResource,
} from '@cuda-typescript/core';

declare const buffer: Buffer;

describe('NativeResource', () => {
  it('is Disposable with a void, idempotent dispose()', () => {
    expectTypeOf(buffer).toExtend<Disposable>();
    expectTypeOf<Buffer['dispose']>().returns.toBeVoid();
    expectTypeOf<Buffer[typeof Symbol.dispose]>().returns.toBeVoid();
    expectTypeOf(buffer.disposed).toEqualTypeOf<boolean>();
    // A second dispose() and a `disposed` check after it are valid.
    buffer.dispose();
    buffer.dispose();
    expectTypeOf(buffer.disposed).toEqualTypeOf<boolean>();
  });

  it('keeps the lifecycle hooks out of the public API', () => {
    // @ts-expect-error releaseNative is protected: only dispose() calls it
    buffer.releaseNative();
    // @ts-expect-error assertNotDisposed is protected
    buffer.assertNotDisposed();
    // @ts-expect-error `disposed` is read-only
    buffer.disposed = false;
  });

  it('cannot be constructed directly', () => {
    // @ts-expect-error abstract, with a protected constructor
    new NativeResource('Buffer');
  });
});

describe('GpuResourceWarning', () => {
  it('names its cause in a closed set of codes', () => {
    expectTypeOf<GpuResourceWarningCode>().toEqualTypeOf<
      'GPU_RESOURCE_RELEASE_FAILED' | 'GPU_RESOURCE_LEAKED'
    >();
    expectTypeOf<GpuResourceWarning['code']>().toEqualTypeOf<GpuResourceWarningCode>();
    expectTypeOf<GpuResourceWarning>().toExtend<Error>();
  });
});
