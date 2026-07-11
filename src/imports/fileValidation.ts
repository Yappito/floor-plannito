import { crc32 } from '../checksum';

export const MAX_IMPORT_BYTES = 100 * 1024 * 1024;
export const MAX_PDF_PAGES = 100;
export const MAX_DECODED_PIXELS = 50_000_000;
export const MAX_IMAGE_AXIS = 16_384;
const MAX_JPEG_HEADER_BYTES = 4 * 1024 * 1024;

export type LocalFileKind = 'png' | 'jpeg' | 'webp' | 'pdf';
export type RasterFileKind = Exclude<LocalFileKind, 'pdf'>;

export interface RasterDimensions {
  kind: RasterFileKind;
  width: number;
  height: number;
  orientationSwapsAxes: boolean;
}

const MIME_BY_KIND: Record<LocalFileKind, readonly string[]> = {
  png: ['image/png'],
  jpeg: ['image/jpeg'],
  webp: ['image/webp'],
  pdf: ['application/pdf'],
};

export function sniffLocalFile(bytes: Uint8Array): LocalFileKind | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return 'png';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP') return 'webp';
  if (bytes.length >= 5 && String.fromCharCode(...bytes.slice(0, 5)) === '%PDF-') return 'pdf';
  return null;
}

const asciiAt = (bytes: Uint8Array, offset: number, value: string): boolean => {
  if (offset + value.length > bytes.length) return false;
  for (let index = 0; index < value.length; index += 1) if (bytes[offset + index] !== value.charCodeAt(index)) return false;
  return true;
};

const uint16 = (bytes: Uint8Array, offset: number, littleEndian = false): number => littleEndian
  ? bytes[offset] | (bytes[offset + 1] << 8)
  : (bytes[offset] << 8) | bytes[offset + 1];

const uint24le = (bytes: Uint8Array, offset: number): number => bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16);

const uint32 = (bytes: Uint8Array, offset: number, littleEndian = false): number => {
  const view = new DataView(bytes.buffer, bytes.byteOffset + offset, 4);
  return view.getUint32(0, littleEndian);
};

function parsePngDimensions(bytes: Uint8Array): RasterDimensions {
  if (bytes.length < 33 || !asciiAt(bytes, 12, 'IHDR') || uint32(bytes, 8) !== 13) throw new Error('The PNG header is truncated or malformed.');
  const width = uint32(bytes, 16);
  const height = uint32(bytes, 20);
  const bitDepth = bytes[24];
  const colorType = bytes[25];
  const validDepths: Record<number, readonly number[]> = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };
  if (!validDepths[colorType]?.includes(bitDepth) || bytes[26] !== 0 || bytes[27] !== 0 || bytes[28] > 1 || uint32(bytes, 29) !== crc32(bytes, 12, 29)) throw new Error('The PNG header is truncated or malformed.');
  return { kind: 'png', width, height, orientationSwapsAxes: false };
}

function jpegExifSwapsAxes(bytes: Uint8Array, start: number, end: number): boolean {
  if (end - start < 14 || !asciiAt(bytes, start, 'Exif\0\0')) return false;
  const tiff = start + 6;
  const littleEndian = asciiAt(bytes, tiff, 'II');
  if (!littleEndian && !asciiAt(bytes, tiff, 'MM')) return false;
  const read16 = (offset: number) => uint16(bytes, offset, littleEndian);
  const read32 = (offset: number) => uint32(bytes, offset, littleEndian);
  if (read16(tiff + 2) !== 42) return false;
  const directory = tiff + read32(tiff + 4);
  if (directory < tiff + 8 || directory + 2 > end) return false;
  const count = read16(directory);
  if (count > 256 || directory + 2 + count * 12 > end) return false;
  for (let index = 0; index < count; index += 1) {
    const entry = directory + 2 + index * 12;
    if (read16(entry) === 0x0112 && read16(entry + 2) === 3 && read32(entry + 4) === 1) return [5, 6, 7, 8].includes(read16(entry + 8));
  }
  return false;
}

