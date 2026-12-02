import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { PANEL_LABELS, SKIP_AFTER_MS, panelLabelIndex } from '../room-modes.js';
import { STORY_PROMPTS } from './content.js';
import { reduceGame } from './index.js';
import { storyPanelCount, type StoryPlaying } from './story.js';
import { LOBBY, keys, makeCtx, storyActor } from './test-support.js';
import { toGameView } from './view.js';
import type { GameContext, GameData, GameEvent, PlayerKey } from './types.js';

type Playing = StoryPlaying;

function begin(n: number, ctx: Partial<GameContext> = {}): Playing {
  const result = reduceGame(LOBBY, { type: 'start', players: keys(n) }, makeCtx(ctx));
  if (!result.ok || result.state.phase !== 'playing' || result.state.mode !== 'story') {
    throw new Error('start failed');
  }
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

const asStory = (state: GameData) => {
  if (state.phase !== 'playing' || state.mode !== 'story') throw new Error('not story');
  return state;
};

/** 状態の中の、drawingId の順番(コマ)から、描いた人の順番を作る */
function runToEnd(n: number): { drawers: PlayerKey[]; state: GameData } {
  let state: GameData = begin(n);
  const drawers: PlayerKey[] = [];
  for (let i = 0; i < 20 && state.phase === 'playing'; i += 1) {
    drawers.push(storyActor(state));
    state = drawNext(state, `d${i}`);
  }
  return { drawers, state };
}

const labelsOf = (n: number): number[] =>
  toGameView(begin(n), n).panels.map((p) =>
    PANEL_LABELS.indexOf(p.label as (typeof PANEL_LABELS)[number]),
  );

describe('story の規則(お題つきの4コマ以上)', () => {
  it('コマ数は max(人数, 4)', () => {
    expect([2, 3, 4, 5, 6, 7, 8].map(storyPanelCount)).toEqual([4, 4, 4, 5, 6, 7, 8]);
    for (const n of [2, 3, 4, 5, 8]) {
      expect(asStory(begin(n)).panels).toHaveLength(Math.max(n, 4));
    }
  });

  it('start: お題が一覧から選ばれ、GameView の prompt に入る。順番は人の並べ替え', () => {
    const state = asStory(begin(3));
    expect(STORY_PROMPTS).toContain(state.prompt);
    expect(toGameView(state, 3).prompt).toBe(state.prompt);
    expect(state).toMatchObject({ cursor: 0, turn: 0, left: [] });
    expect([...state.order].sort()).toEqual([...keys(3)].sort());
  });

  it('お題は ctx.random だけで決まる(0 で最初、1 に近いと最後)', () => {
    expect(asStory(begin(2, { random: () => 0 })).prompt).toBe(STORY_PROMPTS[0]);
    expect(asStory(begin(2, { random: () => 0.999999 })).prompt).toBe(STORY_PROMPTS.at(-1));
    const a = asStory(begin(3, { random: () => 0.3 }));
    const b = asStory(begin(3, { random: () => 0.3 }));
    expect(a).toEqual(b);
  });

  it('STORY_PROMPTS: 昔話・童話の題名が 20 個ほどあり、空と重複がなく、英語の短い文(プレイテスト 2)', () => {
    expect(STORY_PROMPTS.length).toBeGreaterThanOrEqual(18);
    expect(STORY_PROMPTS.length).toBeLessThanOrEqual(24);
    expect(STORY_PROMPTS).toContain('The Three Little Pigs');
    for (const prompt of STORY_PROMPTS) expect(prompt.length).toBeLessThanOrEqual(40);
    expect(new Set(STORY_PROMPTS).size).toBe(STORY_PROMPTS.length);
    for (const prompt of STORY_PROMPTS) {
      expect(prompt.trim()).toBe(prompt);
      expect(prompt.length).toBeGreaterThan(0);
      expect(prompt).toMatch(/^[\x20-\x7e]+$/);
    }
  });

  it('2人: A, B, A, B の順に4コマ描いて finished になる。お題は終わっても残る', () => {
    const { drawers, state } = runToEnd(2);
    const start = begin(2);
    const [a, b] = start.order as [PlayerKey, PlayerKey];
    expect(drawers).toEqual([a, b, a, b]);
    expect(state).toMatchObject({ phase: 'finished', mode: 'story', prompt: start.prompt });
    if (state.phase !== 'finished') return;
    expect(state.result.panels).toEqual(['d0', 'd1', 'd2', 'd3']);
    expect(state.result.winners).toEqual([]);
    expect(state.version).toBe(1 + 4);
    expect(toGameView(state, 2).prompt).toBe(start.prompt);
  });

  it('3人: A, B, C, A の順に4コマ', () => {
    const { drawers } = runToEnd(3);
    const [a, b, c] = begin(3).order as [PlayerKey, PlayerKey, PlayerKey];
    expect(drawers).toEqual([a, b, c, a]);
  });

  for (const n of [4, 5, 6, 7, 8]) {
    it(`${n}人: 1人1コマで、順番に ${n} コマ描いて finished になる`, () => {
      const { drawers, state } = runToEnd(n);
      expect(drawers).toEqual(begin(n).order);
      expect(state).toMatchObject({ phase: 'finished' });
      if (state.phase === 'finished') expect(state.result.panels).toHaveLength(n);
    });
  }

  it('コマの名前: 4コマは Beginning、Middle、Twist、Ending(2人でも、3人でも、4人でも)', () => {
    const names = (n: number) => toGameView(begin(n), n).panels.map((p) => p.label);
    for (const n of [2, 3, 4]) {
      expect(names(n)).toEqual(['Beginning', 'Middle', 'Twist', 'Ending']);
    }
    expect(PANEL_LABELS).toEqual(['Beginning', 'Middle', 'Twist', 'Ending']);
  });

  it('各コマの段階の番号: 4コマは各1回、5〜8コマは分かれ方どおり', () => {
    expect(labelsOf(4)).toEqual([0, 1, 2, 3]);
    expect(labelsOf(5)).toEqual([0, 0, 1, 2, 3]);
    expect(labelsOf(6)).toEqual([0, 0, 1, 2, 2, 3]);
    expect(labelsOf(7)).toEqual([0, 0, 1, 1, 2, 2, 3]);
    expect(labelsOf(8)).toEqual([0, 0, 1, 1, 2, 2, 3, 3]);
  });

  // Feature: room-modes, Property 3: コマの段階の分け方(story のコマ数 4〜8)
  it('Property 3: N = 4〜8 で、値が減らず、最初が 0、最後が 3、0〜3 がすべて現れる。N = 4 は各1回', () => {
    fc.assert(
      fc.property(fc.integer({ min: 4, max: 8 }), (n) => {
        const labels = Array.from({ length: n }, (_, i) => panelLabelIndex(i, n));
        expect(labels[0]).toBe(0);
        expect(labels.at(-1)).toBe(3);
        for (let i = 1; i < n; i += 1)
          expect(labels[i]).toBeGreaterThanOrEqual(labels[i - 1] as number);
        expect(new Set(labels)).toEqual(new Set([0, 1, 2, 3]));
        if (n === 4) expect(labels).toEqual([0, 1, 2, 3]);
      }),
    );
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

  it('同じ人が続けて描こうとすると wrong_phase(次の人の番だから)', () => {
    const state = begin(2);
    const first = state.order[0] as PlayerKey;
    const after = drawNext(state, 'd0');
    expect(reduceGame(after, { type: 'drawing', by: first, drawingId: 'd1' }, makeCtx())).toEqual({
      ok: false,
      error: 'wrong_phase',
    });
  });

  it('スキップ: 45秒後に今のコマが空(null)になり、次の人へ進む。ほかのコマの段階は変わらない', () => {
    const state = begin(5);
    const result = reduceGame(
      state,
      { type: 'skip', by: keys(5)[0] as string },
      makeCtx({ now: 1_000 + SKIP_AFTER_MS }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const next = asStory(result.state);
    expect(next.panels).toEqual([null, null, null, null, null]);
    expect(next).toMatchObject({ cursor: 1, turn: 1, stepStartedAt: 1_000 + SKIP_AFTER_MS });
    expect(toGameView(next, 5).panels.map((p) => p.label)).toEqual(
      toGameView(state, 5).panels.map((p) => p.label),
    );
  });

  it('スキップは、45秒より前なら wrong_phase', () => {
    expect(
      reduceGame(
        begin(3),
        { type: 'skip', by: 'red:cat' },
        makeCtx({ now: 1_000 + SKIP_AFTER_MS - 1 }),
      ),
    ).toEqual({ ok: false, error: 'wrong_phase' });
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

  describe('退出', () => {
    it('今の人が抜けると、そのコマは空で、45秒を待たずに次の人へ進む', () => {
      const state = begin(3);
      const [a, b] = state.order as [PlayerKey, PlayerKey, PlayerKey];
      const moved = reduceGame(state, { type: 'left', who: a, humansLeft: 2 }, makeCtx());
      expect(moved.ok && moved.state).toMatchObject({
        cursor: 1,
        turn: 1,
        left: [a],
        panels: [null, null, null, null],
        version: state.version + 1,
      });
      expect(moved.ok && storyActor(moved.state)).toBe(b);
    });

    it('抜けた人の番は飛ばして、残りの人で回す(3人から1人が抜けて、2人で A, C, B, C の順)', () => {
      let state: GameData = begin(3);
      const [a, b, c] = asStory(state).order as [PlayerKey, PlayerKey, PlayerKey];
      state = drawNext(state, 'd0'); // a が描く。次は b
      const r = reduceGame(state, { type: 'left', who: b, humansLeft: 2 }, makeCtx());
      if (!r.ok) throw new Error(r.error);
      state = r.state; // b が抜けて、b の番(コマ 2)は空。次は c
      expect(storyActor(state)).toBe(c);
      state = drawNext(state, 'd2'); // c が描く(コマ 3)。次は a(b を飛ばす)
      expect(storyActor(state)).toBe(a);
      expect(state).toMatchObject({ phase: 'playing', cursor: 3 });
    });

    it('ほかの人が抜けても、今のコマは変わらず、その人の番が来たら飛ばす', () => {
      const state = begin(4);
      const [a, b, c, d] = state.order as [PlayerKey, PlayerKey, PlayerKey, PlayerKey];
      const r = reduceGame(state, { type: 'left', who: c, humansLeft: 3 }, makeCtx());
      if (!r.ok) throw new Error(r.error);
      expect(r.state).toMatchObject({ cursor: 0, turn: 0, left: [c] });
      let next = drawNext(r.state, 'd0'); // a
      expect(storyActor(next)).toBe(b);
      next = drawNext(next, 'd1'); // b。次は c を飛ばして d
      expect(storyActor(next)).toBe(d);
      next = drawNext(next, 'd2'); // d。次は a(繰り返す)
      expect(storyActor(next)).toBe(a);
    });

    it('残りが 2 人未満になると、そこまでのコマで finished になる', () => {
      const state = begin(2);
      const [a, b] = state.order as [PlayerKey, PlayerKey];
      const afterOne = drawNext(state, 'd0');
      const r = reduceGame(afterOne, { type: 'left', who: a, humansLeft: 1 }, makeCtx());
      expect(r.ok && r.state).toMatchObject({
        phase: 'finished',
        mode: 'story',
        prompt: asStory(state).prompt,
        result: { panels: ['d0', null, null, null] },
      });
      expect(b).toBeTruthy();
    });

    it('今の人でない人が抜けて、残りが 2 人未満になっても finished になる', () => {
      const state = begin(2);
      const other = state.order[1] as PlayerKey;
      const r = reduceGame(state, { type: 'left', who: other, humansLeft: 1 }, makeCtx());
      expect(r.ok && r.state).toMatchObject({
        phase: 'finished',
        result: { panels: [null, null, null, null] },
      });
    });

    it('部屋の順番にいない人や、すでに抜けた人が抜けても、状態は変わらない', () => {
      const state = begin(3);
      const same = reduceGame(state, { type: 'left', who: 'gray:koala', humansLeft: 3 }, makeCtx());
      expect(same.ok && same.state).toBe(state);
      const [, , c] = state.order as [PlayerKey, PlayerKey, PlayerKey];
      const once = reduceGame(state, { type: 'left', who: c, humansLeft: 2 }, makeCtx());
      if (!once.ok) throw new Error(once.error);
      const twice = reduceGame(once.state, { type: 'left', who: c, humansLeft: 2 }, makeCtx());
      expect(twice.ok && twice.state).toBe(once.state);
    });

    it('人が0人なら、ここまでのコマで finished(お題は残る)', () => {
      const state = begin(3);
      const r = reduceGame(state, { type: 'left', who: 'red:cat', humansLeft: 0 }, makeCtx());
      expect(r.ok && r.state).toMatchObject({
        phase: 'finished',
        prompt: asStory(state).prompt,
        result: { winners: [] },
      });
    });
  });

  // Feature: room-modes, Property 4: story はコマごとに1人
  it('Property 4: 出来事がどう並んでも、コマ数は max(人数, 4)で、同じコマを2回描かず、終わるのは全コマが済んだとき、または残りが2人未満のとき', () => {
    const eventArb = fc.record({
      kind: fc.constantFrom('draw', 'draw-wrong', 'skip', 'left'),
      who: fc.integer({ min: 0, max: 7 }),
    });
    fc.assert(
      fc.property(
        fc.integer({ min: 2, max: 8 }),
        fc.array(eventArb, { maxLength: 40 }),
        (n, events) => {
          const start = begin(n);
          const total = Math.max(n, 4);
          let state: GameData = start;
          const gone = new Set<PlayerKey>();
          let drawn = 0;
          let advanced = 0;
          let now = 1_000;
          for (const [i, e] of events.entries()) {
            if (state.phase !== 'playing' || state.mode !== 'story') break;
            now += SKIP_AFTER_MS;
            const player = keys(n)[e.who % n] as PlayerKey;
            const current = storyActor(state);
            // 今の人は、部屋にいる人のはず(抜けた人の番は飛ばしている)
            expect(gone.has(current)).toBe(false);
            const event: GameEvent =
              e.kind === 'draw'
                ? { type: 'drawing', by: current, drawingId: `d${i}` }
                : e.kind === 'draw-wrong'
                  ? { type: 'drawing', by: player, drawingId: `w${i}` }
                  : e.kind === 'skip'
                    ? { type: 'skip', by: player }
                    : { type: 'left', who: player, humansLeft: n - gone.size - 1 };
            if (event.type === 'left' && gone.has(event.who)) continue;
            const before: GameData = state;
            const result = reduceGame(state, event, makeCtx({ now }));
            if (!result.ok || result.state === before) continue;
            if (event.type === 'left') gone.add(event.who);
            if (event.type === 'drawing') drawn += 1;
            // コマが進むのは、絵、スキップ、今の人の退出のとき
            const cursorBefore =
              before.phase === 'playing' && before.mode === 'story' ? before.cursor : 0;
            if (result.state.phase === 'playing' && result.state.mode === 'story') {
              advanced = result.state.cursor;
              expect(result.state.cursor).toBeGreaterThanOrEqual(cursorBefore);
              expect(result.state.panels).toHaveLength(total);
              expect(result.state.prompt).toBe(start.prompt);
            }
            state = result.state;
          }
          if (state.phase === 'finished') {
            expect(state.result.panels).toHaveLength(total);
            expect(state.result.panels?.filter((p) => p !== null).length).toBe(drawn);
            expect(state.prompt).toBe(start.prompt);
          } else if (state.phase === 'playing' && state.mode === 'story') {
            expect(advanced).toBeLessThan(total);
            expect(n - gone.size).toBeGreaterThanOrEqual(2);
          }
        },
      ),
      { numRuns: 200 },
    );
  });

  // Feature: room-modes, Property 20: 人が2人でも最後まで進む
  it('Property 20: 2人でも、規則どおりに描くと必ず4コマで finished になる(お題が何でも)', () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 0.999999, noNaN: true }), (r) => {
        let state: GameData = begin(2, { random: () => r });
        let count = 0;
        while (state.phase === 'playing') {
          state = drawNext(state, `d${count}`);
          count += 1;
          if (count > 4) return false;
        }
        return count === 4 && state.phase === 'finished';
      }),
    );
  });

  it('スキップだけを重ねても、必ず finished になる', () => {
    for (const n of [2, 3, 5, 8]) {
      let state: GameData = begin(n);
      let now = 1_000;
      for (let i = 0; i < 20 && state.phase === 'playing'; i += 1) {
        now += SKIP_AFTER_MS;
        const r = reduceGame(state, { type: 'skip', by: 'red:cat' }, makeCtx({ now }));
        if (!r.ok) throw new Error(r.error);
        state = r.state;
      }
      expect(state.phase).toBe('finished');
    }
  });
});
