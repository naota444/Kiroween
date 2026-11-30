// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { PALETTE, PEN_COLORS, PEN_COLOR_RGB, WHITE } from './palette.js';
import { bitDepthFor } from './png/encode-indexed-png.js';
import type { Rgb } from './png/types.js';

/** Squared distance from `p` to the segment between white and `pen` (the mixes of the two) */
function residualToBlendLine(p: Rgb, pen: Rgb): number {
  const d = [pen[0] - WHITE[0], pen[1] - WHITE[1], pen[2] - WHITE[2]] as const;
  const lenSq = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
  const t = Math.min(
    1,
    Math.max(
      0,
      ((p[0] - WHITE[0]) * d[0] + (p[1] - WHITE[1]) * d[1] + (p[2] - WHITE[2]) * d[2]) / lenSq,
    ),
  );
  const q: Rgb = [WHITE[0] + t * d[0], WHITE[1] + t * d[1], WHITE[2] + t * d[2]];
  return (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;
}

describe('palette', () => {
  it('has 8 pen colours and a 9-colour palette that starts with white', () => {
    expect(PEN_COLORS).toHaveLength(8);
    expect(PALETTE).toHaveLength(9);
    expect(PALETTE[0]).toEqual(WHITE);
  });

  it('lists the pen colours after white in PEN_COLORS order', () => {
    PEN_COLORS.forEach((name, i) => {
      expect(PALETTE[i + 1]).toEqual(PEN_COLOR_RGB[name]);
    });
  });

  it('has no duplicate colours', () => {
    const keys = PALETTE.map((c) => c.join(','));
    expect(new Set(keys).size).toBe(PALETTE.length);
  });

  it('needs a 4-bit PNG', () => {
    expect(bitDepthFor(PALETTE.length)).toBe(4);
  });

  // The soft edge of a pen stroke is a mix of the pen colour and white. If another pen
  // colour sat on that mix, the edge could be turned into the wrong colour.
  it('has no pen colour that lies on the white-to-pen mix of another pen colour', () => {
    const tolerance = 20 * 20; // keep in step with BLEND_TOLERANCE_SQ in quantize.ts
    for (const a of PEN_COLORS) {
      for (const b of PEN_COLORS) {
        if (a === b) continue;
        const residual = residualToBlendLine(PEN_COLOR_RGB[b], PEN_COLOR_RGB[a]);
        expect(residual, `${b} is too close to the white-${a} mix`).toBeGreaterThan(tolerance);
      }
    }
  });
});
