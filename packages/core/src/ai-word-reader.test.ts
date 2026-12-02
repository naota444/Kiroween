import { describe, expect, it } from 'vitest';
import { DEFAULT_MOCK_READINGS, MockAiWordReader } from './ai-word-reader.js';
import { chainLink } from './game/picture-chain.js';

const input = { roomId: 'room-1', imageData: 'AAAA' };

describe('MockAiWordReader', () => {
  it('呼ばれた順に、単語、候補、失敗を返す', async () => {
    const reader = new MockAiWordReader(['cat', ['tiger', 'tree'], null]);
    expect(await reader.read(input)).toEqual({ ok: true, words: ['cat'] });
    expect(await reader.read(input)).toEqual({ ok: true, words: ['tiger', 'tree'] });
    expect(await reader.read(input)).toEqual({ ok: false });
    expect(reader.callCount).toBe(3);
  });
  it('尽きたら、最後の答えを繰り返す', async () => {
    const reader = new MockAiWordReader(['cat', 'tiger']);
    await reader.read(input);
    await reader.read(input);
    expect(await reader.read(input)).toEqual({ ok: true, words: ['tiger'] });
  });
  it('引数なしの列は、隣どうしがつながり、同じ単語がない', async () => {
    const reader = new MockAiWordReader();
    const words: string[] = [];
    for (let i = 0; i < DEFAULT_MOCK_READINGS.length; i += 1) {
      const r = await reader.read(input);
      if (r.ok) words.push(...r.words);
    }
    expect(new Set(words).size).toBe(words.length);
    const seen: string[] = [];
    for (let i = 1; i < words.length; i += 1) {
      seen.push(words[i - 1] as string);
      expect(
        chainLink([words[i - 1] as string], [words[i] as string], words.slice(0, i - 1)).kind,
      ).toBe('ok');
    }
  });
  it('空の列は作れない。乱数と時計を使わない', async () => {
    expect(() => new MockAiWordReader([])).toThrow();
    const random = Math.random;
    Math.random = () => {
      throw new Error('random used');
    };
    try {
      expect(await new MockAiWordReader().read(input)).toMatchObject({ ok: true });
    } finally {
      Math.random = random;
    }
  });
});
