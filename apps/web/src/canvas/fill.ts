import { quantizePixel } from './png/quantize.js';
import type { PixelBuffer, Rgb } from './png/types.js';

/**
 * Paint-bucket fill.
 *
 * Replaces the area around (`startX`, `startY`) with `palette[fillIndex]`, editing
 * `buf.data` in place. The area is the set of pixels connected to the start pixel
 * (up, down, left, right) that, when the drawing is exported, get the same palette
 * index as the start pixel.
 *
 * Using the export's own rule (`quantizePixel`) keeps the filled area equal to what
 * is sent. The soft edge of a stroke is a mix of the pen colour and white; the half
 * of it that is mostly white counts as white, so it is filled and no white gap is
 * left between the new colour and the stroke. A per-channel tolerance cannot do this:
 * it leaves the faint edge of a black stroke unfilled, and that edge turns white when
 * the drawing is reduced to the palette.
 *
 * Uses a scanline queue (no recursion), so a full 512 x 512 canvas cannot overflow
 * the call stack. Each pixel is filled at most once.
 *
 * @param palette `palette[0]` is the background (white), as for `quantizeToPalette`
 * @returns the number of pixels changed (0 when the start is outside the buffer or
 *   already has the fill colour's palette index)
 */
export function floodFill(
  buf: PixelBuffer,
  startX: number,
  startY: number,
  fillIndex: number,
  palette: readonly Rgb[],
): number {
  const { data, width, height } = buf;
  const sx = Math.floor(startX);
  const sy = Math.floor(startY);
  // `!(a && b)` also rejects NaN
  if (!(sx >= 0 && sx < width && sy >= 0 && sy < height)) return 0;
  const fill = palette[fillIndex];
  if (!fill) return 0;

  const indexAt = (p: number): number =>
    quantizePixel([data[p * 4]!, data[p * 4 + 1]!, data[p * 4 + 2]!], palette);

  const target = indexAt(sy * width + sx);
  if (target === fillIndex) return 0;

  const visited = new Uint8Array(width * height);
  const inArea = (p: number): boolean => visited[p] === 0 && indexAt(p) === target;

  // Flat pairs: x, y, x, y, ...
  const stack: number[] = [sx, sy];
  let filled = 0;

  while (stack.length > 0) {
    const y = stack.pop()!;
    const x = stack.pop()!;
    const row = y * width;
    if (!inArea(row + x)) continue;

    let left = x;
    while (left > 0 && inArea(row + left - 1)) left--;
    let right = x;
    while (right < width - 1 && inArea(row + right + 1)) right++;

    for (let i = left; i <= right; i++) {
      const p = row + i;
      visited[p] = 1;
      data[p * 4] = fill[0];
      data[p * 4 + 1] = fill[1];
      data[p * 4 + 2] = fill[2];
      data[p * 4 + 3] = 255;
    }
    filled += right - left + 1;

    // Queue one start per run of area pixels in the rows above and below the span
    for (const ny of [y - 1, y + 1]) {
      if (ny < 0 || ny >= height) continue;
      const nrow = ny * width;
      let inRun = false;
      for (let i = left; i <= right; i++) {
        if (inArea(nrow + i)) {
          if (!inRun) {
            stack.push(i, ny);
            inRun = true;
          }
        } else {
          inRun = false;
        }
      }
    }
  }

  return filled;
}
