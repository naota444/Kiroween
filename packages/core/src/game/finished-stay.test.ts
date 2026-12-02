import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { MIN_HUMANS } from '../room-modes.js';
import { reduceGame, shouldReturnToLobby } from './index.js';
import { LOBBY, keys, makeCtx } from './test-support.js';
import type { GameData, GameEvent, PlayerKey } from './types.js';
import { toGameView } from './view.js';

const finished = (players: PlayerKey[], stay?: PlayerKey[]): GameData => ({
  phase: 'finished',
  mode: 'theme_contest',
  version: 7,
  involved: players,
  result: { winners: [], scores: null, tally: null, panels: ['d1'], words: null, links: null },
  ...(stay === undefined ? {} : { stay }),
});

const apply = (state: GameData, event: GameEvent): GameData => {
  const r = reduceGame(state, event, makeCtx());
  if (!r.ok) throw new Error(r.error);
  return r.state;
};

describe('shouldReturnToLobby', () => {
  it('Stay が2人、または、1人以上で、いる人が全員 Stay', () => {
    expect(shouldReturnToLobby(0, 0)).toBe(false);
    expect(shouldReturnToLobby(0, 3)).toBe(false);
    expect(shouldReturnToLobby(1, 3)).toBe(false);
    expect(shouldReturnToLobby(1, 2)).toBe(false);
    expect(shouldReturnToLobby(1, 1)).toBe(true);
    expect(shouldReturnToLobby(2, 4)).toBe(true);
    expect(MIN_HUMANS).toBe(2);
  });
});

describe('finished の Stay(Property 31)', () => {
  const [a, b, c] = keys(3) as [PlayerKey, PlayerKey, PlayerKey];

  it('1人目の Stay は、finished のまま、Stay に入る。version は増える。View に出る', () => {
    const next = apply(finished([a, b, c]), { type: 'stay', by: a, humans: 3 });
    expect(next).toMatchObject({ phase: 'finished', version: 8, stay: [a] });
    expect(toGameView(next, 3).stay).toHaveLength(1);
  });

  it('同じ人の2回目は、状態が変わらない(同じ参照)', () => {
    const once = apply(finished([a, b, c]), { type: 'stay', by: a, humans: 3 });
    const r = reduceGame(once, { type: 'stay', by: a, humans: 3 }, makeCtx());
    expect(r).toMatchObject({ ok: true });
    expect(r.ok && r.state).toBe(once);
  });

  it('2人目の Stay で lobby に戻る。モード、結果、Stay はなく、involved は空。version は増え続ける', () => {
    const once = apply(finished([a, b, c]), { type: 'stay', by: a, humans: 3 });
    const lobby = apply(once, { type: 'stay', by: b, humans: 3 });
    expect(lobby).toEqual({ phase: 'lobby', version: 9, involved: [] });
    expect(toGameView(lobby, 3)).toMatchObject({ mode: null, phase: 'lobby', stay: [] });
  });

  it('2人の部屋で、1人だけの Stay は待つ。もう1人が Stay か Leave すると lobby', () => {
    const one = apply(finished([a, b]), { type: 'stay', by: a, humans: 2 });
    expect(one.phase).toBe('finished');
    expect(apply(one, { type: 'stay', by: b, humans: 2 }).phase).toBe('lobby');
    expect(apply(one, { type: 'left', who: b, humansLeft: 1 }).phase).toBe('lobby');
  });

  it('Stay した人が抜けたら、Stay から外れる。選んでいない人が抜けて、残りが全員 Stay なら lobby', () => {
    const one = apply(finished([a, b, c]), { type: 'stay', by: a, humans: 3 });
    const gone = apply(one, { type: 'left', who: a, humansLeft: 2 });
    expect(gone).toMatchObject({ phase: 'finished', stay: [] });
    expect(apply(one, { type: 'left', who: b, humansLeft: 2 }).phase).toBe('finished');
    const bLeaves = apply(apply(one, { type: 'left', who: b, humansLeft: 2 }), {
      type: 'left',
      who: c,
      humansLeft: 1,
    });
    expect(bLeaves.phase).toBe('lobby');
  });

  it('Stay していない人が抜けて、何も変わらないときは、同じ参照', () => {
    const state = finished([a, b, c]);
    const r = reduceGame(state, { type: 'left', who: c, humansLeft: 2 }, makeCtx());
    expect(r.ok && r.state).toBe(state);
  });

  it('誰も Stay していないとき、全員が抜けても lobby にはならない', () => {
    const r = apply(finished([a, b]), { type: 'left', who: b, humansLeft: 0 });
    expect(r.phase).toBe('finished');
  });

  it('lobby と playing の stay は wrong_phase で、状態は変わらない', () => {
    expect(reduceGame(LOBBY, { type: 'stay', by: a, humans: 2 }, makeCtx())).toEqual({
      ok: false,
      error: 'wrong_phase',
    });
    const started = reduceGame(
      LOBBY,
      { type: 'start', players: [a, b] },
      makeCtx({ enabledModes: ['story'] }),
    );
    expect(started.ok).toBe(true);
    if (started.ok) {
      expect(reduceGame(started.state, { type: 'stay', by: a, humans: 2 }, makeCtx())).toEqual({
        ok: false,
        error: 'wrong_phase',
      });
    }
  });

  it('lobby に戻ったあと、もう一度 Start でき、2回目のゲームが始まる', () => {
    const lobby = apply(apply(finished([a, b]), { type: 'stay', by: a, humans: 2 }), {
      type: 'stay',
      by: b,
      humans: 2,
    });
    const started = reduceGame(
      lobby,
      { type: 'start', players: [a, b] },
      makeCtx({ enabledModes: ['story', 'theme_contest'] }),
    );
    expect(started).toMatchObject({ ok: true, state: { phase: 'playing', version: 10 } });
  });

  it('古い finished(stay がない)も読める', () => {
    expect(toGameView(finished([a, b]), 2).stay).toEqual([]);
  });

  it('Property 31: 出来事の列で、条件がそろった最初の出来事で lobby になり、それまでは finished', () => {
    const players = keys(4);
    const events = fc.array(
      fc.oneof(
        fc.record({
          kind: fc.constant('stay' as const),
          who: fc.integer({ min: 0, max: 3 }),
        }),
        fc.record({
          kind: fc.constant('left' as const),
          who: fc.integer({ min: 0, max: 3 }),
        }),
      ),
      { maxLength: 12 },
    );
    fc.assert(
      fc.property(events, (list) => {
        let state: GameData = finished(players);
        const present = new Set(players);
        const stay = new Set<PlayerKey>();
        for (const e of list) {
          const key = players[e.who] as PlayerKey;
          if (state.phase !== 'finished') break;
          if (e.kind === 'stay') {
            if (!present.has(key)) continue; // いない人は送れない
            stay.add(key);
            state = apply(state, { type: 'stay', by: key, humans: present.size });
          } else {
            if (!present.has(key)) continue;
            present.delete(key);
            stay.delete(key);
            state = apply(state, { type: 'left', who: key, humansLeft: present.size });
          }
          const expected = stay.size >= 1 && shouldReturnToLobby(stay.size, present.size);
          expect(state.phase === 'lobby').toBe(expected);
          if (state.phase === 'finished') {
            expect([...(state.stay ?? [])].sort()).toEqual([...stay].sort());
          } else {
            expect(state).toMatchObject({ involved: [] });
          }
        }
      }),
    );
  });
});
