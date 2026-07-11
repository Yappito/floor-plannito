import { afterEach, describe, expect, it, vi } from 'vitest';
import { normalizeLocalImage } from './image';

const pngHeader = (width: number, height: number): Uint8Array<ArrayBuffer> => {
  const bytes = Uint8Array.from([
    0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52,
    width >>> 24, width >>> 16, width >>> 8, width, height >>> 24, height >>> 16, height >>> 8, height,
    8, 6, 0, 0, 0, 0, 0, 0, 0,
  ]);
  let crc = 0xffffffff;
  for (let offset = 12; offset < 29; offset += 1) { crc ^= bytes[offset]; for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0); }
  new DataView(bytes.buffer).setUint32(29, (crc ^ 0xffffffff) >>> 0);
  return bytes;
};

afterEach(() => { Reflect.deleteProperty(window, 'createImageBitmap'); });

describe('local image normalization preflight', () => {
  it('rejects hostile dimensions before invoking the browser decoder', async () => {
    const decode = vi.fn(); Object.defineProperty(window, 'createImageBitmap', { configurable: true, value: decode });
    await expect(normalizeLocalImage(new File([pngHeader(16_385, 1)], 'huge.png', { type: 'image/png' }))).rejects.toThrow('per-axis');
    expect(decode).not.toHaveBeenCalled();
  });

  it('rejects a decoded dimension mismatch and releases the bitmap', async () => {
    const close = vi.fn(); const decode = vi.fn().mockResolvedValue({ width: 11, height: 10, close });
    Object.defineProperty(window, 'createImageBitmap', { configurable: true, value: decode });
    await expect(normalizeLocalImage(new File([pngHeader(10, 10)], 'mismatch.png', { type: 'image/png' }))).rejects.toThrow('do not match');
    expect(decode).toHaveBeenCalledOnce(); expect(close).toHaveBeenCalledOnce();
  });
});
