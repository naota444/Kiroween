import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { SKIP_AFTER_MS } from '../room-modes.js';
import { reduceGame } from './index.js';
import { LOBBY, keys, makeCtx } from './test-support.js';
import { toGameView } from './view.js';
import type { GameContext, GameData, GameEvent, PlayerKey } from './types.js';

const VOTE_MODES = ['theme_contest', 'find_the_one'] as const;

/** 乱数の最初の1回(モードを選ぶ)で mode を選んで始める */
function begin(
  mode: (typeof VOTE_MODES)[number],
  n: number,
  ctx: Partial<GameContext> = {},
): Extract<GameData, { phase: 'playing' }> {
  const result = reduceGame(
    LOBBY,
    { type: 'start', players: keys(n) },
    makeCtx({ enabledModes: [mode], ...ctx }),
  );
  if (!result.ok || result.state.phase !== 'playing') throw new Error('start failed');
  return result.state;
}

function apply(state: GameData, event: GameEvent, ctx = makeCtx()): GameData {
  const result = reduceGame(state, event, ctx);
  if (!result.ok) throw new Error(`${event.type}: ${result.error}`);
  return result.state;
}

const drawingOf = (key: PlayerKey): string => `d-${key}`;

/** 全員が絵を出して、投票の場面にする */
function toVoting(mode: (typeof VOTE_MODES)[number], n: number): GameData {
  let state: GameData = begin(mode, n);
  for (const key of keys(n)) {
    state = apply(state, { type: 'drawing', by: key, drawingId: drawingOf(key) });
  }
  return state;
}

/** 描いて投票の playing の状態から、絵と票を取り出す(それ以外は空) */
function tablesOf(state: GameData): {
  drawings: Record<string, string>;
  votes: Record<string, string>;
} {
  if (
    state.phase === 'playing' &&
    (state.mode === 'theme_contest' || state.mode === 'find_the_one')
  ) {
    return { drawings: state.drawings, votes: state.votes };
  }
  return { drawings: {}, votes: {} };
}

const stepOf = (state: GameData): string | null =>
  state.phase === 'playing' && 'step' in state ? state.step : null;

