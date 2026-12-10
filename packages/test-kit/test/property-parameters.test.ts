import fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { assertProperty, PROPERTY_ENV, propertyParameters } from '../src/index.js';

describe('propertyParameters', () => {
  it('returns nothing when no variable is set or a variable is empty', () => {
    expect(propertyParameters({})).toEqual({});
    expect(propertyParameters({ FC_SEED: '', FC_PATH: ' ', FC_NUM_RUNS: '' })).toEqual({});
  });

  it('reads the seed, path and number of runs', () => {
    const params = propertyParameters({
      FC_SEED: ' -538203562 ',
      FC_PATH: '1:0:7',
      FC_NUM_RUNS: '500',
    });
    expect(params).toEqual({ seed: -538203562, path: '1:0:7', numRuns: 500 });
    expect(Object.isFrozen(params)).toBe(true);
  });

  it('names its variables', () => {
    expect(PROPERTY_ENV).toEqual({ seed: 'FC_SEED', path: 'FC_PATH', numRuns: 'FC_NUM_RUNS' });
  });

  it.each([
    [{ FC_SEED: 'abc' }, 'FC_SEED must be an integer from -2147483648 to 2147483647, got "abc"'],
    [{ FC_SEED: '1.5' }, 'FC_SEED must be an integer'],
    [{ FC_SEED: '2147483648' }, 'FC_SEED must be an integer'],
    [{ FC_SEED: '1e3' }, 'FC_SEED must be an integer'],
    [{ FC_NUM_RUNS: '0' }, 'FC_NUM_RUNS must be an integer from 1'],
    [{ FC_NUM_RUNS: '-5' }, 'FC_NUM_RUNS must be an integer from 1'],
    [{ FC_SEED: '1', FC_PATH: 'a:b' }, 'FC_PATH must look like "3:0:1", got "a:b"'],
    [{ FC_SEED: '1', FC_PATH: '1::2' }, 'FC_PATH must look like'],
    [{ FC_PATH: '1:2' }, 'FC_PATH replays a case of one seed; set FC_SEED too'],
  ])('rejects %j', (env, message) => {
    expect(() => propertyParameters(env)).toThrow(message);
  });
});

describe('assertProperty', () => {
  // Isolate from replay variables set for another test run.
  beforeEach(() => {
    Object.values(PROPERTY_ENV).forEach((name) => vi.stubEnv(name, ''));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  /** Fails for values of 1000 and above, so the shrunk counterexample is 1000. */
  const failing = (): fc.IProperty<[number]> => fc.property(fc.integer(), (x) => x < 1000);

  const failureOf = (run: () => void): string => {
    try {
      run();
    } catch (error) {
      return (error as Error).message;
    }
    throw new Error('expected the property to fail');
  };

  it('passes a holding property', () => {
    expect(() => {
      assertProperty(fc.property(fc.integer(), (x) => Number.isInteger(x)));
    }).not.toThrow();
  });

  it('logs the seed and path of a failure, and FC_SEED with FC_PATH replays it', () => {
    const message = failureOf(() => {
      assertProperty(failing());
    });
    const match = /seed: (-?\d+), path: "([\d:]+)"/.exec(message);
    expect(match).not.toBeNull();
    const [, seed = '', path = ''] = match ?? [];
    expect(message).toContain('Counterexample: [1000]');

    vi.stubEnv('FC_SEED', seed);
    vi.stubEnv('FC_PATH', path);
    const replay = failureOf(() => {
      assertProperty(failing());
    });
    expect(replay).toContain('Counterexample: [1000]');
    expect(replay).toContain(`seed: ${seed}`);
    expect(replay).toMatch(/Property failed after 1 tests/);
  });

  it('lets the environment override the parameters given in code', () => {
    vi.stubEnv('FC_SEED', '42');
    const message = failureOf(() => {
      assertProperty(failing(), { seed: 7 });
    });
    expect(message).toContain('seed: 42');
  });

  it('fails loudly on a malformed variable instead of running with a random seed', () => {
    vi.stubEnv('FC_SEED', 'not-a-seed');
    expect(() => {
      assertProperty(fc.property(fc.integer(), () => true));
    }).toThrow('FC_SEED must be an integer');
  });
});
