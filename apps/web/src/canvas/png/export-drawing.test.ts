// @vitest-environment node
import { MAX_IMAGE_DATA_CHARS } from '@doodle-nearby/core';
import { describe, expect, it } from 'vitest';
import { floodFill } from '../fill.js';
import { PALETTE, PEN_COLORS } from '../palette.js';
import { exportDrawing } from './export-drawing.js';
import { base64ToBytes, decodeIndexedPng } from './png-test-helpers.js';
import type { PixelBuffer } from './types.js';

function solidBuffer(width: number, height: number, r: number, g: number, b: number): PixelBuffer {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    data[i * 4] = r;
    data[i * 4 + 1] = g;
    data[i * 4 + 2] = b;
    data[i * 4 + 3] = 255;
  }
  return { data, width, height };
}

describe('exportDrawing', () => {
  it('returns blank for an all-white input', () => {
    const src = solidBuffer(100, 100, 255, 255, 255);
    expect(exportDrawing(src, PALETTE)).toEqual({ ok: false, reason: 'blank' });
  });

  it('returns ok:true for a single black pixel', () => {
    // 1×1 black pixel — definitely not blank, definitely fits
    const data = new Uint8ClampedArray([0, 0, 0, 255]);
    const src: PixelBuffer = { data, width: 1, height: 1 };
    const result = exportDrawing(src, PALETTE);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(typeof result.imageData).toBe('string');
      expect(result.imageData.length).toBeGreaterThan(0);
    }
  });

  it('returns ok:true with imageData within maxChars', () => {
    const src = solidBuffer(100, 100, 0, 0, 0); // solid black
    const result = exportDrawing(src, PALETTE);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.imageData.length).toBeLessThanOrEqual(30_000);
    }
  });

  it('returns too_large when maxChars is tiny', () => {
    const src = solidBuffer(100, 100, 0, 0, 0);
    const result = exportDrawing(src, PALETTE, 10);
    expect(result).toEqual({ ok: false, reason: 'too_large' });
  });
});

// ---------------------------------------------------------------------------
// Property 19: 縮小後の大きさ
// PNG の署名・IHDR の幅・高さが 512 以下、元の縦横比が 1px 以内で保たれること
// ---------------------------------------------------------------------------

describe('Property 19: 縮小後の大きさ', () => {
  const cases: Array<{ label: string; w: number; h: number }> = [
    { label: '幅だけ512超 (1000×100)', w: 1000, h: 100 },
    { label: '高さだけ512超 (100×1000)', w: 100, h: 1000 },
    { label: '両方512超 (1000×800)', w: 1000, h: 800 },
    { label: '512以下 (300×200) — 拡大されない', w: 300, h: 200 },
    { label: '極端な横長 (2000×50)', w: 2000, h: 50 },
    { label: '極端な縦長 (50×2000)', w: 50, h: 2000 },
  ];

  for (const { label, w, h } of cases) {
    it(label, () => {
      // 市松模様（白と黒を交互）にして、縮小後も必ず黒が残るようにする
      const src = solidBuffer(w, h, 255, 255, 255);
      for (let i = 0; i < w * h; i++) {
        if (i % 2 === 0) {
          src.data[i * 4] = 0;
          src.data[i * 4 + 1] = 0;
          src.data[i * 4 + 2] = 0;
        }
      }

      const result = exportDrawing(src, PALETTE);
      expect(result.ok).toBe(true);
      if (!result.ok) return;

      const { width: outW, height: outH } = decodeIndexedPng(base64ToBytes(result.imageData));

      // 幅・高さが 512 以下
      expect(outW).toBeLessThanOrEqual(512);
      expect(outH).toBeLessThanOrEqual(512);

      // 512 以下の元は拡大されない
      if (w <= 512 && h <= 512) {
        expect(outW).toBe(w);
        expect(outH).toBe(h);
      }

      // 縦横比が元と 1px 以内で一致する
      const originalRatio = w / h;
      const outputRatio = outW / outH;
      const tolerance = Math.max(1 / outH, 1 / outW); // 1px の誤差
      expect(Math.abs(originalRatio - outputRatio)).toBeLessThanOrEqual(
        originalRatio * tolerance + 0.01,
      );
    });
  }
});

// ---------------------------------------------------------------------------
// Property 20: 絵の書き出し
// ペンの8色と白だけの画素で imageData が MAX_IMAGE_DATA_CHARS 以下になること
// ---------------------------------------------------------------------------

