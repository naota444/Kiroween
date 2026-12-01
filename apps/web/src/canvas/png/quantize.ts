import type { PixelBuffer, Rgb } from './types.js';

/**
 * How far (squared RGB distance) a pixel may be from the straight line between
 * the background and a pen colour and still count as a mix of the two.
 * About 20 per channel-sum; rounding from downscaling stays well below this.
 */
const BLEND_TOLERANCE_SQ = 20 * 20;

/** Squared Euclidean distance between two RGB colours */
function distSq(a: Rgb, b: Rgb): number {
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const db = a[2] - b[2];
  return dr * dr + dg * dg + db * db;
}

/** Index of the palette colour closest to the pixel */
function nearest(pixel: Rgb, palette: readonly Rgb[]): number {
  let best = 0;
  let bestDist = Infinity;
  for (let p = 0; p < palette.length; p++) {
    const d = distSq(pixel, palette[p]!);
    if (d < bestDist) {
      bestDist = d;
      best = p;
    }
  }
  return best;
}

/**
 * If the pixel is a mix of two pen colours (a stroke or a fill touching a stroke of
 * another colour, or two strokes crossing), returns the pen colour with the larger
 * share. Returns `null` when the pixel is not close to the line between any two pen
 * colours.
 *
 * Without this, the in-between colour is rounded to the nearest palette colour, and
 * the middle of black and red is nearer to the bluish gray pen than to either end.
 */
function quantizePenMix(pixel: Rgb, palette: readonly Rgb[]): number | null {
  let bestResidual = Infinity;
  let bestIndex = -1;

  for (let i = 1; i < palette.length; i++) {
    const a = palette[i]!;
    for (let j = i + 1; j < palette.length; j++) {
      const b = palette[j]!;
      const dr = b[0] - a[0];
      const dg = b[1] - a[1];
      const db = b[2] - a[2];
      const lenSq = dr * dr + dg * dg + db * db;
      if (lenSq === 0) continue;

      const t = Math.min(
        1,
        Math.max(
          0,
          ((pixel[0] - a[0]) * dr + (pixel[1] - a[1]) * dg + (pixel[2] - a[2]) * db) / lenSq,
        ),
      );
      const residual = distSq(pixel, [a[0] + t * dr, a[1] + t * dg, a[2] + t * db]);
      if (residual < bestResidual) {
        bestResidual = residual;
        bestIndex = t >= 0.5 ? j : i;
      }
    }
  }

  return bestIndex !== -1 && bestResidual <= BLEND_TOLERANCE_SQ ? bestIndex : null;
}

/**
 * Maps one pixel to a palette index.
 *
 * The soft edge of a stroke is a mix of the pen colour and the white background.
 * Rounding it to the nearest palette colour can pick a different colour (a
 * half-red edge is closer to gray than to white). So the pixel is treated as
 * `background + t * (pen - background)`: the pen colour that explains the pixel
 * best is chosen, and the pixel becomes that pen colour when it is at least half
 * pen (t >= 0.5), otherwise the background.
 * A mix of two pen colours (see `quantizePenMix`) becomes the colour with the larger
 * share. A pixel that matches neither falls back to the nearest colour.
 */
export function quantizePixel(pixel: Rgb, palette: readonly Rgb[]): number {
  const bg = palette[0]!;
  let bestIndex = -1;
  let bestResidual = Infinity;
  let bestT = 0;

  for (let i = 1; i < palette.length; i++) {
    const pen = palette[i]!;
    const dr = pen[0] - bg[0];
    const dg = pen[1] - bg[1];
    const db = pen[2] - bg[2];
    const lenSq = dr * dr + dg * dg + db * db;
    if (lenSq === 0) continue;

    const t = Math.min(
      1,
      Math.max(
        0,
        ((pixel[0] - bg[0]) * dr + (pixel[1] - bg[1]) * dg + (pixel[2] - bg[2]) * db) / lenSq,
      ),
    );
    const residual = distSq(pixel, [bg[0] + t * dr, bg[1] + t * dg, bg[2] + t * db]);
    if (residual < bestResidual) {
      bestResidual = residual;
      bestIndex = i;
      bestT = t;
    }
  }

  if (bestIndex !== -1 && bestResidual <= BLEND_TOLERANCE_SQ) {
    return bestT >= 0.5 ? bestIndex : 0;
  }
  return quantizePenMix(pixel, palette) ?? nearest(pixel, palette);
}

/**
 * Maps every pixel in `src` to a palette index. `palette[0]` is the background (white).
 * Returns a Uint8Array of length `width * height`.
 */
export function quantizeToPalette(src: PixelBuffer, palette: readonly Rgb[]): Uint8Array {
  const n = src.width * src.height;
  const indices = new Uint8Array(n);

  for (let i = 0; i < n; i++) {
    const offset = i * 4;
    const pixel: Rgb = [src.data[offset]!, src.data[offset + 1]!, src.data[offset + 2]!];
    indices[i] = quantizePixel(pixel, palette);
  }

  return indices;
}
