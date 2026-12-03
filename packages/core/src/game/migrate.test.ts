import { describe, expect, it } from 'vitest';
import { parseServerMessage } from '../parser.js';
import { reduceGame } from './index.js';
import { migrateGame } from './migrate.js';
import { keys, makeCtx } from './test-support.js';
import type { GameData } from './types.js';
import { toGameView } from './view.js';

// プレイテスト 4: naming(描いたつもりの入力)はやめた。保存された naming は finished に読み替える(Property 32)
const [a, b] = keys(2) as [string, string];

/** プレイテスト 4 より前に、naming の場面で保存された picture_chain(古い形なので、型を外して作る) */
function storedNaming(): GameData {
  return {
    phase: 'playing',
    version: 11,
    involved: [a, b],
    stepStartedAt: 1_000,
    order: [a, b],
    mode: 'picture_chain',
    cursor: 1,
    step: 'naming',
    limit: 6,
    left: [],
    drawings: ['d0', 'd1', 'd2'],
    drawers: [a, b, a],
    candidates: [['cat'], ['tiger', 'tree'], null],
    readings: ['cat', 'tiger', null],
    linkedFrom: [null, 'cat', null],
    intents: ['a cat', null, null],
    end: { reason: 'broken', turn: 2 },
  } as unknown as GameData;
}

describe('migrateGame: 保存された naming(Property 32)', () => {
  it('finished に読み替える。version は同じ。Reading、つながり、終わった理由は残り、intent はすべて null', () => {
    const game = migrateGame(storedNaming());
    expect(game).toMatchObject({
      phase: 'finished',
      mode: 'picture_chain',
      version: 11,
      result: {
        winners: [],
        panels: ['d0', 'd1', 'd2'],
        chain: {
          end: { reason: 'broken', turn: 2 },
          unread: 1,
          turns: [
            { drawingId: 'd0', drawer: a, intent: null, reading: 'cat', linked: null },
            {
              drawingId: 'd1',
              drawer: b,
              intent: null,
              reading: 'tiger',
              linkedFrom: 'cat',
              candidates: ['tiger', 'tree'],
              linked: true,
            },
            { drawingId: 'd2', drawer: a, intent: null, reading: null, linked: false },
          ],
        },
      },
    });
    expect(JSON.stringify(game)).not.toContain('a cat');
  });

  it('reduceGame の入口でも読み替える(comment は wrong_phase、Stay は受け付ける)', () => {
    const comment = reduceGame(
      storedNaming(),
      { type: 'comment', by: a, text: 'x', commentId: 'c' },
      makeCtx(),
    );
    expect(comment).toEqual({ ok: false, error: 'wrong_phase' });
    const stay = reduceGame(storedNaming(), { type: 'stay', by: a, humans: 2 }, makeCtx());
    expect(stay).toMatchObject({ ok: true, state: { phase: 'finished', stay: [a] } });
  });

  it('toGameView は finished として見せ、Intent を出さない', () => {
    const view = toGameView(storedNaming(), 2);
    expect(view).toMatchObject({ phase: 'finished', step: null, mode: 'picture_chain' });
    expect(view.result?.chain?.turns.every((t) => t.intent === null)).toBe(true);
  });

  it('保存された finished の結果に Intent が残っていても、View では null にする', () => {
    const migrated = migrateGame(storedNaming());
    if (migrated.phase !== 'finished' || !migrated.result.chain) throw new Error('not finished');
    const withIntent: GameData = {
      ...migrated,
      result: {
        ...migrated.result,
        chain: {
          ...migrated.result.chain,
          turns: migrated.result.chain.turns.map((t) => ({ ...t, intent: 'old intent' })),
        },
      },
    };
    const view = toGameView(withIntent, 2);
    expect(JSON.stringify(view)).not.toContain('old intent');
  });

  it('古い形(word / draw)の playing も、古い言葉を Intent の代わりに出さない', () => {
    const old = {
      phase: 'playing',
      version: 3,
      involved: [a, b],
      stepStartedAt: 1_000,
      order: [a, b],
      mode: 'picture_chain',
      cursor: 1,
      step: 'draw',
      drawings: ['d0'],
      words: ['りんご', 'ごりら'],
    } as unknown as GameData;
    const game = migrateGame(old);
    expect(game.phase).toBe('finished');
    expect(JSON.stringify(game)).not.toMatch(/りんご|ごりら/);
  });

  it('パーサーは、step が naming の Game_View を今までどおり読める(契約は残す)', () => {
    const view = { ...toGameView(storedNaming(), 2), phase: 'playing', step: 'naming' };
    const parsed = parseServerMessage(JSON.stringify({ type: 'game_state', roomId: 'r1', view }));
    expect(parsed.ok).toBe(true);
  });
});
