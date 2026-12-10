import { LaunchError, type ScalarArg } from '@cuda-typescript/core';

/** Byte width of each scalar type Metal kernels accept (MSL `int`, `uint`, `float`, `ulong`). */
const WIDTHS = { i32: 4, u32: 4, f32: 4, u64: 8 } as const;

/**
 * Packs a scalar kernel argument into the little-endian bytes `setBytes` takes. Pure.
 * Value ranges are checked by WBS 2.4.
 *
 * @throws {@link LaunchError} for `f64`: MSL has no 64-bit float type.
 */
export const packScalar = (arg: ScalarArg): Uint8Array => {
  if (arg.type === 'f64') {
    throw new LaunchError('Metal kernels have no f64 type (MSL has no double); pass f32', {
      api: 'setBytes:length:atIndex:',
    });
  }
  const bytes = new Uint8Array(WIDTHS[arg.type]);
  const view = new DataView(bytes.buffer);
  switch (arg.type) {
    case 'i32':
      view.setInt32(0, arg.value, true);
      break;
    case 'u32':
      view.setUint32(0, arg.value, true);
      break;
    case 'f32':
      view.setFloat32(0, arg.value, true);
      break;
    case 'u64':
      view.setBigUint64(0, arg.value, true);
      break;
  }
  return bytes;
};
