import { describe, expect, it } from 'vitest';
import { MAX_AI_TEXT_LENGTH } from './messages.js';
import {
  DEFAULT_MOCK_JUDGE_REASONS,
  MockAiJudge,
  cleanJudgeReason,
  type AiJudgeInput,
} from './ai-judge.js';

const input = (ids: string[], prompt = 'a cat', roomId = 'room-1'): AiJudgeInput => ({
  roomId,
  prompt,
  images: ids.map((id) => ({ id, imageData: 'AAAA' })),
});

describe('MockAiJudge', () => {
  it('入力から決まる。同じ入力なら、何度呼んでも同じ1人を選び、reason は固定の一覧から', async () => {
    const judge = new MockAiJudge();
    const first = await judge.judge(input(['d1', 'd2', 'd3']));
    const second = await new MockAiJudge().judge(input(['d1', 'd2', 'd3']));
    expect(first).toEqual(second);
    expect(first.ok && ['d1', 'd2', 'd3'].includes(first.winnerId)).toBe(true);
    expect(first.ok && DEFAULT_MOCK_JUDGE_REASONS.includes(first.reason)).toBe(true);
  });
  it('乱数と時計を使わない', async () => {
    const random = Math.random;
    const now = Date.now;
    Math.random = () => {
      throw new Error('random used');
    };
    Date.now = () => {
      throw new Error('clock used');
    };
    try {
      expect(await new MockAiJudge().judge(input(['x', 'y']))).toMatchObject({ ok: true });
    } finally {
      Math.random = random;
      Date.now = now;
    }
  });
  it('roomId は結果に影響しない(ログ用)。お題か id が変わると選びが変わりうる', async () => {
    const judge = new MockAiJudge();
    const a = await judge.judge(input(['d1', 'd2'], 'a cat', 'r1'));
    const b = await judge.judge(input(['d1', 'd2'], 'a cat', 'r2'));
    expect(a).toEqual(b);
    const picks = new Set<string>();
    for (let i = 0; i < 20; i += 1) {
      const r = await judge.judge(input([`a${i}`, 'b'], 'a cat'));
      if (r.ok) picks.add(r.winnerId === 'b' ? 'b' : 'a');
    }
    expect(picks.size).toBe(2);
  });
  it('絵が0枚なら ok: false。1枚ならその絵', async () => {
    const judge = new MockAiJudge();
    expect(await judge.judge(input([]))).toEqual({ ok: false });
    expect(await judge.judge(input(['only']))).toMatchObject({ ok: true, winnerId: 'only' });
  });
  it('固定の一覧は、すべて MAX_AI_TEXT_LENGTH 以内の1行。長すぎる一覧と空の一覧は作れない', () => {
    for (const r of DEFAULT_MOCK_JUDGE_REASONS) {
      expect([...r].length).toBeLessThanOrEqual(MAX_AI_TEXT_LENGTH);
      expect(r).not.toMatch(/\n/);
    }
    expect(() => new MockAiJudge([])).toThrow();
    expect(() => new MockAiJudge(['x'.repeat(MAX_AI_TEXT_LENGTH + 1)])).toThrow();
  });
});

describe('cleanJudgeReason', () => {
  it('空白を1つにして1行にし、長さを切る。空になるなら null', () => {
    expect(cleanJudgeReason('  Nice \n\n  colors!  ')).toBe('Nice colors!');
    expect([...(cleanJudgeReason('a'.repeat(100)) ?? '')]).toHaveLength(MAX_AI_TEXT_LENGTH);
    expect(cleanJudgeReason(' \n\t ')).toBeNull();
  });
});
