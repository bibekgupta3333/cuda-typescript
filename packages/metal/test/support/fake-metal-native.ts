import { FaultPlan, type FaultPoint, HandleLedger } from '@cuda-typescript/test-kit';

import {
  COMMAND_BUFFER_STATUS,
  type CompiledPipeline,
  type CompletionRecord,
  type DeviceLimits,
  type MetalNative,
  NATIVE_ERROR_CODES,
  type NativeHandle,
  type NativeKernelArg,
  type NativeSize,
} from '../../src/index.js';

/** The fields the addon puts on every error it throws. */
export interface NativeErrorFields {
  readonly api: string;
  readonly code: string | number;
  readonly domain?: string;
  readonly message: string;
}

/** An error shaped like the addon's: `Error` plus `api`, `code` and maybe `domain`. */
export const nativeError = (fields: NativeErrorFields): Error =>
  Object.assign(new Error(`${fields.api}: ${fields.message}`), {
    api: fields.api,
    code: fields.code,
    ...(fields.domain === undefined ? {} : { domain: fields.domain }),
  });

/**
 * The codes fault tests inject into every call: each `ERR_METAL_*` code the addon uses
 * without an `NSError`, and a numeric `NSError` code (which comes with a domain).
 */
export const FAULT_CODES: readonly (string | number)[] = Object.freeze([
  ...Object.values(NATIVE_ERROR_CODES),
  7,
]);

/** The domain {@link injectedError} gives numeric (`NSError`) codes. */
export const INJECTED_DOMAIN = 'InjectedErrorDomain';

/** An addon-shaped error for `api` with `code`; numeric codes get {@link INJECTED_DOMAIN}. */
export const injectedError = (api: string, code: string | number): Error =>
  nativeError({
    api,
    code,
    message: 'injected fault',
    ...(typeof code === 'number' ? { domain: INJECTED_DOMAIN } : {}),
  });

/** A call of the addon that a fault can fail. */
export type NativeMethod = {
  [K in keyof MetalNative]-?: MetalNative[K] extends (...args: never[]) => unknown ? K : never;
}[keyof MetalNative];

/**
 * One injected failure. `settle` matters only for `compilePipeline`, the one call that
 * fails in two ways: the addon throws synchronously for a bad argument or handle and
 * rejects when the compile itself fails. Default `reject` there, `throw` elsewhere.
 */
export interface MetalFault {
  readonly error: Error;
  readonly settle?: 'throw' | 'reject';
}

/** One `dispatch` call, as the fake recorded it. */
export interface RecordedDispatch {
  readonly queue: NativeHandle;
  readonly pipeline: NativeHandle;
  readonly args: readonly NativeKernelArg[];
  readonly grid: NativeSize;
  readonly block: NativeSize;
  readonly sharedMemoryBytes: number;
  readonly id: number;
}

/** Options for {@link FakeMetalNative}. */
export interface FakeMetalNativeOptions {
  /** One name per device. Default one device, `Fake GPU`. */
  readonly deviceNames?: readonly string[];
  /**
   * Complete every committed command buffer on its own (in a later macrotask, like
   * Metal), with a successful record. Default false: tests complete them by hand.
   */
  readonly autoComplete?: boolean;
}

type Kind = 'device' | 'queue' | 'buffer' | 'pipeline';

interface NativeObject {
  readonly kind: Kind;
  readonly bytes?: Uint8Array;
  readonly ordinal?: number;
}

/**
 * In-memory stand-in for the Metal addon and the Metal fault-injection harness
 * (WBS 10.5a, ADR 0010). Its handles live in a test-kit {@link HandleLedger}, so
 * {@link FakeMetalNative.liveHandleCount} and `handles.assertClean()` prove there are
 * no leaks, no half-created objects and no double releases. It keeps the addon's
 * handle-kind checks and error shape.
 *
 * - Any call can fail with any addon error ({@link FakeMetalNative.fail}): the next
 *   call, the n-th, or every one. The calls go through a test-kit {@link FaultPlan};
 *   it works with integer statuses, so each injected error is registered under a
 *   fault id that the plan returns as the call's status. A failed call has no effect,
 *   as in the addon.
 * - Committed command buffers stay in flight until the test completes them
 *   ({@link FakeMetalNative.complete}) with any status and `MTLCommandBufferError`
 *   code, through the same callback the addon's completed handler uses; or until it
 *   drops them ({@link FakeMetalNative.drop}), which no completion follows.
 */
export class FakeMetalNative implements MetalNative {
  /** Which calls fail, by fault id. Every call is logged here, in order. */
  public readonly faults = new FaultPlan<NativeMethod>();
  /** Every handle handed out and not yet released. */
  public readonly handles = new HandleLedger<Kind>({ firstHandle: 1n, stride: 1n });
  public readonly keepAliveCalls: boolean[] = [];
  public readonly dispatches: RecordedDispatch[] = [];
  public readonly released: NativeHandle[] = [];
  public compileSource: string | undefined;
  public maxTotalThreadsPerThreadgroup = 1024;
  public staticThreadgroupMemoryLength = 0;
  readonly #deviceNames: readonly string[];
  readonly #autoComplete: boolean;
  readonly #objects = new Map<NativeHandle, NativeObject>();
  readonly #injected = new Map<number, MetalFault>();
  readonly #inFlight: RecordedDispatch[] = [];
  #onComplete: ((record: CompletionRecord) => void) | undefined;

