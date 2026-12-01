import { describe, expect, it } from 'vitest';
import { floodFill } from './fill.js';
import { PALETTE, PEN_COLORS } from './palette.js';
import { quantizePixel } from './png/quantize.js';
import type { PixelBuffer, Rgb } from './png/types.js';

const RED = PEN_COLORS.indexOf('red') + 1;
const BLUE = PEN_COLORS.indexOf('blue') + 1;
const BLACK_RGB: Rgb = [0, 0, 0];
const WHITE_RGB: Rgb = [255, 255, 255];

function whiteBuffer(width: number, height: number): PixelBuffer {
  return { data: new Uint8ClampedArray(width * height * 4).fill(255), width, height };
}

function setPixel(buf: PixelBuffer, x: number, y: number, [r, g, b]: Rgb): void {
  const o = (y * buf.width + x) * 4;
  buf.data[o] = r;
  buf.data[o + 1] = g;
  buf.data[o + 2] = b;
  buf.data[o + 3] = 255;
}

function getPixel(buf: PixelBuffer, x: number, y: number): Rgb {
  const o = (y * buf.width + x) * 4;
  return [buf.data[o]!, buf.data[o + 1]!, buf.data[o + 2]!];
}

/** A hollow square of black pixels, `thickness` thick. Interior is (x0+t .. x1-t, y0+t .. y1-t) */
function drawSquare(
  buf: PixelBuffer,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  thickness = 1,
): void {
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const onEdge =
        x - x0 < thickness || x1 - x < thickness || y - y0 < thickness || y1 - y < thickness;
      if (onEdge) setPixel(buf, x, y, BLACK_RGB);
    }
  }
}

const RED_RGB = PALETTE[RED]!;
const BLUE_RGB = PALETTE[BLUE]!;

