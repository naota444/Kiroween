import { describe, expect, it } from 'vitest';
import {
  CONDITION_PROMPTS,
  SECRET_WORDS,
  THEME_PROMPTS,
  pickPrompt,
  pickSecretWord,
  type SecretWordEntry,
} from './content.js';
import { containsBannedWord, normalizeAnswer } from './text.js';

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

describe('秘密の言葉の一覧(SECRET_WORDS)', () => {
  const variants = (entry: SecretWordEntry): string[] => [entry.word, ...entry.aliases];

  it('50 個以上ある', () => {
    expect(SECRET_WORDS.length).toBeGreaterThanOrEqual(50);
  });

  it('各言葉に Alias が1つ以上ある', () => {
    for (const entry of SECRET_WORDS)
      expect(entry.aliases.length, entry.word).toBeGreaterThanOrEqual(1);
  });

  it('言葉と Alias を整形しても空にならない', () => {
    for (const entry of SECRET_WORDS) {
      for (const text of variants(entry)) expect(normalizeAnswer(text), text).not.toBe('');
    }
  });

  it('整形したあと、言葉と Alias が重複しない(同じ言葉の中でも、ほかの言葉との間でも)', () => {
    const normalized = SECRET_WORDS.flatMap((entry) => variants(entry).map(normalizeAnswer));
    const seen = new Set<string>();
    for (const text of normalized) {
      expect(seen.has(text), text).toBe(false);
      seen.add(text);
    }
  });

  it('言葉と Alias に、禁止語が含まれない', () => {
    for (const entry of SECRET_WORDS) {
      for (const text of variants(entry)) expect(containsBannedWord(text), text).toBe(false);
    }
  });

  it('Property 8: 言葉も Alias も、大文字や全角で答えても、同じ整形の結果になる(正解になる)', () => {
    for (const entry of SECRET_WORDS) {
      for (const text of variants(entry)) {
        const expected = normalizeAnswer(text);
        expect(normalizeAnswer(text.toUpperCase()), text).toBe(expected);
        expect(normalizeAnswer(` ${Array.from(text).join(' ')} `), text).toBe(expected);
        expect(normalizeAnswer(text.normalize('NFKC')), text).toBe(expected);
      }
    }
  });

  it('pickSecretWord: 一覧から選び、0 で最初、1 に近いと最後。範囲外は端に収める', () => {
    expect(pickSecretWord(() => 0.3)).toBe(SECRET_WORDS[Math.floor(0.3 * SECRET_WORDS.length)]);
    expect(pickSecretWord(() => 0)).toBe(SECRET_WORDS[0]);
    expect(pickSecretWord(() => 0.999999)).toBe(SECRET_WORDS.at(-1));
    expect(pickSecretWord(() => -1)).toBe(SECRET_WORDS[0]);
    expect(pickSecretWord(() => 9)).toBe(SECRET_WORDS.at(-1));
  });
});