describe.each(VOTE_MODES)('%s の規則', (mode) => {
  it('start: お題(条件)が選ばれ、提出の場面から始まる', () => {
    const state = begin(mode, 3);
    expect(state).toMatchObject({ mode, step: 'drawing', drawings: {}, votes: {} });
    if (state.phase !== 'playing' || !('prompt' in state)) throw new Error('not playing');
    expect(state.prompt.length).toBeGreaterThan(0);
    expect(toGameView(state, 3).prompt).toBe(state.prompt);
  });

  it('3人: 全員が絵を出すと投票へ。全員が投票すると、票の最大の絵の持ち主が勝つ', () => {
    const [a, b, c] = keys(3) as [PlayerKey, PlayerKey, PlayerKey];
    let state = toVoting(mode, 3);
    expect(stepOf(state)).toBe('voting');
    state = apply(state, { type: 'vote', by: a, drawingId: drawingOf(b) });
    state = apply(state, { type: 'vote', by: b, drawingId: drawingOf(c) });
    expect(state.phase).toBe('playing');
    state = apply(state, { type: 'vote', by: c, drawingId: drawingOf(b) });
    expect(state).toMatchObject({ phase: 'finished', mode });
    if (state.phase !== 'finished') return;
    expect(state.result.winners).toEqual([b]);
    expect(state.result.tally).toEqual({
      [drawingOf(a)]: 0,
      [drawingOf(b)]: 2,
      [drawingOf(c)]: 1,
    });
  });

  it('2人: 互いに相手へ票を入れ、1票ずつの同点で両方が勝者になる', () => {
    const [a, b] = keys(2) as [PlayerKey, PlayerKey];
    let state = toVoting(mode, 2);
    state = apply(state, { type: 'vote', by: a, drawingId: drawingOf(b) });
    state = apply(state, { type: 'vote', by: b, drawingId: drawingOf(a) });
    expect(state.phase).toBe('finished');
    if (state.phase !== 'finished') return;
    expect([...state.result.winners].sort()).toEqual([a, b].sort());
  });

  it('同数のときは、最大の票の絵の持ち主全員が勝者になる', () => {
    const [a, b, c, d] = keys(4) as [PlayerKey, PlayerKey, PlayerKey, PlayerKey];
    let state = toVoting(mode, 4);
    state = apply(state, { type: 'vote', by: a, drawingId: drawingOf(b) });
    state = apply(state, { type: 'vote', by: b, drawingId: drawingOf(c) });
    state = apply(state, { type: 'vote', by: c, drawingId: drawingOf(b) });
    state = apply(state, { type: 'vote', by: d, drawingId: drawingOf(c) });
    if (state.phase !== 'finished') throw new Error('not finished');
    expect([...state.result.winners].sort()).toEqual([b, c].sort());
  });

  it('票が1つもないまま終わると、勝者なし(スキップ)', () => {
    const state = apply(
      toVoting(mode, 3),
      { type: 'skip', by: 'red:cat' },
      makeCtx({ now: 1_000 + SKIP_AFTER_MS }),
    );
    expect(state).toMatchObject({ phase: 'finished' });
    if (state.phase !== 'finished') return;
    expect(state.result.winners).toEqual([]);
  });

  it('絵が1枚だけのとき(スキップで締め切る)は、投票へ進まず、勝者なしで終わる', () => {
    const [a] = keys(3) as [PlayerKey];
    let state: GameData = begin(mode, 3);
    state = apply(state, { type: 'drawing', by: a, drawingId: drawingOf(a) });
    state = apply(state, { type: 'skip', by: a }, makeCtx({ now: 1_000 + SKIP_AFTER_MS }));
    expect(state).toMatchObject({ phase: 'finished' });
    if (state.phase !== 'finished') return;
    expect(state.result.winners).toEqual([]);
  });

  it('提出のスキップ: 2枚以上あれば投票へ進み、待ち時間がもう一度数えられる', () => {
    const [a, b] = keys(3) as [PlayerKey, PlayerKey];
    let state: GameData = begin(mode, 3);
    state = apply(state, { type: 'drawing', by: a, drawingId: drawingOf(a) });
    state = apply(state, { type: 'drawing', by: b, drawingId: drawingOf(b) });
    const now = 1_000 + SKIP_AFTER_MS;
    state = apply(state, { type: 'skip', by: a }, makeCtx({ now }));
    expect(stepOf(state)).toBe('voting');
    if (state.phase !== 'playing') throw new Error('not playing');
    expect(state.stepStartedAt).toBe(now);
  });

  it('スキップは、待ち時間の前なら wrong_phase', () => {
    const state = toVoting(mode, 3);
    expect(
      reduceGame(
        state,
        { type: 'skip', by: 'red:cat' },
        makeCtx({ now: 1_000 + SKIP_AFTER_MS - 1 }),
      ),
    ).toEqual({
      ok: false,
      error: 'wrong_phase',
    });
  });

  it('退出: 絵を出していない人が抜けて、残りがそろうと投票へ進む', () => {
    const [a, b, c] = keys(3) as [PlayerKey, PlayerKey, PlayerKey];
    let state: GameData = begin(mode, 3);
    state = apply(state, { type: 'drawing', by: a, drawingId: drawingOf(a) });
    state = apply(state, { type: 'drawing', by: b, drawingId: drawingOf(b) });
    state = apply(state, { type: 'left', who: c, humansLeft: 2 });
    expect(stepOf(state)).toBe('voting');
  });

  it('退出: 投票の場面で、まだ入れていない人が抜けて、残りがそろうと終わる。出した絵は残る', () => {
    const [a, b, c] = keys(3) as [PlayerKey, PlayerKey, PlayerKey];
    let state = toVoting(mode, 3);
    state = apply(state, { type: 'vote', by: a, drawingId: drawingOf(b) });
    state = apply(state, { type: 'vote', by: b, drawingId: drawingOf(a) });
    state = apply(state, { type: 'left', who: c, humansLeft: 2 });
    expect(state.phase).toBe('finished');
    if (state.phase !== 'finished') return;
    expect(Object.keys(state.result.tally ?? {})).toContain(drawingOf(c));
  });

  it('退出: 人が0人になると、勝者なしで finished', () => {
    const state = apply(toVoting(mode, 2), { type: 'left', who: 'red:cat', humansLeft: 0 });
    expect(state).toMatchObject({ phase: 'finished', result: { winners: [] } });
  });

  it('退出: 関係のない人(部屋の順番にいない人)が抜けても、状態は変わらない', () => {
    const state = toVoting(mode, 2);
    const result = reduceGame(state, { type: 'left', who: 'gray:koala', humansLeft: 2 }, makeCtx());
    expect(result).toMatchObject({ ok: true });
    if (result.ok) expect(result.state).toBe(state);
  });

  it('拒否: 2枚目の絵、部屋にいない人の絵、投票の場面での絵は wrong_phase で、状態を変えない', () => {
    const [a] = keys(3) as [PlayerKey];
    let state: GameData = begin(mode, 3);
    state = apply(state, { type: 'drawing', by: a, drawingId: drawingOf(a) });
    for (const event of [
      { type: 'drawing', by: a, drawingId: 'second' },
      { type: 'drawing', by: 'gray:koala', drawingId: 'x' },
    ] as const) {
      expect(reduceGame(state, event, makeCtx())).toEqual({ ok: false, error: 'wrong_phase' });
    }
    expect(
      reduceGame(toVoting(mode, 2), { type: 'drawing', by: a, drawingId: 'late' }, makeCtx()),
    ).toEqual({
      ok: false,
      error: 'wrong_phase',
    });
  });

  it('拒否: 提出の場面での投票、2票目、絵を出していない人の投票は wrong_phase', () => {
    const [a, b] = keys(3) as [PlayerKey, PlayerKey];
    expect(reduceGame(begin(mode, 3), { type: 'vote', by: a, drawingId: 'x' }, makeCtx())).toEqual({
      ok: false,
      error: 'wrong_phase',
    });
    // 3人のうち a と b だけが絵を出し、スキップで投票へ。c は絵を出していない
    let state: GameData = begin(mode, 3);
    state = apply(state, { type: 'drawing', by: a, drawingId: drawingOf(a) });
    state = apply(state, { type: 'drawing', by: b, drawingId: drawingOf(b) });
    state = apply(state, { type: 'skip', by: a }, makeCtx({ now: 1_000 + SKIP_AFTER_MS }));
    expect(
      reduceGame(state, { type: 'vote', by: 'green:fox', drawingId: drawingOf(a) }, makeCtx()),
    ).toEqual({
      ok: false,
      error: 'wrong_phase',
    });
    state = apply(state, { type: 'vote', by: a, drawingId: drawingOf(b) });
    expect(reduceGame(state, { type: 'vote', by: a, drawingId: drawingOf(b) }, makeCtx())).toEqual({
      ok: false,
      error: 'wrong_phase',
    });
  });

  it('拒否: 自分の絵と、存在しない絵への票は invalid_field', () => {
    const [a] = keys(3) as [PlayerKey];
    const state = toVoting(mode, 3);
    for (const drawingId of [drawingOf(a), 'nope']) {
      expect(reduceGame(state, { type: 'vote', by: a, drawingId }, makeCtx())).toEqual({
        ok: false,
        error: 'invalid_field',
      });
    }
  });

  it('comment は wrong_phase', () => {
    expect(
      reduceGame(
        begin(mode, 2),
        { type: 'comment', by: 'red:cat', text: 'x', commentId: 'c' },
        makeCtx(),
      ),
    ).toEqual({ ok: false, error: 'wrong_phase' });
  });

  it('投票の中身は、finished になるまで GameView に出ない(cast と needed だけ)', () => {
    const [a, b] = keys(3) as [PlayerKey, PlayerKey];
    let state = toVoting(mode, 3);
    state = apply(state, { type: 'vote', by: a, drawingId: drawingOf(b) });
    const view = toGameView(state, 3);
    expect(view.votes).toEqual({ cast: 1, needed: 3 });
  });
});

