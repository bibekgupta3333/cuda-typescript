// WBS 2.7 acceptance: the fake backend passes the shared backend suite (WBS 2.6) in every PR.
import type { Backend } from '@cuda-typescript/core';

import { describeBackendSuite, FakeBackend } from '../src/index.js';

const asFake = (backend: Backend): FakeBackend => {
  if (!(backend instanceof FakeBackend)) throw new TypeError('not a FakeBackend');
  return backend;
};

await describeBackendSuite({
  label: 'fake',
  createBackend: () => new FakeBackend(),
  faults: { failNextRelease: (backend) => asFake(backend).failNextRelease() },
  // 20 ms of simulated work at the default 100,000 iterations per ms.
  spinIterations: 2_000_000,
});
