const GOLDEN_GAMMA = 0x9e37_79b9;

/** One SplitMix32 step: expands a 32-bit seed into well-mixed state words. */
const splitMix32 = (state: number): number => {
  let t = state ^ (state >>> 16);
  t = Math.imul(t, 0x21f0_aaad);
  t ^= t >>> 15;
  t = Math.imul(t, 0x735a_2d97);
  return (t ^ (t >>> 15)) >>> 0;
};

const rotl = (value: number, shift: number): number => (value << shift) | (value >>> (32 - shift));

/**
 * Deterministic pseudo-random generator (xoshiro128**, seeded through SplitMix32).
 *
 * The same seed yields the same sequence on every platform and Node version, so a failing test
 * reproduces from its seed alone. The output sequence is part of the test-kit's contract: tests pin
 * it, and changing the algorithm invalidates every recorded seed. Not for cryptography.
 */
export class SeededRandom {
  /** The seed this generator started from. */
  public readonly seed: number;
  // The four 32-bit state words, held as int32 because only bitwise operators touch them.
  #s0: number;
  #s1: number;
  #s2: number;
  #s3: number;

  /** @throws RangeError if `seed` is not an integer in [0, 2^32). */
  constructor(seed: number) {
    if (!Number.isInteger(seed) || seed < 0 || seed > 0xffff_ffff) {
      throw new RangeError(`seed must be an integer in [0, 2^32), got ${String(seed)}`);
    }
    this.seed = seed;
    const word = (i: number): number => splitMix32((seed + GOLDEN_GAMMA * i) >>> 0) | 0;
    this.#s0 = word(1);
    this.#s1 = word(2);
    this.#s2 = word(3);
    this.#s3 = word(4);
  }

  /** Next uniformly distributed integer in [0, 2^32). */
  public nextUint32(): number {
    const result = Math.imul(rotl(Math.imul(this.#s1, 5), 7), 9) >>> 0;
    const t = this.#s1 << 9;
    this.#s2 ^= this.#s0;
    this.#s3 ^= this.#s1;
    this.#s1 ^= this.#s2;
    this.#s0 ^= this.#s3;
    this.#s2 ^= t;
    this.#s3 = rotl(this.#s3, 11);
    return result;
  }

  /** Next uniformly distributed number in [0, 1), with the full 53 bits of f64 precision. */
  public nextFloat(): number {
    const high = this.nextUint32() >>> 5; // 27 bits
    const low = this.nextUint32() >>> 6; // 26 bits
    return (high * 2 ** 26 + low) / 2 ** 53;
  }
}
