import { check, CU_RESULT, CudaError } from '@cuda-typescript/cuda-bindings';
import { FakeCudaDriver } from '@cuda-typescript/cuda-bindings/testing';
import { describe, expect, it } from 'vitest';

// WBS 10.5b wiring: CudaBackend tests (WBS 3.5+) get the CUDA fake through the
// workspace-only test export (ADR 0010), with no dependency cycle through the test-kit.
describe('fault-injection wiring', () => {
  it('resolves the CUDA fake through @cuda-typescript/cuda-bindings/testing', () => {
    const driver = new FakeCudaDriver();
    driver.faults.failCall('cuInit', 1, CU_RESULT.codeOf('CUDA_ERROR_NO_DEVICE'));
    expect(() => {
      check(driver.cuInit(0), 'cuInit');
    }).toThrow(CudaError);
    expect(driver.faults.injected()).toMatchObject([{ api: 'cuInit', nth: 1, result: 100 }]);
    driver.handles.assertClean();
  });
});