function parseJpegDimensions(bytes: Uint8Array): RasterDimensions {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new Error('The JPEG header is truncated or malformed.');
  let offset = 2;
  let orientationSwapsAxes = false;
  while (offset < bytes.length && offset < MAX_JPEG_HEADER_BYTES) {
    if (bytes[offset] !== 0xff) throw new Error('The JPEG marker stream is malformed.');
    while (offset < bytes.length && bytes[offset] === 0xff) offset += 1;
    if (offset >= bytes.length || offset >= MAX_JPEG_HEADER_BYTES) break;
    const marker = bytes[offset]; offset += 1;
    if (marker === 0x00) throw new Error('The JPEG marker stream is malformed.');
    if (marker === 0xd9 || marker === 0xda) break;
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (offset + 2 > bytes.length) throw new Error('The JPEG header is truncated or malformed.');
    const length = uint16(bytes, offset);
    if (length < 2) throw new Error('The JPEG marker stream is malformed.');
    const segmentStart = offset + 2;
    const segmentEnd = offset + length;
    if (segmentEnd > bytes.length) throw new Error('The JPEG header is truncated or malformed.');
    if (segmentEnd > MAX_JPEG_HEADER_BYTES) throw new Error('The JPEG dimensions were not found within the 4 MiB header limit.');
    if (marker === 0xe1 && jpegExifSwapsAxes(bytes, segmentStart, segmentEnd)) orientationSwapsAxes = true;
    const isSof = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (isSof) {
      if (length < 11) throw new Error('The JPEG frame header is malformed.');
      const components = bytes[segmentStart + 5];
      if (bytes[segmentStart] === 0 || components < 1 || components > 4 || length !== 8 + components * 3) throw new Error('The JPEG frame header is malformed.');
      return { kind: 'jpeg', width: uint16(bytes, segmentStart + 3), height: uint16(bytes, segmentStart + 1), orientationSwapsAxes };
    }
    offset = segmentEnd;
  }
  throw new Error('The JPEG dimensions were not found in a valid frame header.');
}

function parseWebpDimensions(bytes: Uint8Array): RasterDimensions {
  if (bytes.length < 20 || !asciiAt(bytes, 0, 'RIFF') || !asciiAt(bytes, 8, 'WEBP')) throw new Error('The WebP header is truncated or malformed.');
  const declaredEnd = uint32(bytes, 4, true) + 8;
  if (declaredEnd > bytes.length || declaredEnd < 20) throw new Error('The WebP payload is truncated or malformed.');
  const kind = String.fromCharCode(...bytes.subarray(12, 16));
  const chunkLength = uint32(bytes, 16, true);
  if (20 + chunkLength > declaredEnd) throw new Error('The WebP payload is truncated or malformed.');
  if (kind === 'VP8X') {
    if (chunkLength !== 10) throw new Error('The WebP extended header is malformed.');
    if ((bytes[20] & 0xc1) || bytes[21] !== 0 || bytes[22] !== 0 || bytes[23] !== 0) throw new Error('The WebP extended header is malformed.');
    if (bytes[20] & 0x02) throw new Error('Animated WebP images are not supported.');
    return { kind: 'webp', width: uint24le(bytes, 24) + 1, height: uint24le(bytes, 27) + 1, orientationSwapsAxes: false };
  }
  if (kind === 'VP8L') {
    if (chunkLength < 5 || bytes[20] !== 0x2f) throw new Error('The WebP lossless header is malformed.');
    const packed = uint32(bytes, 21, true);
    if (packed >>> 29) throw new Error('The WebP lossless header is malformed.');
    return { kind: 'webp', width: (packed & 0x3fff) + 1, height: ((packed >>> 14) & 0x3fff) + 1, orientationSwapsAxes: false };
  }
  if (kind === 'VP8 ') {
    if (chunkLength < 10 || bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) throw new Error('The WebP lossy frame header is malformed.');
    return { kind: 'webp', width: uint16(bytes, 26, true) & 0x3fff, height: uint16(bytes, 28, true) & 0x3fff, orientationSwapsAxes: false };
  }
  throw new Error('The WebP image does not contain a supported frame header.');
}

function assertPngStructure(bytes: Uint8Array): void {
  let offset = 8;
  let chunkIndex = 0;
  let sawIdat = false;
  while (offset < bytes.length) {
    if (offset + 12 > bytes.length) throw new Error('The PNG chunk stream is truncated or malformed.');
    const length = uint32(bytes, offset);
    if (length > bytes.length - offset - 12) throw new Error('The PNG chunk stream is truncated or malformed.');
    const typeOffset = offset + 4;
    const dataOffset = offset + 8;
    const chunkEnd = dataOffset + length;
    const type = String.fromCharCode(...bytes.subarray(typeOffset, dataOffset));
    if (!/^[A-Za-z]{4}$/.test(type) || (bytes[typeOffset + 2] & 0x20) !== 0) throw new Error('The PNG chunk stream is malformed.');
    if (uint32(bytes, chunkEnd) !== crc32(bytes, typeOffset, chunkEnd)) throw new Error(`The PNG ${type} chunk failed its CRC check.`);
    if (chunkIndex === 0 && type !== 'IHDR') throw new Error('The PNG must begin with an IHDR chunk.');
    if (chunkIndex > 0 && type === 'IHDR') throw new Error('The PNG contains a duplicate IHDR chunk.');
    if (type === 'IDAT' && length > 0) sawIdat = true;
    offset = chunkEnd + 4;
    chunkIndex += 1;
    if (type === 'IEND') {
      if (length !== 0 || !sawIdat || offset !== bytes.length) throw new Error('The PNG must contain image data and end with a terminal IEND chunk.');
      return;
    }
  }
  throw new Error('The PNG is missing a terminal IEND chunk.');
}

