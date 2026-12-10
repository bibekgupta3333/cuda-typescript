import { afterEach, describe, expect, it, vi } from 'vitest';

import { LaunchError } from '@cuda-typescript/core';

import { packScalar } from '../src/launch/pack-scalar.js';
import { CompletionDispatcher } from '../src/runtime/completion-dispatcher.js';
import { bytesOf, COPY_CHUNK_BYTES, copyInChunks } from '../src/runtime/host-copy.js';
import { RetainedHandle } from '../src/runtime/retained-handle.js';
import { streamIdle } from '../src/runtime/stream-registry.js';
import type { CompletionRecord } from '../src/index.js';
import { flush } from './support/setup.js';

const record = (id: number): CompletionRecord => ({
  id,
  status: 4,
  errorCode: 0,
  errorDomain: '',
  errorMessage: '',
  gpuStartTime: 0,
  gpuEndTime: 0,
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('packScalar', () => {
  it.each([
    [{ type: 'i32', value: -2 } as const, [0xfe, 0xff, 0xff, 0xff]],
    [{ type: 'u32', value: 0x01020304 } as const, [4, 3, 2, 1]],
    [{ type: 'f32', value: 1 } as const, [0, 0, 0x80, 0x3f]],
    [{ type: 'u64', value: 0x0102030405060708n } as const, [8, 7, 6, 5, 4, 3, 2, 1]],
  ])('packs %o little-endian', (arg, bytes) => {
    expect([...packScalar(arg)]).toEqual(bytes);
  });

  it('rejects f64, which MSL has no type for', () => {
    expect(() => packScalar({ type: 'f64', value: 1 })).toThrow(LaunchError);
  });
});

describe('bytesOf / copyInChunks', () => {
  it('views any ArrayBufferView without copying', () => {
    const floats = new Float32Array(4);
    const bytes = bytesOf(floats.subarray(1, 3), 'src');
    expect(bytes.buffer).toBe(floats.buffer);
    expect([bytes.byteOffset, bytes.byteLength]).toEqual([4, 8]);
  });

  it('rejects values that are not views', () => {
    expect(() => bytesOf([] as unknown as ArrayBufferView, 'src')).toThrow(TypeError);
  });

  it('copies in 1 MiB steps and checks before each step', async () => {
    const steps: [number, number][] = [];
    const before = vi.fn();
    await copyInChunks(
      2 * COPY_CHUNK_BYTES + 5,
      (offset, length) => steps.push([offset, length]),
      before,
    );
    expect(steps).toEqual([
      [0, COPY_CHUNK_BYTES],
      [COPY_CHUNK_BYTES, COPY_CHUNK_BYTES],
      [2 * COPY_CHUNK_BYTES, 5],
    ]);
    expect(before).toHaveBeenCalledTimes(3);
  });

  it('stops when the check throws', async () => {
    const copy = vi.fn();
    let calls = 0;
    const check = (): void => {
      calls += 1;
      if (calls === 2) throw new Error('disposed');
    };
    await expect(copyInChunks(3 * COPY_CHUNK_BYTES, copy, check)).rejects.toThrow('disposed');
    expect(copy).toHaveBeenCalledTimes(1);
  });

  it('does nothing for zero bytes', async () => {
    const copy = vi.fn();
    await copyInChunks(0, copy, copy);
    expect(copy).not.toHaveBeenCalled();
  });
});

describe('RetainedHandle', () => {
  it('releases at once when not held, and only once', () => {
    const release = vi.fn();
    const handle = new RetainedHandle(7, release);
    expect(handle.value).toBe(7);
    handle.release();
    handle.release();
    expect(release).toHaveBeenCalledExactlyOnceWith(7);
    expect(handle.released).toBe(true);
  });

  it('defers the release until the last hold ends', () => {
    const release = vi.fn();
    const handle = new RetainedHandle(7, release);
    handle.hold();
    handle.hold();
    handle.release();
    handle.unhold();
    expect(release).not.toHaveBeenCalled();
    handle.unhold();
    expect(release).toHaveBeenCalledOnce();
  });

  it('does not release when holds end without a release request', () => {
    const release = vi.fn();
    const handle = new RetainedHandle(7, release);
    handle.hold();
    handle.unhold();
    expect(release).not.toHaveBeenCalled();
  });

  it('throws an immediate release failure and never retries it', () => {
    const release = vi.fn(() => {
      throw new Error('native');
    });
    const handle = new RetainedHandle(7, release);
    expect(() => {
      handle.release();
    }).toThrow('native');
    handle.release();
    expect(release).toHaveBeenCalledOnce();
  });

  it('reports a deferred release failure as a warning', () => {
    const warn = vi.spyOn(process, 'emitWarning').mockImplementation(() => undefined);
    const handle = new RetainedHandle(7, () => {
      throw new Error('native');
    });
    handle.hold();
    handle.release();
    handle.unhold();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('native'), {
      type: 'GpuResourceWarning',
    });
  });
});

describe('CompletionDispatcher', () => {
  it('queues records and runs handlers in a later drain, never inside receive', async () => {
    const dispatcher = new CompletionDispatcher({ setKeepAlive: vi.fn() });
    const handled: number[] = [];
    const first = dispatcher.expect((r) => handled.push(r.id));
    const second = dispatcher.expect((r) => handled.push(r.id));
    expect(dispatcher.pending).toBe(2);
    dispatcher.receive(record(second));
    dispatcher.receive(record(first));
    expect(handled).toEqual([]);
    await flush();
    expect(handled).toEqual([second, first]);
    expect(dispatcher.pending).toBe(0);
  });

  it('schedules one drain per batch', () => {
    const schedule = vi.fn();
    const dispatcher = new CompletionDispatcher({ setKeepAlive: vi.fn() }, schedule);
    dispatcher.receive(record(1));
    dispatcher.receive(record(2));
    expect(schedule).toHaveBeenCalledOnce();
  });

  it('warns about, and drops, a record nobody expects', async () => {
    const warn = vi.spyOn(process, 'emitWarning').mockImplementation(() => undefined);
    const dispatcher = new CompletionDispatcher({ setKeepAlive: vi.fn() });
    const id = dispatcher.expect(() => undefined);
    dispatcher.cancel(id);
    dispatcher.receive(record(id));
    await flush();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(`submission ${String(id)}`), {
      type: 'GpuResourceWarning',
    });
  });

  it('keeps the process alive only while at least one wait is pending', async () => {
    const setKeepAlive = vi.fn();
    const dispatcher = new CompletionDispatcher({ setKeepAlive });
    const a = Promise.withResolvers<string>();
    const b = Promise.withResolvers<string>();
    const waitA = dispatcher.keepAliveWhile(a.promise);
    const waitB = dispatcher.keepAliveWhile(b.promise);
    expect(setKeepAlive.mock.calls).toEqual([[true]]);
    a.resolve('a');
    await expect(waitA).resolves.toBe('a');
    expect(setKeepAlive.mock.calls).toEqual([[true]]);
    b.reject(new Error('b'));
    await expect(waitB).rejects.toThrow('b');
    expect(setKeepAlive.mock.calls).toEqual([[true], [false]]);
  });
});

describe('streamIdle', () => {
  it('rejects streams the Metal backend did not create', () => {
    expect(() => streamIdle({} as never)).toThrow(TypeError);
  });
});
