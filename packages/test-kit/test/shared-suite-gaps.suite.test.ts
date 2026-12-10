// The suite itself: a backend that ignores WaitOptions fails every wait case (run here
// as expected failures), and an unavailable backend skips the suite with its reason.
import { describeBackendSuite, FakeBackend } from '../src/index.js';

await describeBackendSuite({
  label: 'fake without WaitOptions',
  createBackend: () => new FakeBackend({ honorWaitOptions: false }),
  gaps: { waitOptions: 'a backend that ignores WaitOptions' },
  spinIterations: 2_000_000,
});

await describeBackendSuite({
  label: 'unavailable fake',
  createBackend: () => new FakeBackend({ unavailableReason: 'switched off for this test' }),
});