/** 規則どおりの出来事の列を、乱数の指示で作って流す。どの場面でも、許される出来事から選ぶ */
type Step = { kind: 'drawing' | 'vote' | 'skip' | 'left'; who: number; target: number };

const stepArb = fc.record({
  kind: fc.constantFrom('drawing', 'vote', 'skip', 'left'),
  who: fc.nat(7),
  target: fc.nat(7),
}) as fc.Arbitrary<Step>;

function runSteps(mode: (typeof VOTE_MODES)[number], n: number, steps: Step[]) {
  const players = keys(n);
  let state: GameData = begin(mode, n);
  let now = 1_000;
  let humans = n;
  const left = new Set<PlayerKey>();
  for (const step of steps) {
    if (state.phase !== 'playing') break;
    const by = players[step.who % n] as PlayerKey;
    const ids = Object.values(tablesOf(state).drawings);
    const targetId = ids.length === 0 ? 'none' : (ids[step.target % ids.length] as string);
    let event: GameEvent;
    if (step.kind === 'drawing') event = { type: 'drawing', by, drawingId: drawingOf(by) };
    else if (step.kind === 'vote') event = { type: 'vote', by, drawingId: targetId };
    else if (step.kind === 'skip') {
      now += SKIP_AFTER_MS;
      event = { type: 'skip', by };
    } else {
      if (left.has(by) || humans <= 1) continue;
      left.add(by);
      humans -= 1;
      event = { type: 'left', who: by, humansLeft: humans };
    }
    const result = reduceGame(state, event, makeCtx({ now }));
    if (result.ok) state = result.state;
  }
  return state;
}

