import { describe, expect, it } from 'vitest';

import { HandleLeakError, HandleLedger } from '../src/index.js';

type Kind = 'stream' | 'event';

const caught = (action: () => void): unknown => {
  try {
    action();
  } catch (error) {
    return error;
  }
  return undefined;
};

describe('HandleLedger', () => {
  it('mints unique, non-NULL handles with one reference', () => {
    const ledger = new HandleLedger<Kind>();
    const a = ledger.mint('stream');
    const b = ledger.mint('event');
    expect(a).not.toBe(b);
    expect(a > 0n && b > 0n).toBe(true);
    expect(ledger.live()).toEqual([
      { kind: 'stream', handle: a, references: 1 },
      { kind: 'event', handle: b, references: 1 },
    ]);
    expect(ledger.live('event')).toEqual([{ kind: 'event', handle: b, references: 1 }]);
  });

  it('honors firstHandle and stride', () => {
    const ledger = new HandleLedger<Kind>({ firstHandle: 0x10n, stride: 0x8n });
    expect([ledger.mint('stream'), ledger.mint('stream')]).toEqual([0x10n, 0x18n]);
  });

  it.each([[{ firstHandle: 0n }], [{ stride: 0n }], [{ firstHandle: -1n }]])(
    'rejects %o',
    (options) => {
      expect(() => new HandleLedger<Kind>(options)).toThrow(RangeError);
    },
  );

  it('counts references and frees on the last release', () => {
    const ledger = new HandleLedger<Kind>();
    const handle = ledger.mint('stream');
    ledger.retain('stream', handle);
    expect(ledger.release('stream', handle)).toBe(true);
    expect(ledger.isLive('stream', handle)).toBe(true);
    expect(ledger.release('stream', handle)).toBe(true);
    expect(ledger.isLive('stream', handle)).toBe(false);
    expect(() => {
      ledger.assertClean();
    }).not.toThrow();
  });

  it('retains a handle it never minted (for example a fixed primary context)', () => {
    const ledger = new HandleLedger<Kind>();
    ledger.retain('stream', 0x42n);
    expect(ledger.live()).toEqual([{ kind: 'stream', handle: 0x42n, references: 1 }]);
  });

  it('records a double release, and a release under the wrong kind', () => {
    const ledger = new HandleLedger<Kind>();
    const handle = ledger.mint('stream');
    expect(ledger.release('event', handle)).toBe(false);
    expect(ledger.release('stream', handle)).toBe(true);
    expect(ledger.release('stream', handle)).toBe(false);
    expect(ledger.invalidReleases).toEqual([
      { kind: 'event', handle },
      { kind: 'stream', handle },
    ]);
  });

  it('assertClean names leaked handles and invalid releases', () => {
    const ledger = new HandleLedger<Kind>({ firstHandle: 0x1000n });
    ledger.mint('stream');
    ledger.release('event', 0x2000n);
    const error = caught(() => {
      ledger.assertClean();
    });
    expect(error).toBeInstanceOf(HandleLeakError);
    expect(error).toMatchObject({
      name: 'HandleLeakError',
      live: [{ kind: 'stream', handle: 0x1000n, references: 1 }],
      invalidReleases: [{ kind: 'event', handle: 0x2000n }],
    });
    expect((error as Error).message).toBe(
      'Native handles not cleaned up; leaked: stream 0x1000 (1 ref); released while not live: event 0x2000',
    );
  });

  it('assertClean reports only the problem that exists', () => {
    const leaking = new HandleLedger<Kind>({ firstHandle: 0x10n });
    leaking.mint('event');
    expect(() => {
      leaking.assertClean();
    }).toThrow('Native handles not cleaned up; leaked: event 0x10 (1 ref)');
    const doubleFree = new HandleLedger<Kind>();
    doubleFree.release('event', 0x20n);
    expect(() => {
      doubleFree.assertClean();
    }).toThrow('Native handles not cleaned up; released while not live: event 0x20');
  });
});
