import { describe, expect, it } from 'vitest';
import { CONDITION_PROMPTS, THEME_PROMPTS, pickPrompt } from './content.js';

describe.each([
  ['お題(theme_contest)', THEME_PROMPTS, 30],
  ['条件(find_the_one)', CONDITION_PROMPTS, 20],
])('%s の一覧', (_name, list, minCount) => {
  it(`${minCount} 個以上ある`, () => {
    expect(list.length).toBeGreaterThanOrEqual(minCount);
  });

  it('空の項目がなく、重複がなく、前後に空白がない', () => {
    for (const item of list) {
      expect(item.trim()).toBe(item);
      expect(item.length).toBeGreaterThan(0);
    }
    expect(new Set(list.map((item) => item.toLowerCase())).size).toBe(list.length);
  });
});

describe('pickPrompt', () => {
  it('モードごとの一覧から選ぶ', () => {
    expect(THEME_PROMPTS).toContain(pickPrompt('theme_contest', () => 0.3));
    expect(CONDITION_PROMPTS).toContain(pickPrompt('find_the_one', () => 0.3));
  });

  it('random が 0 のとき最初、1 に近いとき最後。範囲外は端に収める', () => {
    expect(pickPrompt('theme_contest', () => 0)).toBe(THEME_PROMPTS[0]);
    expect(pickPrompt('theme_contest', () => 0.999999)).toBe(THEME_PROMPTS.at(-1));
    expect(pickPrompt('theme_contest', () => -1)).toBe(THEME_PROMPTS[0]);
    expect(pickPrompt('theme_contest', () => 5)).toBe(THEME_PROMPTS.at(-1));
  });
});
