import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  compareCudaVersions,
  decodeCudaVersion,
  encodeCudaVersion,
  formatCudaVersion,
  isCudaVersionAtLeast,
} from '../src/index.js';

describe('decodeCudaVersion', () => {
  it.each([
    [0, 0, 0],
    [10000, 10, 0],
    [11020, 11, 2],
    [11080, 11, 8],
    [12000, 12, 0],
    [12040, 12, 4],
    [12080, 12, 8],
    [12090, 12, 9],
    [13000, 13, 0],
    [13010, 13, 1],
    [13050, 13, 5],
    [12085, 12, 8],
  ])('decodes %i as %i.%i', (encoded, major, minor) => {
    const version = decodeCudaVersion(encoded);
    expect(version).toEqual({ major, minor });
    expect(Object.isFrozen(version)).toBe(true);
  });

  it.each([-1, 12.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53])(
    'rejects %d with RangeError',
    (encoded) => {
      expect(() => decodeCudaVersion(encoded)).toThrow(RangeError);
    },
  );
});

describe('encodeCudaVersion', () => {
  it.each([
    [12, 8, 12080],
    [13, 0, 13000],
    [11, 2, 11020],
  ])('encodes %i.%i as %i', (major, minor, encoded) => {
    expect(encodeCudaVersion({ major, minor })).toBe(encoded);
  });

  it.each([
    [-1, 0],
    [12, -1],
    [12, 100],
    [12.5, 0],
  ])('rejects %d.%d with RangeError', (major, minor) => {
    expect(() => encodeCudaVersion({ major, minor })).toThrow(RangeError);
  });

  it('round-trips through decodeCudaVersion', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 1_000_000 }),
        fc.integer({ min: 0, max: 99 }),
        (major, minor) => {
          expect(decodeCudaVersion(encodeCudaVersion({ major, minor }))).toEqual({ major, minor });
        },
      ),
    );
  });
});

describe('formatCudaVersion', () => {
  it('prints major.minor', () => {
    expect(formatCudaVersion({ major: 12, minor: 8 })).toBe('12.8');
    expect(formatCudaVersion({ major: 13, minor: 0 })).toBe('13.0');
  });
});

describe('compareCudaVersions / isCudaVersionAtLeast', () => {
  it.each([
    [12, 8, 12, 8, 0],
    [12, 8, 12, 9, -1],
    [13, 0, 12, 9, 1],
    [11, 9, 12, 0, -1],
  ])('compares %i.%i with %i.%i', (aMajor, aMinor, bMajor, bMinor, sign) => {
    const a = { major: aMajor, minor: aMinor };
    const b = { major: bMajor, minor: bMinor };
    expect(Math.sign(compareCudaVersions(a, b))).toBe(sign);
    expect(isCudaVersionAtLeast(a, b)).toBe(sign >= 0);
  });

  it('orders versions like their encoded integers', () => {
    const encoded = fc.integer({ min: 0, max: 99_990 }).map((n) => n - (n % 10));
    fc.assert(
      fc.property(encoded, encoded, (a, b) => {
        expect(Math.sign(compareCudaVersions(decodeCudaVersion(a), decodeCudaVersion(b)))).toBe(
          Math.sign(a - b),
        );
      }),
    );
  });
});
