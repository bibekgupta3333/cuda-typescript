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

type Kind = 'device' | 'queue' | 'buffer' | 'pipeline';
type Method = keyof MetalNative;

/**
 * In-memory stand-in for the Metal addon. Buffers are byte arrays; dispatched command
 * buffers stay "in flight" until the test completes them with {@link FakeMetalNative.complete},
 * which feeds a completion record through the same callback the addon uses.
 * {@link FakeMetalNative.failNext} makes the next call of a method throw (or reject).
 *
 * The full fault-injection harness is WBS 10.5a; this fake covers the walking skeleton.
 */
export class FakeMetalNative implements MetalNative {
  public readonly keepAliveCalls: boolean[] = [];
  public readonly dispatches: RecordedDispatch[] = [];
  public readonly released: NativeHandle[] = [];
  public readonly calls: Method[] = [];
  public compileSource: string | undefined;
  public maxTotalThreadsPerThreadgroup = 1024;
  public staticThreadgroupMemoryLength = 0;
  readonly #deviceNames: readonly string[];
  readonly #objects = new Map<NativeHandle, { kind: Kind; bytes?: Uint8Array }>();
  readonly #failures = new Map<Method, Error>();
  readonly #inFlight: RecordedDispatch[] = [];
  #onComplete: ((record: CompletionRecord) => void) | undefined;
  #nextHandle = 1;

  constructor(deviceNames: readonly string[] = ['Fake GPU']) {
    this.#deviceNames = deviceNames;
  }

  /** Dispatches committed but not yet completed, oldest first. */
  public get inFlight(): readonly RecordedDispatch[] {
    return this.#inFlight;
  }

  /** Makes the next call of `method` throw `error` (`compilePipeline` rejects instead). */
  public failNext(method: Method, error: Error): void {
    this.#failures.set(method, error);
  }

  /**
   * Completes the oldest in-flight dispatch (or the one with `id`) by posting a record
   * through the completion callback, as the addon's completed handler does.
   */
  public complete(overrides: Partial<CompletionRecord> = {}): void {
    const index =
      overrides.id === undefined ? 0 : this.#inFlight.findIndex(({ id }) => id === overrides.id);
    const [dispatch] = this.#inFlight.splice(index, 1);
    if (dispatch === undefined) throw new Error('no dispatch in flight');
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
    this.#enter('init');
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
    this.#enter('setKeepAlive');
    this.keepAliveCalls.push(keepAlive);
  }

  public deviceCount(): number {
    this.#enter('deviceCount');
    return this.#deviceNames.length;
  }

  public openDevice(ordinal: number): NativeHandle {
    this.#enter('openDevice');
    if (ordinal >= this.#deviceNames.length) {
      throw nativeError({
        api: 'MTLCopyAllDevices',
        code: NATIVE_ERROR_CODES.outOfRange,
        message: 'no device',
      });
    }
    return this.#put('device');
  }

  public deviceName(device: NativeHandle): string {
    this.#enter('deviceName');
    this.#get(device, 'device');
    return this.#deviceNames[0] ?? '';
  }

  public deviceLimits(device: NativeHandle): DeviceLimits {
    this.#enter('deviceLimits');
    this.#get(device, 'device');
    return { maxThreadsPerThreadgroup: [1024, 1024, 1024], maxThreadgroupMemoryLength: 32768 };
  }

  public newCommandQueue(device: NativeHandle): NativeHandle {
    this.#enter('newCommandQueue');
    this.#get(device, 'device');
    return this.#put('queue');
  }

  public newBuffer(device: NativeHandle, byteLength: number): NativeHandle {
    this.#enter('newBuffer');
    this.#get(device, 'device');
    return this.#put('buffer', new Uint8Array(byteLength));
  }

  public bufferWrite(buffer: NativeHandle, byteOffset: number, src: Uint8Array): void {
    this.#enter('bufferWrite');
    this.#bytes(buffer, byteOffset, src.byteLength).set(src);
  }

  public bufferRead(buffer: NativeHandle, byteOffset: number, dst: Uint8Array): void {
    this.#enter('bufferRead');
    dst.set(this.#bytes(buffer, byteOffset, dst.byteLength));
  }

  public async compilePipeline(device: NativeHandle, source: string): Promise<CompiledPipeline> {
    // Like the addon: arguments are resolved at the call, the compile finishes later.
    this.#enter('compilePipeline');
    this.#get(device, 'device');
    this.compileSource = source;
    await Promise.resolve();
    return {
      handle: this.#put('pipeline'),
      maxTotalThreadsPerThreadgroup: this.maxTotalThreadsPerThreadgroup,
      threadExecutionWidth: 32,
      staticThreadgroupMemoryLength: this.staticThreadgroupMemoryLength,
    };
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
    this.#enter('dispatch');
    this.#get(queue, 'queue');
    this.#get(pipeline, 'pipeline');
    for (const arg of args) if (typeof arg === 'number') this.#get(arg, 'buffer');
    const dispatch = { queue, pipeline, args, grid, block, sharedMemoryBytes, id };
    this.dispatches.push(dispatch);
    this.#inFlight.push(dispatch);
  }

  public release(handle: NativeHandle): void {
    this.#enter('release');
    if (!this.#objects.delete(handle)) {
      throw nativeError({
        api: 'release',
        code: NATIVE_ERROR_CODES.invalidHandle,
        message: `unknown handle ${String(handle)}`,
      });
    }
    this.released.push(handle);
  }

  public liveHandleCount(): number {
    return this.#objects.size;
  }

  #enter(method: Method): void {
    this.calls.push(method);
    const failure = this.#failures.get(method);
    if (failure === undefined) return;
    this.#failures.delete(method);
    throw failure;
  }

  #put(kind: Kind, bytes?: Uint8Array): NativeHandle {
    const handle = this.#nextHandle;
    this.#nextHandle += 1;
    this.#objects.set(handle, bytes === undefined ? { kind } : { kind, bytes });
    return handle;
  }

  #get(handle: NativeHandle, kind: Kind): void {
    if (this.#objects.get(handle)?.kind !== kind) {
      throw nativeError({
        api: 'lookup',
        code: NATIVE_ERROR_CODES.invalidHandle,
        message: `no live ${kind} with handle ${String(handle)}`,
      });
    }
  }

  #bytes(handle: NativeHandle, byteOffset: number, length: number): Uint8Array {
    this.#get(handle, 'buffer');
    return this.bufferBytes(handle).subarray(byteOffset, byteOffset + length);
  }
}
