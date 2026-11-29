// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { PALETTE } from '../palette.js';
import { bitDepthFor, encodeIndexedPng } from './encode-indexed-png.js';
import { decodeIndexedPng } from './png-test-helpers.js';
import type { Rgb } from './types.js';

const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

const FOUR_COLORS: readonly Rgb[] = [
  [255, 255, 255],
  [0, 0, 0],
  [239, 68, 68],
  [59, 130, 246],
];

/** Deterministic pseudo-random indices in [0, count) */
function pseudoRandomIndices(length: number, count: number, seed = 1): Uint8Array {
  let s = seed;
  const out = new Uint8Array(length);
  for (let i = 0; i < length; i++) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    out[i] = s % count;
  }
  return out;
}

describe('encodeIndexedPng', () => {
  it('starts with the PNG signature', () => {
    const indices = new Uint8Array(4); // 2×2 all-white
    const png = encodeIndexedPng(indices, 2, 2, PALETTE);
    expect(Array.from(png.slice(0, 8))).toEqual(PNG_SIGNATURE);
  });

  it('produces a non-empty Uint8Array for a 1×1 image', () => {
    const indices = new Uint8Array([1]); // 1 black pixel
    const png = encodeIndexedPng(indices, 1, 1, PALETTE);
    expect(png).toBeInstanceOf(Uint8Array);
    expect(png.length).toBeGreaterThan(0);
  });

  it('produces different output for different palette indices', () => {
    const white = encodeIndexedPng(new Uint8Array([0]), 1, 1, PALETTE);
    const black = encodeIndexedPng(new Uint8Array([1]), 1, 1, PALETTE);
    expect(white).not.toEqual(black);
  });
});

describe('bit depth', () => {
  it('uses 2 bits for up to 4 colours and 4 bits for up to 16 colours', () => {
    expect(bitDepthFor(1)).toBe(2);
    expect(bitDepthFor(4)).toBe(2);
    expect(bitDepthFor(5)).toBe(4);
    expect(bitDepthFor(9)).toBe(4);
    expect(bitDepthFor(16)).toBe(4);
  });

  it('rejects a palette of more than 16 colours', () => {
    expect(() => bitDepthFor(17)).toThrow(RangeError);
  });

  it('writes depth 4 for the 9-colour palette and depth 2 for a 4-colour palette', () => {
    const nine = decodeIndexedPng(encodeIndexedPng(new Uint8Array(4), 2, 2, PALETTE));
    const four = decodeIndexedPng(encodeIndexedPng(new Uint8Array(4), 2, 2, FOUR_COLORS));
    expect(nine.depth).toBe(4);
    expect(four.depth).toBe(2);
  });
});

describe('round trip', () => {
  // widths that do and do not fill the last byte of a row
  const sizes: Array<[number, number]> = [
    [1, 1],
    [7, 5],
    [8, 3],
    [9, 4],
    [33, 17],
  ];

  for (const [w, h] of sizes) {
    it(`4-bit: ${w}×${h} indices come back unchanged`, () => {
      const indices = pseudoRandomIndices(w * h, PALETTE.length, w * 31 + h);
      const decoded = decodeIndexedPng(encodeIndexedPng(indices, w, h, PALETTE));
      expect(decoded.width).toBe(w);
      expect(decoded.height).toBe(h);
      expect(Array.from(decoded.indices)).toEqual(Array.from(indices));
      expect(decoded.palette).toEqual(PALETTE.map((c) => [...c]));
    });

    it(`2-bit: ${w}×${h} indices come back unchanged`, () => {
      const indices = pseudoRandomIndices(w * h, FOUR_COLORS.length, w * 17 + h);
      const decoded = decodeIndexedPng(encodeIndexedPng(indices, w, h, FOUR_COLORS));
      expect(decoded.depth).toBe(2);
      expect(Array.from(decoded.indices)).toEqual(Array.from(indices));
    });
  }
});