describe('描いて投票のプロパティ', () => {
  it('Property 5: 1人の絵は高々1枚、票は高々1つ。自分の絵に票を入れない。勝者は票が最大の絵の持ち主全員', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...VOTE_MODES),
        fc.integer({ min: 2, max: 8 }),
        fc.array(stepArb, { maxLength: 60 }),
        (mode, n, steps) => {
          const state = runSteps(mode, n, steps);
          if (state.phase === 'lobby') return false;
          if (state.phase === 'playing') {
            for (const [voter, drawingId] of Object.entries(tablesOf(state).votes)) {
              if (tablesOf(state).drawings[voter] === drawingId) return false;
              if (!(voter in tablesOf(state).drawings)) return false;
              if (!Object.values(tablesOf(state).drawings).includes(drawingId)) return false;
            }
            return true;
          }
          const { winners, tally } = state.result;
          if (tally === null) return false;
          const max = Math.max(0, ...Object.values(tally));
          return max === 0 ? winners.length === 0 : winners.length >= 1;
        },
      ),
    );
  });

  it('Property 5: 勝者は、票が最大の絵の持ち主だけ(自分の絵への票は票数に入らない)', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...VOTE_MODES),
        fc.integer({ min: 2, max: 8 }),
        fc.array(fc.nat(7), { minLength: 8, maxLength: 8 }),
        (mode, n, picks) => {
          let state = toVoting(mode, n);
          const players = keys(n);
          for (const [i, by] of players.entries()) {
            if (state.phase !== 'playing') break;
            const others = players.filter((key) => key !== by);
            const target = others[(picks[i] ?? 0) % others.length] as PlayerKey;
            state = apply(state, { type: 'vote', by, drawingId: drawingOf(target) });
          }
          if (state.phase !== 'finished') return false;
          const tally = state.result.tally ?? {};
          const max = Math.max(...Object.values(tally));
          const expected = players.filter((key) => tally[drawingOf(key)] === max);
          return [...state.result.winners].sort().join() === expected.sort().join();
        },
      ),
    );
  });

  it('Property 20: 2人でも、規則どおりに並べると必ず finished になり、両方が勝者になる', () => {
    fc.assert(
      fc.property(fc.constantFrom(...VOTE_MODES), (mode) => {
        const [a, b] = keys(2) as [PlayerKey, PlayerKey];
        let state = toVoting(mode, 2);
        state = apply(state, { type: 'vote', by: a, drawingId: drawingOf(b) });
        state = apply(state, { type: 'vote', by: b, drawingId: drawingOf(a) });
        return state.phase === 'finished' && state.result.winners.length === 2;
      }),
    );
  });

  it('Property 20: どんな出来事の列でも、スキップを重ねれば finished になる', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...VOTE_MODES),
        fc.integer({ min: 2, max: 8 }),
        fc.array(stepArb, { maxLength: 30 }),
        (mode, n, steps) => {
          let state = runSteps(mode, n, steps);
          for (let i = 0; i < 3 && state.phase === 'playing'; i += 1) {
            // 場面が変わるたびに待ち時間が数え直されるので、時計を進めてから飛ばす
            const ctx = makeCtx({ now: 10_000_000 * (i + 1) });
            state = apply(state, { type: 'skip', by: 'red:cat' }, ctx);
          }
          return state.phase === 'finished';
        },
      ),
    );
  });

  it('状態が変わるたびに version が 1 だけ増える', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...VOTE_MODES),
        fc.integer({ min: 2, max: 8 }),
        fc.array(stepArb, { maxLength: 40 }),
        (mode, n, steps) => {
          const players = keys(n);
          let state: GameData = begin(mode, n);
          for (const step of steps) {
            if (state.phase !== 'playing') break;
            const by = players[step.who % n] as PlayerKey;
            const event: GameEvent =
              step.kind === 'vote'
                ? { type: 'vote', by, drawingId: Object.values(tablesOf(state).drawings)[0] ?? 'x' }
                : { type: 'drawing', by, drawingId: drawingOf(by) };
            const result = reduceGame(state, event, makeCtx());
            if (!result.ok) continue;
            if (result.state.version !== state.version + 1) return false;
            state = result.state;
          }
          return true;
        },
      ),
    );
  });
});
