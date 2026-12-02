import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { MIN_HUMANS, ROOM_MODES, SKIP_AFTER_MS } from '../room-modes.js';
import { decideStartMode, reduceGame } from './index.js';
import { ALL_MODES, LOBBY, keys, makeCtx, randomStartingWith, storyActor } from './test-support.js';
import type { GameData, PlayerKey, Reduced } from './types.js';

function started(players: PlayerKey[], ctx = makeCtx()): GameData {
  const result = reduceGame(LOBBY, { type: 'start', players }, ctx);
  if (!result.ok) throw new Error(`start failed: ${result.error}`);
  return result.state;
}

const okState = (r: Reduced): GameData => {
  if (!r.ok) throw new Error(`expected ok, got ${r.error}`);
  return r.state;
};

const finishedStory: GameData = {
  phase: 'finished',
  mode: 'story',
  version: 3,
  involved: keys(4),
  result: { winners: [], scores: null, tally: null, panels: [], words: null, links: null },
};

describe('reduceGame: start', () => {
  it('lobby から playing へ。version が 1 増え、順番は人の並べ替えで、モードが入る', () => {
    const players = keys(4);
    const state = started(players);
    expect(state).toMatchObject({ phase: 'playing', version: 1, mode: 'story', cursor: 0 });
    if (state.phase !== 'playing') throw new Error('not playing');
    expect([...state.order].sort()).toEqual([...players].sort());
    expect(state.involved).toEqual(players);
    expect(state.stepStartedAt).toBe(1_000);
  });

  it('人が2人でも始まる(MIN_HUMANS は 2)', () => {
    expect(MIN_HUMANS).toBe(2);
    expect(started(keys(2))).toMatchObject({ phase: 'playing', mode: 'story' });
  });

  it('人が MIN_HUMANS 未満なら not_enough_players で、状態は変えない', () => {
    for (const players of [[], keys(1)]) {
      expect(reduceGame(LOBBY, { type: 'start', players }, makeCtx())).toEqual({
        ok: false,
        error: 'not_enough_players',
      });
    }
  });

  it('乱数で順番が決まる(同じ乱数なら同じ順番)', () => {
    const a = started(keys(5), makeCtx({ random: () => 0 }));
    const b = started(keys(5), makeCtx({ random: () => 0 }));
    const c = started(keys(5), makeCtx({ random: () => 0.99 }));
    expect(a).toEqual(b);
    expect(a.phase === 'playing' && c.phase === 'playing' && a.order).not.toEqual(
      c.phase === 'playing' && c.order,
    );
  });

  it('lobby 以外では wrong_phase で、状態を変えない', () => {
    const playing = started(keys(4));
    for (const state of [playing, finishedStory]) {
      expect(reduceGame(state, { type: 'start', players: keys(4) }, makeCtx())).toEqual({
        ok: false,
        error: 'wrong_phase',
      });
    }
  });

  // Feature: room-modes, Property 2: 開始の条件と順番
  it('Property 2: start は lobby で、人が2人以上のときだけ成功し、order は人の並べ替え', () => {
    const playing = started(keys(4));
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 8 }),
        fc.double({ min: 0, max: 0.999999, noNaN: true }),
        (n, random) => {
          const players = keys(n);
          const ctx = makeCtx({ random: () => random, enabledModes: ALL_MODES });
          const result = reduceGame(LOBBY, { type: 'start', players }, ctx);
          expect(result.ok).toBe(n >= MIN_HUMANS);
          if (!result.ok) {
            expect(result.error).toBe('not_enough_players');
            return;
          }
          if (result.state.phase !== 'playing') throw new Error('not playing');
          expect([...result.state.order].sort()).toEqual([...players].sort());
          expect(ROOM_MODES).toContain(result.state.mode);
          expect(reduceGame(playing, { type: 'start', players }, ctx).ok).toBe(false);
        },
      ),
      { numRuns: 200 },
    );
  });
});

