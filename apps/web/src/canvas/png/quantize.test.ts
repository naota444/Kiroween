import { describe, expect, it } from 'vitest';
import { PALETTE as APP_PALETTE, PEN_COLORS } from '../palette.js';
import type { Rgb } from './types.js';
import { quantizeToPalette } from './quantize.js';

const PALETTE: readonly Rgb[] = [
  [255, 255, 255], // 0: white
  [0, 0, 0], // 1: black
  [255, 0, 0], // 2: red
];

function onePixelBuffer(r: number, g: number, b: number) {
  return {
    data: new Uint8ClampedArray([r, g, b, 255]),
    width: 1,
    height: 1,
  };
}

describe('quantizeToPalette', () => {
  it('maps a white pixel to index 0', () => {
    const result = quantizeToPalette(onePixelBuffer(255, 255, 255), PALETTE);
    expect(result[0]).toBe(0);
  });

  it('maps a black pixel to index 1', () => {
    const result = quantizeToPalette(onePixelBuffer(0, 0, 0), PALETTE);
    expect(result[0]).toBe(1);
  });

  it('maps a red pixel to index 2', () => {
    const result = quantizeToPalette(onePixelBuffer(255, 0, 0), PALETTE);
    expect(result[0]).toBe(2);
  });

  it('maps a near-red pixel to index 2 (nearest neighbour)', () => {
    const result = quantizeToPalette(onePixelBuffer(240, 20, 20), PALETTE);
    expect(result[0]).toBe(2);
  });

  it('maps a black pixel to black even when a bluish gray is in the palette', () => {
    const result = quantizeToPalette(onePixelBuffer(0, 0, 0), APP_PALETTE);
    expect(result[0]).toBe(1);
  });

  it('returns an array with one entry per pixel', () => {
    const buf = {
      data: new Uint8ClampedArray(4 * 4), // 2×2 pixels
      width: 2,
      height: 2,
    };
    expect(quantizeToPalette(buf, PALETTE)).toHaveLength(4);
  });
});

/** The colour of a pen stroke edge that covers `t` of the pixel, over a white background */
function edgePixel(pen: Rgb, t: number): Rgb {
  return [
    Math.round(255 + t * (pen[0] - 255)),
    Math.round(255 + t * (pen[1] - 255)),
    Math.round(255 + t * (pen[2] - 255)),
  ];
}

describe('quantizeToPalette with the 8 pen colours', () => {
  PEN_COLORS.forEach((name, k) => {
    const index = k + 1;
    const pen = APP_PALETTE[index]!;

    it(`${name}: the exact colour maps to itself`, () => {
      expect(quantizeToPalette(onePixelBuffer(...pen), APP_PALETTE)[0]).toBe(index);
    });

    it(`${name}: a soft edge becomes the pen colour or white, never another colour`, () => {
      for (let step = 1; step <= 20; step++) {
        const t = step / 20;
        const result = quantizeToPalette(onePixelBuffer(...edgePixel(pen, t)), APP_PALETTE)[0]!;
        expect([0, index], `${name} at coverage ${t} became index ${result}`).toContain(result);
      }
    });

    it(`${name}: an edge at least half covered is the pen colour, otherwise white`, () => {
      expect(quantizeToPalette(onePixelBuffer(...edgePixel(pen, 0.8)), APP_PALETTE)[0]).toBe(index);
      expect(quantizeToPalette(onePixelBuffer(...edgePixel(pen, 0.2)), APP_PALETTE)[0]).toBe(0);
    });
  });

  it('maps a pixel that is not a mix of white and one pen colour to a pen colour, not white', () => {
    // Where a red stroke and a blue stroke overlap, the colour is a purple-ish mix of the two
    const result = quantizeToPalette(onePixelBuffer(150, 90, 150), APP_PALETTE)[0]!;
    expect(result).toBeGreaterThan(0);
  });
});

/** The colour that is `t` of the way from `from` to `to` (t = 0 is `from`, t = 1 is `to`) */
function mix(from: Rgb, to: Rgb, t: number): Rgb {
  return [
    Math.round(from[0] + t * (to[0] - from[0])),
    Math.round(from[1] + t * (to[1] - from[1])),
    Math.round(from[2] + t * (to[2] - from[2])),
  ];
}

describe('quantizeToPalette with a mix of two pen colours', () => {
  const index = (name: (typeof PEN_COLORS)[number]) => PEN_COLORS.indexOf(name) + 1;
  const BLACK = index('black');
  const GRAY = index('gray');
  const RED = index('red');
  const BLUE = index('blue');
  const rgb = (i: number): Rgb => APP_PALETTE[i]!;
  const quantize = (p: Rgb) => quantizeToPalette(onePixelBuffer(...p), APP_PALETTE)[0]!;

  it('does not turn the middle of black and red into the gray pen (the bug found with the fill tool)', () => {
    // (116, 39, 39) is 48% of the way from black to red; it used to become the bluish gray pen
    expect(quantize([116, 39, 39])).toBe(BLACK);
    // (121, 34, 34) is 51% of the way
    expect(quantize([121, 34, 34])).toBe(RED);
  });

  // a stroke edge (dark gray) touching a fill keeps one of the two colours
  PEN_COLORS.forEach((name, k) => {
    const pen = k + 1;
    if (pen === BLACK || pen === GRAY) return;
    it(`black next to ${name}: every mix becomes black or ${name}, the larger share wins`, () => {
      for (let step = 1; step <= 19; step++) {
        const t = step / 20; // share of the pen colour
        if (Math.abs(t - 0.5) < 0.06) continue; // the exact middle may round either way
        const result = quantize(mix(rgb(BLACK), rgb(pen), t));
        expect(result, `${name} at share ${t}`).toBe(t < 0.5 ? BLACK : pen);
      }
    });
  });

  it('red next to blue: the larger share wins', () => {
    for (let step = 1; step <= 19; step++) {
      const t = step / 20; // share of blue
      if (Math.abs(t - 0.5) < 0.06) continue;
      expect(quantize(mix(rgb(RED), rgb(BLUE), t)), `blue at share ${t}`).toBe(
        t < 0.5 ? RED : BLUE,
      );
    }
  });

  it('a dark stroke edge (about 60% black) next to a red fill stays black or red', () => {
    // the half-covered edge of a black stroke is a dark gray; after the red fill it touches red
    for (const v of [16, 32, 48, 64, 80, 96, 112]) {
      for (const share of [0.3, 0.5, 0.7]) {
        const edge: Rgb = [v, v, v];
        const result = quantize(mix(edge, rgb(RED), share));
        expect([BLACK, RED], `edge ${v}, red share ${share} became index ${result}`).toContain(
          result,
        );
      }
    }
  });
});