  constructor(options: FakeMetalNativeOptions = {}) {
    this.#deviceNames = options.deviceNames ?? ['Fake GPU'];
    this.#autoComplete = options.autoComplete ?? false;
  }

  /** The methods called so far, in order. */
  public get calls(): readonly NativeMethod[] {
    return this.faults.sequence();
  }

  /** Dispatches committed but not yet completed, oldest first. */
  public get inFlight(): readonly RecordedDispatch[] {
    return this.#inFlight;
  }

  /**
   * Makes call `nth` (counting from 1 over the fake's lifetime; default the next call)
   * of `method` fail with `fault`, or every later call with `'every'`.
   */
  public fail(method: NativeMethod, fault: MetalFault, nth?: number | 'every'): this {
    const id = this.#injected.size + 1;
    this.#injected.set(id, fault);
    if (nth === 'every') this.faults.failEveryCall(method, id);
    else this.faults.failCall(method, nth ?? this.faults.countOf(method) + 1, id);
    return this;
  }

  /** Makes the call at `point` (a `faultPoints` entry of an earlier run) fail with `fault`. */
  public failAt(point: FaultPoint<NativeMethod>, fault: MetalFault): this {
    return this.fail(point.api, fault, point.nth);
  }

  /** Makes the next call of `method` fail with `error` (`compilePipeline` rejects). */
  public failNext(method: NativeMethod, error: Error): this {
    return this.fail(method, { error });
  }

  /**
   * @throws Error if a fault planned for a specific call never fired: the test would
   *   pass without reaching the failure it is about.
   */
  public assertFaultsFired(): void {
    const unfired = this.faults.pending().filter(({ nth }) => nth !== 'every');
    if (unfired.length > 0) {
      const list = unfired.map(({ api, nth }) => `${api} #${String(nth)}`).join(', ');
      throw new Error(`Injected faults never fired: ${list}`);
    }
  }

  /**
   * Completes the oldest in-flight dispatch (or the one with `id`) by posting a record
   * through the completion callback, as the addon's completed handler does.
   */
  public complete(overrides: Partial<CompletionRecord> = {}): void {
    const dispatch = this.#takeInFlight(overrides.id);
    this.post({
      id: dispatch.id,
      status: COMMAND_BUFFER_STATUS.completed,
      errorCode: 0,
      errorDomain: '',
      errorMessage: '',
      gpuStartTime: 1,
      gpuEndTime: 2,
      ...overrides,
    });
  }

