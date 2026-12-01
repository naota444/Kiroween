import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { PANEL_LABELS, SKIP_AFTER_MS } from '../room-modes.js';
import { reduceGame } from './index.js';
import { LOBBY, keys, makeCtx, storyActor } from './test-support.js';
import { toGameView } from './view.js';
import type { GameData, GameEvent, PlayerKey } from './types.js';

function begin(n: number): Extract<GameData, { phase: 'playing' }> {
  const result = reduceGame(LOBBY, { type: 'start', players: keys(n) }, makeCtx());
  if (!result.ok || result.state.phase !== 'playing') throw new Error('start failed');
  return result.state;
}

/** 今の人が描く */
function drawNext(state: GameData, drawingId: string): GameData {
  if (state.phase !== 'playing' || state.mode !== 'story') throw new Error('not story');
  const by = storyActor(state);
  const result = reduceGame(state, { type: 'drawing', by, drawingId }, makeCtx());
  if (!result.ok) throw new Error(result.error);
  return result.state;
}

const storyCursor = (state: GameData): number =>
  state.phase === 'playing' && state.mode === 'story' ? state.cursor : -1;

describe('story の規則', () => {
  for (const n of [2, 3, 4, 5, 8]) {
    it(`${n}人: 順番に1コマずつ描いて、最後で finished になり、コマは順番に並ぶ`, () => {
      let state: GameData = begin(n);
      const ids: string[] = [];
      for (let i = 0; i < n; i += 1) {
        expect(state.phase).toBe('playing');
        ids.push(`d${i}`);
        state = drawNext(state, `d${i}`);
      }
      expect(state).toMatchObject({ phase: 'finished', mode: 'story' });
      if (state.phase !== 'finished') return;
      expect(state.result.panels).toEqual(ids);
      expect(state.result.winners).toEqual([]);
      expect(state.version).toBe(1 + n);
    });
  }

  it('各コマの段階の名前が付く: 4人は各1回、5人は 0,0,1,2,3', () => {
    const labels = (n: number) =>
      toGameView(begin(n), 4).panels.map((p) =>
        PANEL_LABELS.indexOf(p.label as (typeof PANEL_LABELS)[number]),
      );
    expect(labels(2)).toEqual([0, 3]);
    expect(labels(3)).toEqual([0, 2, 3]);
    expect(labels(4)).toEqual([0, 1, 2, 3]);
    expect(labels(5)).toEqual([0, 0, 1, 2, 3]);
  });

  it('今のコマの人以外が描くと wrong_phase で、状態を変えない', () => {
    const state = begin(4);
    const other = state.order[1] as PlayerKey;
    expect(reduceGame(state, { type: 'drawing', by: other, drawingId: 'x' }, makeCtx())).toEqual({
      ok: false,
      error: 'wrong_phase',
    });
    expect(
      reduceGame(state, { type: 'drawing', by: 'nobody:cat', drawingId: 'x' }, makeCtx()),
    ).toEqual({ ok: false, error: 'wrong_phase' });
  });

  it('同じ人が2回描こうとすると wrong_phase(次の人の番だから)', () => {
    const state = begin(4);
    const first = state.order[0] as PlayerKey;
    const after = drawNext(state, 'd0');
    expect(reduceGame(after, { type: 'drawing', by: first, drawingId: 'd1' }, makeCtx())).toEqual({
      ok: false,
      error: 'wrong_phase',
    });
  });

  it('スキップ: 45秒後に今のコマが空(null)になり、ほかのコマの段階は変わらない', () => {
    const state = begin(5);
    const result = reduceGame(
      state,
      { type: 'skip', by: keys(5)[0] as string },
      makeCtx({ now: 1_000 + SKIP_AFTER_MS }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok || result.state.phase !== 'playing' || result.state.mode !== 'story') return;
    expect(result.state.panels).toEqual([null, null, null, null, null]);
    expect(result.state.cursor).toBe(1);
    expect(result.state.stepStartedAt).toBe(1_000 + SKIP_AFTER_MS);
    expect(toGameView(result.state, 4).panels.map((p) => p.label)).toEqual(
      toGameView(state, 4).panels.map((p) => p.label),
    );
  });

  it('飛ばしたコマは、結果で null のまま残る', () => {
    let state: GameData = begin(4);
    state = drawNext(state, 'd0');
    let now = 1_000;
    for (let i = 1; i < 4; i += 1) {
      now += SKIP_AFTER_MS;
      const r = reduceGame(state, { type: 'skip', by: keys(4)[0] as string }, makeCtx({ now }));
      if (!r.ok) throw new Error(r.error);
      state = r.state;
    }
    expect(state.phase === 'finished' && state.result.panels).toEqual(['d0', null, null, null]);
  });

  it('今のコマの人が抜けると、45秒を待たずに進む。ほかの人が抜けても変わらない', () => {
    const state = begin(4);
    const current = state.order[0] as PlayerKey;
    const other = state.order[2] as PlayerKey;
    const same = reduceGame(state, { type: 'left', who: other, humansLeft: 2 }, makeCtx());
    expect(same.ok && same.state).toBe(state);
    const moved = reduceGame(state, { type: 'left', who: current, humansLeft: 2 }, makeCtx());
    expect(moved.ok && moved.state).toMatchObject({ cursor: 1, version: state.version + 1 });
  });

  // Feature: room-modes, Property 4: story はコマごとに1人
  it('Property 4: 出来事がどう並んでも、1人が描くコマは高々1つで、全コマが済んだあとに finished になる', () => {
    const eventArb = fc.record({
      kind: fc.constantFrom('draw', 'draw-wrong', 'skip', 'left'),
      who: fc.integer({ min: 0, max: 7 }),
    });
    fc.assert(
      fc.property(
        fc.integer({ min: 2, max: 8 }),
        fc.array(eventArb, { maxLength: 40 }),
        (n, events) => {
          let state: GameData = begin(n);
          const drawers: PlayerKey[] = [];
          let advanced = 0;
          let now = 1_000;
          for (const [i, e] of events.entries()) {
            if (state.phase !== 'playing') break;
            now += SKIP_AFTER_MS;
            const player = keys(n)[e.who % n] as PlayerKey;
            const current = storyActor(state);
            const event: GameEvent =
              e.kind === 'draw'
                ? { type: 'drawing', by: current, drawingId: `d${i}` }
                : e.kind === 'draw-wrong'
                  ? { type: 'drawing', by: player, drawingId: `w${i}` }
                  : e.kind === 'skip'
                    ? { type: 'skip', by: player }
                    : { type: 'left', who: player, humansLeft: 3 };
            const result = reduceGame(state, event, makeCtx({ now }));
            if (!result.ok || result.state === state) continue;
            if (event.type === 'drawing') drawers.push(event.by);
            advanced += 1;
            state = result.state;
          }
          // 1人が描くコマは高々1つ
          expect(new Set(drawers).size).toBe(drawers.length);
          if (state.phase === 'finished') {
            // 全コマが、描かれたか飛ばされた
            expect(advanced).toBe(n);
            expect(state.result.panels).toHaveLength(n);
            expect(state.result.panels?.filter((p) => p !== null).length).toBe(drawers.length);
          } else if (state.phase === 'playing' && state.mode === 'story') {
            expect(advanced).toBe(storyCursor(state));
            expect(advanced).toBeLessThan(n);
          }
        },
      ),
      { numRuns: 200 },
    );
  });
});
