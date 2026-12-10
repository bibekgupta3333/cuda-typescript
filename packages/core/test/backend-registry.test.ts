import { describe, expect, it, vi } from 'vitest';

import {
  BACKEND_ENV_VAR,
  BackendRegistry,
  BackendUnavailableError,
  type EnvironmentSource,
} from '@cuda-typescript/core';

import { ProbeBackend, unavailable } from './support/probe-backend.js';

const registryOf = (
  entries: readonly (readonly [backend: ProbeBackend, priority: number])[],
  env: EnvironmentSource = {},
): BackendRegistry => {
  const registry = new BackendRegistry({ env });
  entries.forEach(([backend, priority]) => {
    registry.register(backend, { priority });
  });
  return registry;
};

/** Awaits a rejection and returns it, failing the test if the promise resolves. */
const rejectionOf = async (promise: Promise<unknown>): Promise<unknown> => {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('expected a rejection');
};

describe('BackendRegistry registration', () => {
  it('orders names by priority, highest first, ties in registration order', () => {
    const registry = registryOf([
      [new ProbeBackend('low'), 1],
      [new ProbeBackend('high'), 10],
      [new ProbeBackend('tie-a'), 5],
      [new ProbeBackend('tie-b'), 5],
    ]);
    expect(registry.names()).toEqual(['high', 'tie-a', 'tie-b', 'low']);
  });

  it('returns a registered backend by name without probing it', () => {
    const backend = new ProbeBackend('fake');
    const registry = registryOf([[backend, 0]]);
    expect(registry.get('fake')).toBe(backend);
    expect(registry.get('missing')).toBeUndefined();
    expect(backend.probes).toBe(0);
  });

  it('rejects a duplicate name', () => {
    const registry = registryOf([[new ProbeBackend('fake'), 0]]);
    expect(() => {
      registry.register(new ProbeBackend('fake'), { priority: 1 });
    }).toThrow(new RangeError('Backend "fake" is already registered'));
  });

  it.each(['', ' ', 'two words', ' padded'])('rejects the name %j', (name) => {
    expect(() => {
      new BackendRegistry({ env: {} }).register(new ProbeBackend(name), { priority: 0 });
    }).toThrow(RangeError);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    'rejects the priority %s',
    (priority) => {
      expect(() => {
        new BackendRegistry({ env: {} }).register(new ProbeBackend('fake'), { priority });
      }).toThrow(
        new RangeError(`Backend "fake" priority must be a finite number: ${String(priority)}`),
      );
    },
  );
});

describe('BackendRegistry.select by priority', () => {
  it('selects the highest-priority available backend and probes nothing below it', async () => {
    const low = new ProbeBackend('low');
    const high = new ProbeBackend('high');
    const registry = registryOf([
      [low, 1],
      [high, 2],
    ]);
    await expect(registry.select()).resolves.toBe(high);
    expect(low.probes).toBe(0);
  });

  it('falls back past unavailable backends', async () => {
    const fallback = new ProbeBackend('fallback');
    const registry = registryOf([
      [unavailable('preferred', 'no driver'), 2],
      [fallback, 1],
    ]);
    await expect(registry.select()).resolves.toBe(fallback);
  });

  it('probes each backend at most once, also across concurrent selects', async () => {
    const first = unavailable('first', 'no driver');
    const second = new ProbeBackend('second');
    const registry = registryOf([
      [first, 2],
      [second, 1],
    ]);
    await Promise.all([registry.select(), registry.select()]);
    await registry.select();
    await registry.availability('first');
    expect(first.probes).toBe(1);
    expect(second.probes).toBe(1);
  });

  it('throws BackendUnavailableError with every reason when nothing is usable', async () => {
    const registry = registryOf([
      [unavailable('b', 'no device'), 1],
      [unavailable('a', 'no driver'), 2],
    ]);
    const error = await rejectionOf(registry.select());
    expect(error).toBeInstanceOf(BackendUnavailableError);
    expect(error).toMatchObject({
      message: 'No usable backend (a: no driver; b: no device)',
      reasons: { a: 'no driver', b: 'no device' },
    });
    expect('cause' in (error as Error)).toBe(false);
  });

  it('throws BackendUnavailableError when nothing is registered', async () => {
    const error = await rejectionOf(new BackendRegistry({ env: {} }).select());
    expect(error).toBeInstanceOf(BackendUnavailableError);
    expect(error).toMatchObject({ message: 'No backend is registered', reasons: {} });
  });
});

describe('BackendRegistry probes that throw', () => {
  it('records a rejected isAvailable() as a reason and keeps the error as the cause', async () => {
    const failure = new Error('dlopen failed');
    const registry = registryOf([
      [new ProbeBackend('broken', { rejects: failure }), 2],
      [unavailable('other', 'no device'), 1],
    ]);
    const error = await rejectionOf(registry.select());
    expect(error).toBeInstanceOf(BackendUnavailableError);
    const { reasons, cause } = error as BackendUnavailableError;
    expect(reasons).toEqual({
      broken: 'isAvailable() threw: dlopen failed',
      other: 'no device',
    });
    expect(cause).toBeInstanceOf(AggregateError);
    expect((cause as AggregateError).errors).toEqual([failure]);
  });

  it('records a synchronous throw, even of a non-Error, and still falls back', async () => {
    const fallback = new ProbeBackend('fallback');
    const registry = registryOf([
      [new ProbeBackend('broken', { throws: 'boom' }), 2],
      [fallback, 1],
    ]);
    await expect(registry.select()).resolves.toBe(fallback);
    await expect(registry.availability('broken')).resolves.toEqual({
      available: false,
      reason: 'isAvailable() threw: boom',
    });
  });
  it('records a thrown value that cannot be converted to a string', async () => {
    const registry = registryOf([
      [new ProbeBackend('broken', { throws: Object.create(null) as unknown }), 0],
    ]);
    await expect(registry.availability('broken')).resolves.toEqual({
      available: false,
      reason: 'isAvailable() threw: [object Object]',
    });
    const error = await rejectionOf(registry.select());
    expect(error).toBeInstanceOf(BackendUnavailableError);
  });
});

describe('BackendRegistry probes that return a malformed result', () => {
  const prefix = 'isAvailable() returned an invalid result: ';

  it.each([
    [undefined, 'expected an object, got undefined'],
    [null, 'expected an object, got null'],
    [true, 'expected an object, got boolean'],
    [{}, '`available` is not a boolean'],
    [{ available: 'yes' }, '`available` is not a boolean'],
    [{ available: false }, '`available` is false without a string `reason`'],
    [{ available: false, reason: 42 }, '`available` is false without a string `reason`'],
  ])('records %j as unavailable', async (resolves, problem) => {
    const fallback = new ProbeBackend('fallback');
    const registry = registryOf([
      [new ProbeBackend('buggy', { resolves }), 2],
      [fallback, 1],
    ]);
    await expect(registry.select()).resolves.toBe(fallback);
    await expect(registry.availability('buggy')).resolves.toEqual({
      available: false,
      reason: prefix + problem,
    });
  });

  it('keeps only the Availability fields of a well-formed result', async () => {
    const registry = registryOf([
      [new ProbeBackend('extra', { resolves: { available: true, reason: 'ignored' } }), 1],
      [new ProbeBackend('down', { resolves: { available: false, reason: 'off', x: 1 } }), 0],
    ]);
    await expect(registry.availability('extra')).resolves.toStrictEqual({ available: true });
    await expect(registry.availability('down')).resolves.toStrictEqual({
      available: false,
      reason: 'off',
    });
  });
});

describe('BackendRegistry.availability', () => {
  it('resolves the cached probe result of a registered backend', async () => {
    const registry = registryOf([[unavailable('fake', 'no device'), 0]]);
    await expect(registry.availability('fake')).resolves.toEqual({
      available: false,
      reason: 'no device',
    });
  });

  it('rejects an unknown name with RangeError', async () => {
    const registry = registryOf([[new ProbeBackend('fake'), 0]]);
    await expect(registry.availability('other')).rejects.toThrow(
      new RangeError('Unknown backend "other" (registered: fake)'),
    );
  });
});

describe('BackendRegistry.select by name', () => {
  it('selects the named backend over a higher-priority one', async () => {
    const named = new ProbeBackend('named');
    const registry = registryOf([
      [new ProbeBackend('preferred'), 2],
      [named, 1],
    ]);
    await expect(registry.select({ name: 'named' })).resolves.toBe(named);
  });

  it('does not fall back when the named backend is unavailable', async () => {
    const registry = registryOf([
      [new ProbeBackend('preferred'), 2],
      [unavailable('named', 'no device'), 1],
    ]);
    const error = await rejectionOf(registry.select({ name: 'named' }));
    expect(error).toBeInstanceOf(BackendUnavailableError);
    expect(error).toMatchObject({
      message: 'Backend "named" is unavailable: no device',
      reasons: { named: 'no device' },
    });
  });

  it('keeps the thrown probe error as the cause', async () => {
    const failure = new Error('addon missing');
    const registry = registryOf([[new ProbeBackend('named', { rejects: failure }), 0]]);
    const error = await rejectionOf(registry.select({ name: 'named' }));
    expect(error).toMatchObject({ reasons: { named: 'isAvailable() threw: addon missing' } });
    expect((error as Error).cause).toBe(failure);
  });

  it('rejects an unknown name with RangeError', async () => {
    const registry = new BackendRegistry({ env: {} });
    await expect(registry.select({ name: 'cdua' })).rejects.toThrow(
      new RangeError('Unknown backend "cdua" (registered: none)'),
    );
  });
});

describe(`BackendRegistry.select with ${BACKEND_ENV_VAR}`, () => {
  it('selects the forced backend over priority and an explicit name', async () => {
    const forced = new ProbeBackend('forced');
    const preferred = new ProbeBackend('preferred');
    const registry = registryOf(
      [
        [preferred, 2],
        [forced, 1],
      ],
      { [BACKEND_ENV_VAR]: ' forced ' },
    );
    await expect(registry.select()).resolves.toBe(forced);
    await expect(registry.select({ name: 'preferred' })).resolves.toBe(forced);
    expect(preferred.probes).toBe(0);
  });

  it('does not fall back when the forced backend is unavailable', async () => {
    const registry = registryOf(
      [
        [new ProbeBackend('preferred'), 2],
        [unavailable('forced', 'no device'), 1],
      ],
      { [BACKEND_ENV_VAR]: 'forced' },
    );
    const error = await rejectionOf(registry.select());
    expect(error).toBeInstanceOf(BackendUnavailableError);
    expect(error).toMatchObject({
      message: `${BACKEND_ENV_VAR}=forced is unavailable: no device`,
      reasons: { forced: 'no device' },
    });
  });

  it('rejects an override naming an unregistered backend, without probing', async () => {
    const backend = new ProbeBackend('metal');
    const registry = registryOf([[backend, 0]], { [BACKEND_ENV_VAR]: 'vulkan' });
    const error = await rejectionOf(registry.select());
    expect(error).toBeInstanceOf(BackendUnavailableError);
    expect(error).toMatchObject({
      message: `${BACKEND_ENV_VAR}=vulkan names an unknown backend: not registered (registered: metal)`,
      reasons: { vulkan: 'not registered (registered: metal)' },
    });
    expect(backend.probes).toBe(0);
  });

  it('names the explicit name it ignored when the forced backend fails', async () => {
    const registry = registryOf(
      [
        [new ProbeBackend('preferred'), 2],
        [unavailable('forced', 'no device'), 1],
      ],
      { [BACKEND_ENV_VAR]: 'forced' },
    );
    await expect(registry.select({ name: 'preferred' })).rejects.toMatchObject({
      name: 'BackendUnavailableError',
      message: `${BACKEND_ENV_VAR}=forced is unavailable: no device (the explicit name "preferred" was ignored)`,
    });
    await expect(registry.select({ name: 'forced' })).rejects.toMatchObject({
      name: 'BackendUnavailableError',
      message: `${BACKEND_ENV_VAR}=forced is unavailable: no device`,
    });
  });

  it('names the explicit name it ignored when the override is unknown', async () => {
    const registry = registryOf([[new ProbeBackend('metal'), 0]], {
      [BACKEND_ENV_VAR]: 'vulkan',
    });
    await expect(registry.select({ name: 'metal' })).rejects.toMatchObject({
      name: 'BackendUnavailableError',
      message: `${BACKEND_ENV_VAR}=vulkan names an unknown backend: not registered (registered: metal) (the explicit name "metal" was ignored)`,
    });
  });

  it.each(['', '   '])('ignores a blank override %j', async (value) => {
    const backend = new ProbeBackend('fake');
    const registry = registryOf([[backend, 0]], { [BACKEND_ENV_VAR]: value });
    await expect(registry.select()).resolves.toBe(backend);
  });

  it('reads the environment on every select', async () => {
    const env: Record<string, string | undefined> = {};
    const a = new ProbeBackend('a');
    const b = new ProbeBackend('b');
    const registry = registryOf(
      [
        [a, 2],
        [b, 1],
      ],
      env,
    );
    await expect(registry.select()).resolves.toBe(a);
    env[BACKEND_ENV_VAR] = 'b';
    await expect(registry.select()).resolves.toBe(b);
  });

  it('defaults to process.env', async () => {
    vi.stubEnv(BACKEND_ENV_VAR, 'b');
    try {
      const registry = new BackendRegistry();
      registry.register(new ProbeBackend('a'), { priority: 2 });
      const b = new ProbeBackend('b');
      registry.register(b, { priority: 1 });
      await expect(registry.select()).resolves.toBe(b);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
