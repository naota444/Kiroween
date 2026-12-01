import { describe, expect, it } from 'vitest';
import { pickBotDrawing, type BotDrawingAsset } from './bot-drawing-picker.js';

const prepared: BotDrawingAsset[] = [
  { imageData: 'p0', subject: 'cat' },
  { imageData: 'p1', subject: 'dog' },
  { imageData: 'p2', subject: 'cat' },
  { imageData: 'p3', subject: 'tree' },
];

describe('pickBotDrawing', () => {
  it('chooses among matching drawings', () => {
    expect(pickBotDrawing('cat', prepared, () => 0).imageData).toBe('p0');
    expect(pickBotDrawing('cat', prepared, () => 0.999999).imageData).toBe('p2');
  });

  it('falls back to all drawings when nothing matches', () => {
    expect(pickBotDrawing('sun', prepared, () => 0).imageData).toBe('p0');
    expect(pickBotDrawing('sun', prepared, () => 0.999999).imageData).toBe('p3');
  });

  it('chooses among all drawings when subject is null', () => {
    expect(pickBotDrawing(null, prepared, () => 0.5).imageData).toBe('p2');
  });

  it('stays in range for random just below 1', () => {
    expect(pickBotDrawing(null, prepared, () => 0.999999)).toBe(prepared[3]);
  });

  it('throws a clear error for an empty list', () => {
    expect(() => pickBotDrawing(null, [], () => 0)).toThrow(/at least one drawing/);
  });
  it.each(['umbrella', 'balloon', 'apple', 'bird', 'rocket'] as const)(
    'finds a drawing of the new subject %s',
    (subject) => {
      const withNew: BotDrawingAsset[] = [...prepared, { imageData: `n-${subject}`, subject }];
      expect(pickBotDrawing(subject, withNew, () => 0).imageData).toBe(`n-${subject}`);
      expect(pickBotDrawing(subject, withNew, () => 0.999999).imageData).toBe(`n-${subject}`);
    },
  );
});