function assertWebpImagePayload(bytes: Uint8Array, kind: string, dataOffset: number, length: number): void {
  if (kind === 'VP8 ') {
    if (length < 10 || bytes[dataOffset + 3] !== 0x9d || bytes[dataOffset + 4] !== 0x01 || bytes[dataOffset + 5] !== 0x2a) throw new Error('The WebP lossy frame payload is malformed.');
  } else if (kind === 'VP8L') {
    if (length < 5 || bytes[dataOffset] !== 0x2f || uint32(bytes, dataOffset + 1, true) >>> 29) throw new Error('The WebP lossless frame payload is malformed.');
  } else {
    throw new Error('The WebP image does not contain a supported image payload.');
  }
}

function assertWebpStructure(bytes: Uint8Array): void {
  const declaredEnd = uint32(bytes, 4, true) + 8;
  if (declaredEnd !== bytes.length || declaredEnd < 20) throw new Error('The WebP RIFF length does not exactly match its payload.');
  let offset = 12;
  let chunkIndex = 0;
  let extended = false;
  let imagePayloads = 0;
  while (offset < declaredEnd) {
    if (offset + 8 > declaredEnd) throw new Error('The WebP chunk graph is truncated or malformed.');
    const kind = String.fromCharCode(...bytes.subarray(offset, offset + 4));
    const length = uint32(bytes, offset + 4, true);
    const dataOffset = offset + 8;
    if (length > declaredEnd - dataOffset) throw new Error('The WebP chunk graph is truncated or malformed.');
    const paddedEnd = dataOffset + length + (length & 1);
    if (paddedEnd > declaredEnd || ((length & 1) !== 0 && bytes[dataOffset + length] !== 0)) throw new Error('The WebP chunk padding is malformed.');
    if (kind === 'ANIM' || kind === 'ANMF') throw new Error('Animated WebP images are not supported.');
    if (kind === 'VP8X') {
      if (chunkIndex !== 0 || extended || length !== 10 || (bytes[dataOffset] & 0xc3) !== 0 || bytes[dataOffset + 1] !== 0 || bytes[dataOffset + 2] !== 0 || bytes[dataOffset + 3] !== 0) throw new Error('The WebP extended header is malformed.');
      if (bytes[dataOffset] & 0x02) throw new Error('Animated WebP images are not supported.');
      extended = true;
    } else if (kind === 'VP8 ' || kind === 'VP8L') {
      if (!extended && chunkIndex !== 0) throw new Error('The WebP image payload is not in a valid position.');
      assertWebpImagePayload(bytes, kind, dataOffset, length);
      imagePayloads += 1;
    }
    offset = paddedEnd;
    chunkIndex += 1;
  }
  if (offset !== declaredEnd || imagePayloads !== 1) throw new Error('The WebP image must contain exactly one supported image payload.');
}