describe('Property 20: 絵の書き出し', () => {
  PEN_COLORS.forEach((name, k) => {
    const index = k + 1;

    it(`${name}: a solid 512×512 drawing fits and every pixel keeps its palette index`, () => {
      const [r, g, b] = PALETTE[index]!;
      const result = exportDrawing(solidBuffer(512, 512, r, g, b), PALETTE);
      expect(result.ok, `${name} should export ok`).toBe(true);
      if (!result.ok) return;

      expect(result.imageData.length).toBeLessThanOrEqual(MAX_IMAGE_DATA_CHARS);
      const decoded = decodeIndexedPng(base64ToBytes(result.imageData));
      expect(decoded.indices.every((v) => v === index)).toBe(true);
    });
  });

  it('writes a 4-bit PNG whose indices are all inside the palette', () => {
    // 黒と白の縞(2 色以上を含む絵)
    const src = solidBuffer(64, 64, 255, 255, 255);
    for (let y = 0; y < 64; y++) {
      for (let x = 0; x < 64; x++) {
        if (x % 8 < 4) {
          const o = (y * 64 + x) * 4;
          src.data[o] = 0;
          src.data[o + 1] = 0;
          src.data[o + 2] = 0;
        }
      }
    }
    const result = exportDrawing(src, PALETTE);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const decoded = decodeIndexedPng(base64ToBytes(result.imageData));
    expect(decoded.depth).toBe(4);
    expect(decoded.palette).toHaveLength(PALETTE.length);
    for (const v of decoded.indices) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(PALETTE.length);
    }
  });

  it('even a noisy worst-case drawing in all 8 colours fits by shrinking', () => {
    // どの画素も 9 色のどれかをでたらめに取る絵。圧縮がほとんど効かない最悪の場合
    const size = 512;
    const src = solidBuffer(size, size, 255, 255, 255);
    let s = 7;
    for (let i = 0; i < size * size; i++) {
      s = (s * 1103515245 + 12345) & 0x7fffffff;
      const [r, g, b] = PALETTE[s % PALETTE.length]!;
      src.data[i * 4] = r;
      src.data[i * 4 + 1] = g;
      src.data[i * 4 + 2] = b;
    }
    const result = exportDrawing(src, PALETTE);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.imageData.length).toBeLessThanOrEqual(MAX_IMAGE_DATA_CHARS);
    expect(result.width).toBeLessThanOrEqual(512);
  });
});

// ---------------------------------------------------------------------------
// 塗りつぶした絵の書き出し
// ---------------------------------------------------------------------------

describe('塗りつぶした絵の書き出し', () => {
  it('塗った色と線の間に白い隙間がなく、30,000 文字以内に収まる', () => {
    const size = 512;
    const center = 256;
    const radius = 180;
    const red = PEN_COLORS.indexOf('red') + 1;

    // なめらかな縁の黒い輪(縁は白と黒の混ざり)を描き、中を赤で塗る
    const src = solidBuffer(size, size, 255, 255, 255);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const d = Math.hypot(x - center, y - center);
        const coverage = Math.min(1, Math.max(0, 2 - Math.abs(d - radius)));
        const v = Math.round(255 * (1 - coverage));
        const o = (y * size + x) * 4;
        src.data[o] = v;
        src.data[o + 1] = v;
        src.data[o + 2] = v;
      }
    }
    expect(floodFill(src, center, center, red, PALETTE)).toBeGreaterThan(100_000);

    const result = exportDrawing(src, PALETTE);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.imageData.length).toBeLessThanOrEqual(MAX_IMAGE_DATA_CHARS);

    const decoded = decodeIndexedPng(base64ToBytes(result.imageData));
    expect(decoded.width).toBe(size); // 512 以下なので縮小されない
    expect(decoded.indices[center * size + center]).toBe(red);

    // 輪の内側に、白(番号 0)の画素が1つもない
    let whiteInside = 0;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (Math.hypot(x - center, y - center) < radius && decoded.indices[y * size + x] === 0) {
          whiteInside++;
        }
      }
    }
    expect(whiteInside).toBe(0);

    // 黒い輪と赤の境目が、使っていない灰色(番号 2)にならない
    const gray = PEN_COLORS.indexOf('gray') + 1;
    expect(decoded.indices.filter((v) => v === gray)).toHaveLength(0);
  });
});
