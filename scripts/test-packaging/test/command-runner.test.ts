import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { CommandRunner } from '../src/command-runner.ts';

describe('CommandRunner', () => {
  const runner = new CommandRunner();

  it('returns the stdout of a Node process run with the given env', () => {
    const output = runner.node(
      ['-e', 'process.stdout.write(process.env.PACKAGING_PROBE ?? "unset")'],
      tmpdir(),
      {
        ...process.env,
        PACKAGING_PROBE: 'seen',
      },
    );
    expect(output).toBe('seen');
  });

  it('throws with the exit code and output when the process fails', () => {
    expect(() =>
      runner.node(['-e', 'console.error("boom"); process.exit(3)'], tmpdir(), process.env),
    ).toThrow(/exit 3\):\n[\s\S]*boom/);
  });

  it('throws the spawn error when the process cannot start', () => {
    expect(() =>
      runner.node(['-e', '0'], join(tmpdir(), 'no-such-dir-for-packaging-tests'), process.env),
    ).toThrow(/ENOENT/);
  });

  it('runs a package manager on this platform', () => {
    expect(runner.packageManager('npm', ['--version'], tmpdir()).trim()).toMatch(/^\d+\.\d+\.\d+/);
  });

  it('quotes arguments with spaces only where package managers start through a shell', () => {
    const args = ['pack', 'C:\\Users\\Some One\\a.tgz'];
    expect(new CommandRunner(true).shellArgs(args)).toEqual([
      'pack',
      '"C:\\Users\\Some One\\a.tgz"',
    ]);
    expect(new CommandRunner(false).shellArgs(args)).toEqual(args);
  });
});
