import { describe, expect, it } from 'vitest';
import { AI_DAILY_CAP_DEFAULT, parseAiDailyCap, utcDayKey } from './ai-limits.js';

describe('parseAiDailyCap', () => {
  it.each([
    [undefined, AI_DAILY_CAP_DEFAULT],
    ['', AI_DAILY_CAP_DEFAULT],
    ['-1', AI_DAILY_CAP_DEFAULT],
    ['1.5', AI_DAILY_CAP_DEFAULT],
    ['100001', AI_DAILY_CAP_DEFAULT],
    ['0', 0],
    ['100000', 100_000],
  ])('%j -> %j', (raw, expected) => {
    expect(parseAiDailyCap(raw)).toBe(expected);
  });
});

describe('utcDayKey', () => {
  it('日の境界で日付が切り替わる', () => {
    const next = Date.UTC(2030, 0, 2, 0, 0, 0, 0);
    expect(utcDayKey(next - 1)).toBe('2030-01-01');
    expect(utcDayKey(next)).toBe('2030-01-02');
  });
});
