import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BOT_DRAWINGS } from './bot-drawings/index.js';
import { MAX_IMAGE_DATA_CHARS } from './messages.js';
import { isAcceptableForAi } from './png-guard.js';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

describe('BOT_DRAWINGS (the prepared drawings of the bot)', () => {
  it('has at least 8 drawings that cover at least 6 different subjects', () => {
    expect(BOT_DRAWINGS.length).toBeGreaterThanOrEqual(8);
    expect(new Set(BOT_DRAWINGS.map((d) => d.subject)).size).toBeGreaterThanOrEqual(6);
  });

  it('never uses "other" as a subject (a subject is a real tag)', () => {
    expect(BOT_DRAWINGS.some((d) => (d.subject as string) === 'other')).toBe(false);
  });

  it('keeps every drawing within the drawing size limits and a PNG', () => {
    for (const drawing of BOT_DRAWINGS) {
      expect(drawing.imageData.length).toBeLessThanOrEqual(MAX_IMAGE_DATA_CHARS);
      expect(isAcceptableForAi(drawing.imageData)).toBe(true); // PNG で、縦横が 1〜512px
      expect(Buffer.from(drawing.imageData, 'base64').subarray(0, 8).equals(PNG_SIGNATURE)).toBe(
        true,
      );
    }
  });

  it('has no drawing twice', () => {
    expect(new Set(BOT_DRAWINGS.map((d) => d.imageData)).size).toBe(BOT_DRAWINGS.length);
  });

  it('is not reachable from the main entry point of packages/core (it stays out of the web bundle)', () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const main = readFileSync(path.join(here, 'index.ts'), 'utf8');
    expect(main).not.toMatch(/bot-drawings/);
  });
});
