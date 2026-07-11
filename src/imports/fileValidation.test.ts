import { describe, expect, it } from 'vitest';
import { MAX_IMPORT_BYTES, assertPdfPageLimit, assertPixelLimit, assertRasterStructure, parseRasterDimensions, sniffLocalFile, validateLocalFile } from './fileValidation';

const pngHeader = (width: number, height: number): Uint8Array => {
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

const pngChunk = (type: string, data: Uint8Array): Uint8Array => {
  const chunk = new Uint8Array(data.length + 12); const view = new DataView(chunk.buffer); view.setUint32(0, data.length); chunk.set(new TextEncoder().encode(type), 4); chunk.set(data, 8);
  let crc = 0xffffffff; for (let offset = 4; offset < 8 + data.length; offset += 1) { crc ^= chunk[offset]; for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0); } view.setUint32(8 + data.length, (crc ^ 0xffffffff) >>> 0); return chunk;
};

const join = (...parts: Uint8Array[]): Uint8Array => {
  const bytes = new Uint8Array(parts.reduce((total, part) => total + part.length, 0)); let offset = 0;
  for (const part of parts) { bytes.set(part, offset); offset += part.length; }
  return bytes;
};

const completePng = (width = 10, height = 10): Uint8Array => join(pngHeader(width, height), pngChunk('IDAT', Uint8Array.from([1])), pngChunk('IEND', new Uint8Array()));

const jpegHeader = (width: number, height: number): Uint8Array => Uint8Array.from([
  0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, height >>> 8, height, width >>> 8, width, 3,
  1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0,
]);

const webpHeader = (kind: 'VP8 ' | 'VP8L' | 'VP8X', width: number, height: number, animated = false): Uint8Array => {
  const payload = kind === 'VP8 '
    ? Uint8Array.from([0, 0, 0, 0x9d, 1, 0x2a, width & 255, width >>> 8, height & 255, height >>> 8])
    : kind === 'VP8L'
      ? (() => { const value = new Uint8Array(5); value[0] = 0x2f; new DataView(value.buffer).setUint32(1, ((height - 1) << 14) | (width - 1), true); return value; })()
      : Uint8Array.from([animated ? 2 : 0, 0, 0, 0, (width - 1) & 255, (width - 1) >>> 8, (width - 1) >>> 16, (height - 1) & 255, (height - 1) >>> 8, (height - 1) >>> 16]);
  const paddedLength = payload.length + (payload.length & 1);
  const bytes = new Uint8Array(20 + paddedLength);
  bytes.set(new TextEncoder().encode('RIFF'), 0);
  new DataView(bytes.buffer).setUint32(4, bytes.length - 8, true);
  bytes.set(new TextEncoder().encode('WEBP' + kind), 8);
  new DataView(bytes.buffer).setUint32(16, payload.length, true);
  bytes.set(payload, 20);
  return bytes;
};

const completeJpeg = (width = 10, height = 10): Uint8Array => join(
  jpegHeader(width, height),
  Uint8Array.from([0xff, 0xda, 0, 12, 3, 1, 0, 2, 0x11, 3, 0x11, 0, 0x3f, 0]),
  Uint8Array.from([1, 2, 0xff, 0, 3, 0xff, 0xd9]),
);

describe('local import validation', () => {
  it('sniffs only supported raster and PDF signatures', () => {
    expect(sniffLocalFile(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]))).toBe('png');
    expect(sniffLocalFile(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('jpeg');
    expect(sniffLocalFile(new TextEncoder().encode('RIFF1234WEBP'))).toBe('webp');
    expect(sniffLocalFile(new TextEncoder().encode('%PDF-1.7'))).toBe('pdf');
    expect(sniffLocalFile(new TextEncoder().encode('<svg onload="fetch(\'https://example.com\')">'))).toBeNull();
  });

  it('parses bounded intrinsic dimensions for PNG, JPEG, and each WebP frame header', () => {
    expect(parseRasterDimensions(pngHeader(640, 480))).toMatchObject({ kind: 'png', width: 640, height: 480 });
    expect(parseRasterDimensions(jpegHeader(800, 600))).toMatchObject({ kind: 'jpeg', width: 800, height: 600 });
    for (const kind of ['VP8 ', 'VP8L', 'VP8X'] as const) {
      expect(parseRasterDimensions(webpHeader(kind, 320, 240))).toMatchObject({ kind: 'webp', width: 320, height: 240 });
    }
  });

  it('rejects huge, truncated, malformed, animated, and old prefix-only raster payloads', () => {
    expect(() => parseRasterDimensions(pngHeader(16_385, 1))).toThrow('per-axis');
    expect(() => parseRasterDimensions(pngHeader(10_000, 5_001))).toThrow('50 megapixel');
    expect(() => parseRasterDimensions(pngHeader(10, 10).subarray(0, 20))).toThrow(/truncated|malformed/);
    expect(() => parseRasterDimensions(Uint8Array.from([0xff, 0xd8, 0xff, 0xc0, 0, 1]))).toThrow(/malformed/);
    expect(() => parseRasterDimensions(webpHeader('VP8X', 10, 10, true))).toThrow('Animated WebP');
    expect(() => parseRasterDimensions(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 0]))).toThrow(/truncated|malformed/);
  });

  it('requires complete bounded raster structures before persistence', () => {
    expect(assertRasterStructure(completePng())).toMatchObject({ kind: 'png', width: 10, height: 10 });
    expect(assertRasterStructure(webpHeader('VP8 ', 10, 10))).toMatchObject({ kind: 'webp', width: 10, height: 10 });
    expect(assertRasterStructure(completeJpeg())).toMatchObject({ kind: 'jpeg', width: 10, height: 10 });

    expect(() => assertRasterStructure(pngHeader(10, 10))).toThrow(/IEND/);
    expect(() => assertRasterStructure(join(pngHeader(10, 10), pngChunk('IEND', new Uint8Array())))).toThrow(/image data/);
    expect(() => assertRasterStructure(join(pngHeader(10, 10), pngChunk('IDAT', Uint8Array.from([1]))))).toThrow(/IEND/);
    expect(() => assertRasterStructure(completePng().subarray(0, completePng().length - 2))).toThrow(/truncated|IEND/);
    expect(() => assertRasterStructure(join(completePng(), Uint8Array.from([0])))).toThrow(/terminal IEND/);
    expect(() => assertRasterStructure(webpHeader('VP8X', 10, 10))).toThrow(/image payload/);
    expect(() => assertRasterStructure(jpegHeader(10, 10))).toThrow(/EOI|frame and scan/);
  });

  it('rejects MIME confusion and oversized inputs', async () => {
    await expect(validateLocalFile(new File([Uint8Array.from([0xff, 0xd8, 0xff])], 'bad.png', { type: 'image/png' }))).rejects.toThrow('do not match');
    const oversized = new File([new Uint8Array(1)], 'huge.pdf', { type: 'application/pdf' });
    Object.defineProperty(oversized, 'size', { value: MAX_IMPORT_BYTES + 1 });
    await expect(validateLocalFile(oversized)).rejects.toThrow('100 MiB');
  });

  it('enforces decoded pixel, axis, and PDF page limits', () => {
    expect(() => assertPixelLimit(10_000, 5_001)).toThrow('50 megapixel');
    expect(() => assertPixelLimit(16_385, 1)).toThrow('per-axis');
    expect(() => assertPdfPageLimit(101)).toThrow('100 pages');
    expect(() => assertPixelLimit(10_000, 5_000)).not.toThrow();
  });
});
