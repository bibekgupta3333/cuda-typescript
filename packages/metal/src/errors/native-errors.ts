import { DeviceLostError, type GpuError } from '@cuda-typescript/core';

import {
  COMMAND_BUFFER_ERROR,
  COMMAND_BUFFER_STATUS,
  type CompletionRecord,
} from '../native/metal-native-api.js';
import { MetalError, type MetalErrorOptions } from './metal-error.js';

/** The NSError domain of command-buffer failures. */
const COMMAND_BUFFER_ERROR_DOMAIN = 'MTLCommandBufferErrorDomain';

/**
 * Codes that mean the device or the work was lost (ADR 0009). They never map to the
 * user-facing `TimeoutError`: a system timeout is not the caller's `timeoutMs`.
 */
const DEVICE_LOST_CODES: ReadonlySet<number> = new Set([
  COMMAND_BUFFER_ERROR.timeout,
  COMMAND_BUFFER_ERROR.pageFault,
  COMMAND_BUFFER_ERROR.accessRevoked,
  COMMAND_BUFFER_ERROR.deviceRemoved,
]);

/**
 * What a native error carries: its message plus `api`, `code`, `domain` and the
 * original error as `cause`. Pure; reads only the fields the addon sets.
 */
export const nativeErrorDetails = (
  error: unknown,
  fallbackApi: string,
): { readonly message: string; readonly options: MetalErrorOptions } => {
  const fields = (typeof error === 'object' && error !== null ? error : {}) as Partial<
    Record<'message' | 'api' | 'code' | 'domain', unknown>
  >;
  const code = fields.code;
  return {
    message: typeof fields.message === 'string' ? fields.message : String(error),
    options: {
      api: typeof fields.api === 'string' ? fields.api : fallbackApi,
      ...(typeof code === 'string' || typeof code === 'number' ? { code } : {}),
      ...(typeof fields.domain === 'string' ? { domain: fields.domain } : {}),
      cause: error,
    },
  };
};

/** A native error as a {@link MetalError} that keeps its code, domain and API name. */
export const toMetalError = (error: unknown, fallbackApi: string): MetalError => {
  const { message, options } = nativeErrorDetails(error, fallbackApi);
  return new MetalError(message, options);
};

/**
 * The error a completion record reports, or `undefined` if the command buffer
 * completed. Pure. Lost-device codes map to `DeviceLostError`, every other failure to
 * {@link MetalError} with the code and domain unchanged.
 */
export const completionError = (record: CompletionRecord): GpuError | undefined => {
  if (record.status === COMMAND_BUFFER_STATUS.completed) return undefined;
  const api = 'MTLCommandBuffer';
  if (record.status !== COMMAND_BUFFER_STATUS.error) {
    return new MetalError(
      `Command buffer finished with unexpected status ${String(record.status)}`,
      { api, code: record.status },
    );
  }
  const domain = record.errorDomain === '' ? undefined : record.errorDomain;
  const message = `Command buffer failed: ${record.errorMessage || 'Metal reported no NSError'}`;
  if (domain === COMMAND_BUFFER_ERROR_DOMAIN && DEVICE_LOST_CODES.has(record.errorCode)) {
    return new DeviceLostError(message, { api, code: record.errorCode });
  }
  return new MetalError(message, {
    api,
    code: record.errorCode,
    ...(domain === undefined ? {} : { domain }),
  });
};
