// Test-only helpers. Not imported by application code.
import * as zlib from 'node:zlib';
import type { Rgb } from './types.js';

export type DecodedIndexedPng = {
  width: number;
  height: number;
  /** Bit depth from IHDR (2 or 4) */
  depth: number;
  palette: Rgb[];
  /** One palette index per pixel, row by row */
  indices: Uint8Array;
};

export function base64ToBytes(base64: string): Uint8Array {
  return new Uint8Array(Buffer.from(base64, 'base64'));
}

/** Decodes an indexed-colour PNG without filters, as written by `encodeIndexedPng`. */
export function decodeIndexedPng(bytes: Uint8Array): DecodedIndexedPng {
  const buf = Buffer.from(bytes);
  let width = 0;
  let height = 0;
  let depth = 0;
  const palette: Rgb[] = [];
  const idat: Buffer[] = [];

  let offset = 8; // skip the PNG signature
  while (offset < buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.toString('ascii', offset + 4, offset + 8);
    const data = buf.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      depth = data[8]!;
    } else if (type === 'PLTE') {
      for (let i = 0; i + 2 < data.length; i += 3) {
        palette.push([data[i]!, data[i + 1]!, data[i + 2]!]);
      }
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type === 'IEND') {
      break;
    }
    offset += 12 + length; // length + type + data + crc
  }

  const raw = zlib.inflateSync(Buffer.concat(idat));
  const bytesPerRow = Math.ceil((width * depth) / 8);
  const mask = (1 << depth) - 1;
  const indices = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const rowBase = y * (1 + bytesPerRow) + 1; // skip the filter byte
    for (let x = 0; x < width; x++) {
      const bitPos = x * depth;
      const shift = 8 - depth - (bitPos % 8);
      indices[y * width + x] = (raw[rowBase + Math.floor(bitPos / 8)]! >> shift) & mask;
    }
  }

  return { width, height, depth, palette, indices };
}