function assertJpegStructure(bytes: Uint8Array): void {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new Error('The JPEG header is truncated or malformed.');
  let offset = 2;
  let sawFrame = false;
  let sawScan = false;
  let markerFromScan: number | null = null;
  while (offset < bytes.length || markerFromScan !== null) {
    let marker: number;
    if (markerFromScan !== null) {
      marker = markerFromScan;
      markerFromScan = null;
    } else {
      if (bytes[offset] !== 0xff) throw new Error('The JPEG marker stream is malformed.');
      while (offset < bytes.length && bytes[offset] === 0xff) offset += 1;
      if (offset >= bytes.length) throw new Error('The JPEG marker stream is truncated.');
      marker = bytes[offset];
      offset += 1;
    }
    if (marker === 0x00 || marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) throw new Error('The JPEG marker stream is malformed.');
    if (marker === 0xd9) {
      if (!sawFrame || !sawScan || offset !== bytes.length) throw new Error('The JPEG must end with a terminal EOI marker after a frame and scan.');
      return;
    }
    if (offset + 2 > bytes.length) throw new Error('The JPEG segment stream is truncated or malformed.');
    const length = uint16(bytes, offset);
    if (length < 2 || length > bytes.length - offset) throw new Error('The JPEG segment stream is truncated or malformed.');
    const segmentStart = offset + 2;
    const segmentEnd = offset + length;
    const isSof = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (isSof) {
      const components = length >= 8 ? bytes[segmentStart + 5] : 0;
      if (length < 11 || bytes[segmentStart] === 0 || components < 1 || components > 4 || length !== 8 + components * 3) throw new Error('The JPEG frame header is malformed.');
      sawFrame = true;
    }
    offset = segmentEnd;
    if (marker !== 0xda) continue;
    const scanComponents = length >= 3 ? bytes[segmentStart] : 0;
    if (!sawFrame || scanComponents < 1 || scanComponents > 4 || length !== 6 + scanComponents * 2) throw new Error('The JPEG scan header is malformed.');
    sawScan = true;
    let sawEntropyData = false;
    while (offset < bytes.length) {
      if (bytes[offset] !== 0xff) { sawEntropyData = true; offset += 1; continue; }
      while (offset < bytes.length && bytes[offset] === 0xff) offset += 1;
      if (offset >= bytes.length) throw new Error('The JPEG scan is truncated.');
      const scanMarker = bytes[offset];
      offset += 1;
      if (scanMarker === 0x00) { sawEntropyData = true; continue; }
      if (scanMarker >= 0xd0 && scanMarker <= 0xd7) { sawEntropyData = true; continue; }
      if (!sawEntropyData) throw new Error('The JPEG scan does not contain entropy-coded image data.');
      markerFromScan = scanMarker;
      break;
    }
    if (markerFromScan === null) throw new Error('The JPEG is missing a terminal EOI marker.');
  }
  throw new Error('The JPEG is missing a terminal EOI marker.');
}

export function parseRasterDimensions(bytes: Uint8Array): RasterDimensions {
  const kind = sniffLocalFile(bytes);
  const dimensions = kind === 'png' ? parsePngDimensions(bytes) : kind === 'jpeg' ? parseJpegDimensions(bytes) : kind === 'webp' ? parseWebpDimensions(bytes) : null;
  if (!dimensions) throw new Error('The image is not a supported PNG, JPEG, or WebP file.');
  assertPixelLimit(dimensions.width, dimensions.height);
  return dimensions;
}

export function assertRasterStructure(bytes: Uint8Array): RasterDimensions {
  const dimensions = parseRasterDimensions(bytes);
  if (dimensions.kind === 'png') assertPngStructure(bytes);
  else if (dimensions.kind === 'webp') assertWebpStructure(bytes);
  else assertJpegStructure(bytes);
  return dimensions;
}

export function readBlob(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') return blob.arrayBuffer();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error ?? new Error('The file could not be read.'));
    reader.readAsArrayBuffer(blob);
  });
}

export async function validateLocalFile(file: File): Promise<LocalFileKind> {
  if (file.size === 0) throw new Error('The selected file is empty.');
  if (file.size > MAX_IMPORT_BYTES) throw new Error('Files larger than 100 MiB are not supported.');
  const kind = sniffLocalFile(new Uint8Array(await readBlob(file.slice(0, 16))));
  if (!kind) throw new Error('Unsupported file. Choose a PNG, JPEG, WebP, or PDF.');
  const mimeType = file.type.toLowerCase().split(';', 1)[0];
  if (mimeType && !MIME_BY_KIND[kind].includes(mimeType)) {
    throw new Error(`The file contents do not match its declared type (${file.type}).`);
  }
  return kind;
}

export function assertPixelLimit(width: number, height: number): void {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) throw new Error('The image has invalid dimensions.');
  if (width > MAX_IMAGE_AXIS || height > MAX_IMAGE_AXIS) throw new Error('The image exceeds the 16,384 pixel per-axis safety limit.');
  if (width > Math.floor(MAX_DECODED_PIXELS / height)) throw new Error('The decoded page exceeds the 50 megapixel safety limit.');
}

export function assertPdfPageLimit(pageCount: number): void {
  if (pageCount < 1) throw new Error('The PDF does not contain any pages.');
  if (pageCount > MAX_PDF_PAGES) throw new Error('PDFs with more than 100 pages are not supported.');
}
