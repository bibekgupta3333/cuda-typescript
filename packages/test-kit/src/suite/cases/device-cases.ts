import { Device } from '@cuda-typescript/core';
import { describe, expect, it } from 'vitest';

import { type SuiteContext, thrownBy } from '../suite-context.js';

/** Backend identity, device listing, and `device(n)` out of range. */
export const describeDeviceCases = (ctx: SuiteContext): void => {
  describe('backend and devices', () => {
    it('reports itself available', async () => {
      await expect(ctx.backend.isAvailable()).resolves.toEqual({ available: true });
    });

    it('has a name without whitespace and a known kernel language', () => {
      expect(ctx.backend.name).toMatch(/^\S+$/);
      expect(['cuda-cpp', 'msl']).toContain(ctx.backend.kernelLanguage);
    });

    it('lists at least one device, and device(n) returns the listed instance', () => {
      const devices = ctx.backend.devices();
      expect(devices.length).toBeGreaterThan(0);
      devices.forEach((device, ordinal) => {
        expect(device).toBeInstanceOf(Device);
        expect(ctx.backend.device(ordinal)).toBe(device);
        expect(ctx.backend.devices()[ordinal]).toBe(device);
      });
    });

    it.each([-1, 0.5, Number.NaN, Number.POSITIVE_INFINITY])(
      'device(%s) throws RangeError',
      (ordinal) => {
        expect(() => ctx.backend.device(ordinal)).toThrow(RangeError);
      },
    );

    it('device(devices().length) throws RangeError naming the device count', () => {
      const count = ctx.backend.devices().length;
      const error = thrownBy(() => ctx.backend.device(count));
      expect(error).toBeInstanceOf(RangeError);
      expect((error as RangeError).message).toContain(String(count));
    });
  });
};