describe('reduceGame: start でのモードの決定', () => {
  const sweep = (steps: number, humans?: number) => {
    const counts = new Map<string, number>();
    for (let k = 0; k < steps; k += 1) {
      const ctx = makeCtx({ random: randomStartingWith(k / steps), enabledModes: ALL_MODES });
      const mode = decideStartMode(ctx, humans);
      if (mode !== null) counts.set(mode, (counts.get(mode) ?? 0) + 1);
    }
    return counts;
  };
  it('人数で絞らなければ、乱数を動かすと5つが同じ数ずつ選ばれる', () => {
    const counts = sweep(500);
    expect(counts.size).toBe(5);
    for (const mode of ROOM_MODES) expect(counts.get(mode)).toBe(100);
  });
  // Feature: room-modes, Property 25: モードは人の数で選べるものからだけ選ばれる(プレイテスト 2)
  it('人が2人なら whats_this は選ばれず、残りが同じ数ずつ選ばれる。3人以上なら全部', () => {
    const two = sweep(400, 2);
    expect(two.has('whats_this')).toBe(false);
    expect(two.size).toBe(4);
    for (const count of two.values()) expect(count).toBe(100);
    for (const humans of [3, 8]) {
      const many = sweep(500, humans);
      expect(many.size).toBe(5);
      for (const count of many.values()) expect(count).toBe(100);
    }
  });

  it('選べるモードがなければ、start は not_enough_players で、状態は変わらない', () => {
    const ctx = makeCtx({ enabledModes: ['whats_this'] });
    expect(reduceGame(LOBBY, { type: 'start', players: keys(2) }, ctx)).toEqual({
      ok: false,
      error: 'not_enough_players',
    });
    const ok = okState(reduceGame(LOBBY, { type: 'start', players: keys(3) }, ctx));
    expect(ok.phase === 'playing' && ok.mode).toBe('whats_this');
  });

  it('決めたモードが playing の状態に入る(乱数で選ぶ)', () => {
    const ctx = makeCtx({ random: randomStartingWith(0.999), enabledModes: ALL_MODES });
    const state = okState(reduceGame(LOBBY, { type: 'start', players: keys(2) }, ctx));
    expect(state.phase === 'playing' && state.mode).toBe('find_the_one');
  });

  it('enabledModes が story だけなら、必ず story', () => {
    for (const k of [0, 0.3, 0.7, 0.999]) {
      const state = started(keys(2), makeCtx({ random: randomStartingWith(k) }));
      expect(state.phase === 'playing' && state.mode).toBe('story');
    }
  });

  it('決めたモードは finished の状態にも引き継がれ、途中で変わらない', () => {
    let state = started(keys(4));
    for (let i = 0; i < 4; i += 1) {
      if (state.phase !== 'playing') break;
      const by = storyActor(state);
      state = okState(reduceGame(state, { type: 'drawing', by, drawingId: `d${i}` }, makeCtx()));
      expect(state.phase === 'lobby' ? null : state.mode).toBe('story');
    }
    expect(state.phase).toBe('finished');
  });
});

describe('reduceGame: skip と left の共通部分', () => {
  it('skip は SKIP_AFTER_MS より前は wrong_phase、ちょうどで成功する', () => {
    const state = started(keys(4)); // stepStartedAt = 1000
    const by = keys(4)[0] as string;
    const early = reduceGame(
      state,
      { type: 'skip', by },
      makeCtx({ now: 1_000 + SKIP_AFTER_MS - 1 }),
    );
    expect(early).toEqual({ ok: false, error: 'wrong_phase' });
    const on = reduceGame(state, { type: 'skip', by }, makeCtx({ now: 1_000 + SKIP_AFTER_MS }));
    expect(on.ok).toBe(true);
  });

  it('lobby での skip、comment、vote、drawing は wrong_phase', () => {
    for (const event of [
      { type: 'skip', by: 'red:cat' },
      { type: 'comment', by: 'red:cat', text: 'a', commentId: 'c' },
      { type: 'vote', by: 'red:cat', drawingId: 'd' },
      { type: 'drawing', by: 'red:cat', drawingId: 'd' },
    ] as const) {
      expect(reduceGame(LOBBY, event, makeCtx())).toEqual({ ok: false, error: 'wrong_phase' });
    }
  });

  it('finished では操作が wrong_phase', () => {
    expect(
      reduceGame(finishedStory, { type: 'skip', by: 'red:cat' }, makeCtx({ now: 9_999_999 })),
    ).toEqual({ ok: false, error: 'wrong_phase' });
  });

  it('story では comment と vote は wrong_phase', () => {
    const state = started(keys(4));
    const comment = { type: 'comment', by: 'red:cat', text: 'a', commentId: 'c' } as const;
    expect(reduceGame(state, comment, makeCtx())).toEqual({ ok: false, error: 'wrong_phase' });
    const vote = { type: 'vote', by: 'red:cat', drawingId: 'd' } as const;
    expect(reduceGame(state, vote, makeCtx())).toEqual({ ok: false, error: 'wrong_phase' });
  });

  it('left: lobby と finished では状態を変えない', () => {
    for (const state of [LOBBY, finishedStory]) {
      const r = reduceGame(state, { type: 'left', who: 'red:cat', humansLeft: 1 }, makeCtx());
      expect(r.ok && r.state).toBe(state);
    }
  });

  // Feature: room-modes, Property 14: 抜けても進む
  it('Property 14: 人が 0 人になったら、勝者なしで finished になる', () => {
    fc.assert(
      fc.property(fc.integer({ min: 2, max: 8 }), fc.integer({ min: 0, max: 7 }), (n, drawn) => {
        let state = started(keys(n));
        for (let i = 0; i < Math.min(drawn, n - 1); i += 1) {
          if (state.phase !== 'playing') break;
          const by = storyActor(state);
          state = okState(
            reduceGame(state, { type: 'drawing', by, drawingId: `d${i}` }, makeCtx()),
          );
        }
        const result = reduceGame(
          state,
          { type: 'left', who: keys(n)[0] as string, humansLeft: 0 },
          makeCtx(),
        );
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        expect(result.state.phase).toBe('finished');
        expect(result.state.phase === 'finished' && result.state.result.winners).toEqual([]);
        expect(result.state.version).toBe(state.version + 1);
      }),
      { numRuns: 100 },
    );
  });
});
