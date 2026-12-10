import { describe, expect, it } from 'vitest';

import { messageOf, UNPRINTABLE } from '../src/internal/message-of.js';

const revokedProxy = (): object => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  return proxy;
};

describe('messageOf', () => {
  it('returns the message of an Error', () => {
    expect(messageOf(new RangeError('bad ordinal'))).toBe('bad ordinal');
  });

  it.each([
    ['a string', 'boom', 'boom'],
    ['a number', 42, '42'],
    ['undefined', undefined, 'undefined'],
    ['null', null, 'null'],
    ['a plain object', { code: 1 }, '[object Object]'],
  ])('stringifies %s', (_label, value, expected) => {
    expect(messageOf(value)).toBe(expected);
  });

  it('falls back to Object.prototype.toString when String() throws', () => {
    const value = {
      toString(): string {
        throw new Error('toString failed');
      },
    };
    expect(messageOf(value)).toBe('[object Object]');
  });

  it('falls back when an Error subclass has a throwing message getter', () => {
    class Unreadable extends Error {
      public override get message(): string {
        throw new Error('message failed');
      }
    }
    // String(error) reads `message` too, so this lands on Object.prototype.toString.
    expect(messageOf(new Unreadable())).toBe('[object Error]');
  });

  it('returns the last resort for a revoked Proxy', () => {
    // instanceof, String() and Object.prototype.toString all throw a TypeError on it.
    expect(messageOf(revokedProxy())).toBe(UNPRINTABLE);
  });

  it('returns the last resort when Symbol.toStringTag throws as well', () => {
    const value = {
      toString(): string {
        throw new Error('toString failed');
      },
      get [Symbol.toStringTag](): string {
        throw new Error('toStringTag failed');
      },
    };
    expect(messageOf(value)).toBe(UNPRINTABLE);
  });
});
