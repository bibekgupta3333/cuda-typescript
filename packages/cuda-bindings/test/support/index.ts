/**
 * Test-only export `@cuda-typescript/cuda-bindings/testing` (ADR 0010): the CUDA fakes
 * for fault injection (WBS 10.5b). The export has only the `@cuda-typescript/source`
 * condition and `test/` isn't published, so it resolves inside this workspace only.
 */
export {
  type CudaResourceKind,
  FAKE_CUDA_DEVICE,
  type FakeCudaDevice,
  FakeCudaDriver,
} from './fake-cuda-driver.js';