describe('floodFill', () => {
  it('fills only the inside of a closed shape', () => {
    const buf = whiteBuffer(20, 20);
    drawSquare(buf, 4, 4, 15, 15, 2); // interior is 8 x 8 (x, y in 6..13)
    const changed = floodFill(buf, 10, 10, RED, PALETTE);

    expect(changed).toBe(8 * 8);
    expect(getPixel(buf, 6, 6)).toEqual(RED_RGB);
    expect(getPixel(buf, 13, 13)).toEqual(RED_RGB);
    // the wall is untouched
    expect(getPixel(buf, 4, 4)).toEqual(BLACK_RGB);
    expect(getPixel(buf, 5, 10)).toEqual(BLACK_RGB);
    // the outside is untouched
    expect(getPixel(buf, 0, 0)).toEqual(WHITE_RGB);
    expect(getPixel(buf, 19, 19)).toEqual(WHITE_RGB);
    expect(getPixel(buf, 3, 10)).toEqual(WHITE_RGB);
  });

  it('fills the outside of a closed shape and leaves the inside alone', () => {
    const buf = whiteBuffer(20, 20);
    drawSquare(buf, 4, 4, 15, 15, 2);
    const changed = floodFill(buf, 0, 0, BLUE, PALETTE);

    expect(changed).toBe(20 * 20 - 12 * 12); // everything except the 12 x 12 square
    expect(getPixel(buf, 0, 0)).toEqual(BLUE_RGB);
    expect(getPixel(buf, 19, 19)).toEqual(BLUE_RGB);
    expect(getPixel(buf, 10, 10)).toEqual(WHITE_RGB); // inside is not reachable
  });

  it('leaks out through a gap in the wall', () => {
    const buf = whiteBuffer(20, 20);
    drawSquare(buf, 4, 4, 15, 15, 2);
    // open a 1-pixel gap in the left wall
    setPixel(buf, 4, 10, WHITE_RGB);
    setPixel(buf, 5, 10, WHITE_RGB);
    const changed = floodFill(buf, 10, 10, RED, PALETTE);

    // every white pixel: the 20 x 20 buffer minus the 80 wall pixels (12 x 12 square minus its
    // 8 x 8 interior), plus the 2 pixels of the gap that are white again
    expect(changed).toBe(20 * 20 - (12 * 12 - 8 * 8 - 2));
    expect(getPixel(buf, 0, 0)).toEqual(RED_RGB);
    expect(getPixel(buf, 10, 10)).toEqual(RED_RGB);
  });

  it('does not pass through a diagonal line (4-connected)', () => {
    const buf = whiteBuffer(11, 11);
    for (let x = 0; x <= 10; x++) setPixel(buf, x, 10 - x, BLACK_RGB); // anti-diagonal x + y = 10
    const changed = floodFill(buf, 0, 0, RED, PALETTE);

    // pixels with x + y < 10: 1 + 2 + ... + 10 = 55
    expect(changed).toBe(55);
    expect(getPixel(buf, 0, 0)).toEqual(RED_RGB);
    expect(getPixel(buf, 10, 10)).toEqual(WHITE_RGB);
    expect(getPixel(buf, 9, 9)).toEqual(WHITE_RGB);
  });

  it('keeps a separate region untouched', () => {
    const buf = whiteBuffer(21, 8);
    for (let y = 0; y < 8; y++) setPixel(buf, 10, y, BLACK_RGB); // a wall splitting the buffer
    const changed = floodFill(buf, 2, 3, RED, PALETTE);

    expect(changed).toBe(10 * 8);
    expect(getPixel(buf, 9, 7)).toEqual(RED_RGB);
    expect(getPixel(buf, 11, 0)).toEqual(WHITE_RGB);
    expect(getPixel(buf, 20, 7)).toEqual(WHITE_RGB);
  });

  it('recolors a stroke when the tap lands on the stroke', () => {
    const buf = whiteBuffer(12, 12);
    drawSquare(buf, 2, 2, 9, 9, 1);
    const changed = floodFill(buf, 2, 5, BLUE, PALETTE);

    expect(changed).toBe(8 * 8 - 6 * 6); // the 28 pixels of the square outline
    expect(getPixel(buf, 2, 2)).toEqual(BLUE_RGB);
    expect(getPixel(buf, 5, 5)).toEqual(WHITE_RGB); // inside stays white
  });

  it('does nothing when the start already has the fill colour', () => {
    const buf = whiteBuffer(8, 8);
    floodFill(buf, 0, 0, RED, PALETTE);
    const before = Uint8ClampedArray.from(buf.data);

    expect(floodFill(buf, 3, 3, RED, PALETTE)).toBe(0);
    expect(Array.from(buf.data)).toEqual(Array.from(before));
  });

  it('does nothing when the start is outside the buffer', () => {
    const buf = whiteBuffer(8, 8);
    const before = Uint8ClampedArray.from(buf.data);

    for (const [x, y] of [
      [-1, 0],
      [0, -1],
      [8, 0],
      [0, 8],
      [Number.NaN, 2],
      [2, Number.POSITIVE_INFINITY],
    ] as const) {
      expect(floodFill(buf, x, y, RED, PALETTE), `(${x}, ${y})`).toBe(0);
    }
    expect(Array.from(buf.data)).toEqual(Array.from(before));
  });

  it('does nothing for a fill colour that is not in the palette', () => {
    const buf = whiteBuffer(4, 4);
    expect(floodFill(buf, 1, 1, PALETTE.length, PALETTE)).toBe(0);
    expect(floodFill(buf, 1, 1, -1, PALETTE)).toBe(0);
  });

  it('works from the corners and uses the whole-number part of a fractional point', () => {
    const a = whiteBuffer(5, 5);
    expect(floodFill(a, 4, 4, RED, PALETTE)).toBe(25);
    const b = whiteBuffer(5, 5);
    expect(floodFill(b, 0, 0, RED, PALETTE)).toBe(25);
    const c = whiteBuffer(5, 5);
    expect(floodFill(c, 2.9, 3.9, RED, PALETTE)).toBe(25);
  });

  it('fills a blank 588 x 588 canvas (the size of a phone canvas) without overflowing the stack', () => {
    const buf = whiteBuffer(588, 588);
    const changed = floodFill(buf, 300, 300, BLUE, PALETTE);

    expect(changed).toBe(588 * 588);
    expect(getPixel(buf, 0, 0)).toEqual(BLUE_RGB);
    expect(getPixel(buf, 587, 587)).toEqual(BLUE_RGB);
  });

  it('fills a maze-like wall without overflowing the stack', () => {
    // vertical walls with alternating gaps force a long snake-shaped path
    const buf = whiteBuffer(201, 201);
    for (let x = 2; x < 201; x += 4) {
      for (let y = 0; y < 201; y++) {
        const gapAtTop = ((x - 2) / 4) % 2 === 0;
        const isGap = gapAtTop ? y === 0 : y === 200;
        if (!isGap) setPixel(buf, x, y, BLACK_RGB);
      }
    }
    const changed = floodFill(buf, 0, 100, RED, PALETTE);
    const walls = buf.data.length / 4 - changed;

    expect(changed).toBeGreaterThan(20_000);
    expect(walls).toBeGreaterThan(0);
    expect(getPixel(buf, 200, 100)).toEqual(RED_RGB); // reached the far end through the snake
    expect(getPixel(buf, 2, 100)).toEqual(BLACK_RGB); // walls are untouched
  });

  describe('soft stroke edges', () => {
    const SIZE = 61;
    const CENTER = 30;
    const RADIUS = 20;
    const HALF = 1.5;

    /** A black ring with anti-aliased edges: each pixel is white mixed with black by its coverage */
    function softRing(): PixelBuffer {
      const buf = whiteBuffer(SIZE, SIZE);
      for (let y = 0; y < SIZE; y++) {
        for (let x = 0; x < SIZE; x++) {
          const d = Math.hypot(x - CENTER, y - CENTER);
          const coverage = Math.min(1, Math.max(0, HALF + 0.5 - Math.abs(d - RADIUS)));
          const v = Math.round(255 * (1 - coverage));
          setPixel(buf, x, y, [v, v, v]);
        }
      }
      return buf;
    }

    it('leaves no white gap between the filled area and the ring (as exported)', () => {
      const buf = softRing();
      floodFill(buf, CENTER, CENTER, RED, PALETTE);

      for (let y = 0; y < SIZE; y++) {
        for (let x = 0; x < SIZE; x++) {
          const d = Math.hypot(x - CENTER, y - CENTER);
          if (d < RADIUS) {
            const index = quantizePixel(getPixel(buf, x, y), PALETTE);
            expect(index, `pixel (${x}, ${y}) at distance ${d.toFixed(2)} turned white`).not.toBe(
              0,
            );
          }
        }
      }
    });

    it('fills the faint inner edge of the ring, so the colour reaches the stroke', () => {
      const buf = softRing();
      // a pixel just inside the ring whose edge is only 20-40% black (a light gray, white once exported)
      let faint: [number, number] | null = null;
      for (let y = 0; y < SIZE && !faint; y++) {
        for (let x = 0; x < SIZE && !faint; x++) {
          const v = getPixel(buf, x, y)[0];
          if (Math.hypot(x - CENTER, y - CENTER) < RADIUS && v > 150 && v < 200) faint = [x, y];
        }
      }
      expect(faint, 'test setup: a faint edge pixel exists on the inner side').not.toBeNull();
      expect(getPixel(buf, faint![0], faint![1])).not.toEqual(WHITE_RGB);

      floodFill(buf, CENTER, CENTER, RED, PALETTE);
      // it was part of the white area, so it now has the fill colour (a tolerance fill leaves it gray)
      expect(getPixel(buf, faint![0], faint![1])).toEqual(RED_RGB);
    });

    it('does not touch anything outside the ring', () => {
      const buf = softRing();
      const original = Uint8ClampedArray.from(buf.data);
      floodFill(buf, CENTER, CENTER, RED, PALETTE);

      for (let y = 0; y < SIZE; y++) {
        for (let x = 0; x < SIZE; x++) {
          const d = Math.hypot(x - CENTER, y - CENTER);
          if (d > RADIUS + 0.5) {
            const o = (y * SIZE + x) * 4;
            expect(
              [buf.data[o], buf.data[o + 1], buf.data[o + 2]],
              `pixel (${x}, ${y}) outside the ring changed`,
            ).toEqual([original[o], original[o + 1], original[o + 2]]);
          }
        }
      }
    });

    it('keeps the strong part of the ring (mostly black) as it was', () => {
      const buf = softRing();
      const original = Uint8ClampedArray.from(buf.data);
      floodFill(buf, CENTER, CENTER, RED, PALETTE);

      for (let y = 0; y < SIZE; y++) {
        for (let x = 0; x < SIZE; x++) {
          const o = (y * SIZE + x) * 4;
          if (original[o]! < 100) {
            // dark pixels are the stroke (index black) and must not be repainted
            expect(buf.data[o], `dark pixel (${x}, ${y}) was repainted`).toBe(original[o]);
          }
        }
      }
    });
  });
});