  /** Completes every dispatch in flight. */
  public completeAll(): void {
    while (this.#inFlight.length > 0) this.complete();
  }

  /**
   * Removes the oldest in-flight dispatch (or the one with `id`) without posting a
   * completion: a record lost between Metal and JS.
   */
  public drop(id?: number): void {
    this.#takeInFlight(id);
  }

  /** Posts a raw record through the completion callback (fault injection). */
  public post(record: CompletionRecord): void {
    if (this.#onComplete === undefined) throw new Error('init() was not called');
    this.#onComplete(record);
  }

  /** The bytes of a live buffer handle. */
  public bufferBytes(handle: NativeHandle): Uint8Array {
    const bytes = this.#objects.get(handle)?.bytes;
    if (bytes === undefined) throw new Error(`no buffer ${String(handle)}`);
    return bytes;
  }

  public init(onComplete: (record: CompletionRecord) => void): void {
    this.#enter('init', [onComplete]);
    if (this.#onComplete !== undefined) {
      throw nativeError({
        api: 'init',
        code: NATIVE_ERROR_CODES.invalidArgument,
        message: 'already initialized in this environment',
      });
    }
    this.#onComplete = onComplete;
  }

  public setKeepAlive(keepAlive: boolean): void {
    this.#enter('setKeepAlive', [keepAlive]);
    this.keepAliveCalls.push(keepAlive);
  }

  public deviceCount(): number {
    this.#enter('deviceCount', []);
    return this.#deviceNames.length;
  }

  public openDevice(ordinal: number): NativeHandle {
    this.#enter('openDevice', [ordinal]);
    if (ordinal >= this.#deviceNames.length) {
      throw nativeError({
        api: 'MTLCopyAllDevices',
        code: NATIVE_ERROR_CODES.outOfRange,
        message: 'no device',
      });
    }
    return this.#put({ kind: 'device', ordinal });
  }

  public deviceName(device: NativeHandle): string {
    this.#enter('deviceName', [device]);
    const { ordinal = 0 } = this.#get(device, 'device');
    return this.#deviceNames[ordinal] ?? '';
  }

  public deviceLimits(device: NativeHandle): DeviceLimits {
    this.#enter('deviceLimits', [device]);
    this.#get(device, 'device');
    return { maxThreadsPerThreadgroup: [1024, 1024, 1024], maxThreadgroupMemoryLength: 32768 };
  }

  public newCommandQueue(device: NativeHandle, maxCommandBufferCount: number): NativeHandle {
    this.#enter('newCommandQueue', [device, maxCommandBufferCount]);
    this.#get(device, 'device');
    return this.#put({ kind: 'queue' });
  }

  public newBuffer(device: NativeHandle, byteLength: number): NativeHandle {
    this.#enter('newBuffer', [device, byteLength]);
    this.#get(device, 'device');
    return this.#put({ kind: 'buffer', bytes: new Uint8Array(byteLength) });
  }

  public bufferWrite(buffer: NativeHandle, byteOffset: number, src: Uint8Array): void {
    this.#enter('bufferWrite', [buffer, byteOffset, src]);
    this.#bytes(buffer, byteOffset, src.byteLength).set(src);
  }

  public bufferRead(buffer: NativeHandle, byteOffset: number, dst: Uint8Array): void {
    this.#enter('bufferRead', [buffer, byteOffset, dst]);
    dst.set(this.#bytes(buffer, byteOffset, dst.byteLength));
  }

  public compilePipeline(
    device: NativeHandle,
    source: string,
    entryPoint: string,
  ): Promise<CompiledPipeline> {
    // Like the addon: arguments and the device are checked at the call (a failure
    // throws), the compile finishes later (a failure rejects).
    const fault = this.#faultFor('compilePipeline', [device, source, entryPoint]);
    if (fault?.settle === 'throw') throw fault.error;
    this.#get(device, 'device');
    this.compileSource = source;
    return this.#compileLater(fault);
  }

  public dispatch(
    queue: NativeHandle,
    pipeline: NativeHandle,
    args: readonly NativeKernelArg[],
    grid: NativeSize,
    block: NativeSize,
    sharedMemoryBytes: number,
    id: number,
  ): void {
    this.#enter('dispatch', [queue, pipeline, args, grid, block, sharedMemoryBytes, id]);
    this.#get(queue, 'queue');
    this.#get(pipeline, 'pipeline');
    for (const arg of args) if (typeof arg === 'number') this.#get(arg, 'buffer');
    const dispatch = { queue, pipeline, args, grid, block, sharedMemoryBytes, id };
    this.dispatches.push(dispatch);
    this.#inFlight.push(dispatch);
    if (this.#autoComplete) {
      setImmediate(() => {
        if (this.#inFlight.includes(dispatch)) this.complete({ id });
      });
    }
  }

  public release(handle: NativeHandle): void {
    this.#enter('release', [handle]);
    const object = this.#objects.get(handle);
    if (object === undefined || !this.handles.release(object.kind, BigInt(handle))) {
      throw nativeError({
        api: 'release',
        code: NATIVE_ERROR_CODES.invalidHandle,
        message: `unknown handle ${String(handle)}`,
      });
    }
    this.#objects.delete(handle);
    this.released.push(handle);
  }

  public liveHandleCount(): number {
    return this.handles.live().length;
  }

  async #compileLater(fault: MetalFault | undefined): Promise<CompiledPipeline> {
    await Promise.resolve();
    if (fault !== undefined) throw fault.error;
    return {
      handle: this.#put({ kind: 'pipeline' }),
      maxTotalThreadsPerThreadgroup: this.maxTotalThreadsPerThreadgroup,
      threadExecutionWidth: 32,
      staticThreadgroupMemoryLength: this.staticThreadgroupMemoryLength,
    };
  }

  /** Logs the call and throws its injected fault, if any. */
  #enter(method: NativeMethod, args: readonly unknown[]): void {
    const fault = this.#faultFor(method, args);
    if (fault !== undefined) throw fault.error;
  }

  /** Routes the call through the plan; returns the injected fault, if any. */
  #faultFor(method: NativeMethod, args: readonly unknown[]): MetalFault | undefined {
    const status = this.faults.call(method, args, () => this.faults.successCode);
    return this.#injected.get(status);
  }

  #takeInFlight(id: number | undefined): RecordedDispatch {
    const index = id === undefined ? 0 : this.#inFlight.findIndex((entry) => entry.id === id);
    const [dispatch] = index < 0 ? [] : this.#inFlight.splice(index, 1);
    if (dispatch === undefined) throw new Error('no dispatch in flight');
    return dispatch;
  }

  #put(object: NativeObject): NativeHandle {
    const handle = Number(this.handles.mint(object.kind));
    this.#objects.set(handle, object);
    return handle;
  }

  #get(handle: NativeHandle, kind: Kind): NativeObject {
    const object = this.#objects.get(handle);
    if (object?.kind !== kind) {
      throw nativeError({
        api: 'lookup',
        code: NATIVE_ERROR_CODES.invalidHandle,
        message: `no live ${kind} with handle ${String(handle)}`,
      });
    }
    return object;
  }

  #bytes(handle: NativeHandle, byteOffset: number, length: number): Uint8Array {
    this.#get(handle, 'buffer');
    return this.bufferBytes(handle).subarray(byteOffset, byteOffset + length);
  }
}
