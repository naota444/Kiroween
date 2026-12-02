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

/** 審査の場面なら、審査員が使えなかったことにして終わらせる(同点の全員が勝者) */
function failJudging(state: GameData): GameData {
  return stepOf(state) === 'judging' ? apply(state, { type: 'judge_failed' }) : state;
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

  it('2人: 互いに相手へ票を入れると必ず同点で、finished にならず judging に進む(待ち時間も数え直す)', () => {
    const [a, b] = keys(2) as [PlayerKey, PlayerKey];
    let state = toVoting(mode, 2);
    state = apply(state, { type: 'vote', by: a, drawingId: drawingOf(b) });
    state = apply(state, { type: 'vote', by: b, drawingId: drawingOf(a) }, makeCtx({ now: 5_000 }));
    expect(stepOf(state)).toBe('judging');
    if (state.phase !== 'playing') throw new Error('not playing');
    expect(state.stepStartedAt).toBe(5_000);
    const view = toGameView(state, 2);
    expect(view).toMatchObject({ phase: 'playing', step: 'judging', actors: [], votes: null });
    expect(view.panels.map((p) => p.drawingId).sort()).toEqual([drawingOf(a), drawingOf(b)].sort());
    expect(view.result).toBeNull();
  });
  it('judging: judged で、選ばれた絵の持ち主1人が勝者になり、judge に reason が入る', () => {
    const [a, b] = keys(2) as [PlayerKey, PlayerKey];
    let state = toVoting(mode, 2);
    state = apply(state, { type: 'vote', by: a, drawingId: drawingOf(b) });
    state = apply(state, { type: 'vote', by: b, drawingId: drawingOf(a) });
    state = apply(state, { type: 'judged', drawingId: drawingOf(b), reason: 'Great colors!' });
    expect(state).toMatchObject({ phase: 'finished', mode });
    if (state.phase !== 'finished') return;
    expect(state.result.winners).toEqual([b]);
    expect(state.result.judge).toEqual({ winner: b, reason: 'Great colors!' });
    expect(state.result.tally).toEqual({ [drawingOf(a)]: 1, [drawingOf(b)]: 1 });
    expect(toGameView(state, 2).result?.judge).toEqual({ winner: b, reason: 'Great colors!' });
  });
  it('judging: judge_failed と skip は、同点の全員が勝者で、judge は null', () => {
    const [a, b] = keys(2) as [PlayerKey, PlayerKey];
    let state = toVoting(mode, 2);
    state = apply(state, { type: 'vote', by: a, drawingId: drawingOf(b) });
    state = apply(state, { type: 'vote', by: b, drawingId: drawingOf(a) });
    const failed = apply(state, { type: 'judge_failed' });
    const skipped = apply(state, { type: 'skip', by: a }, makeCtx({ now: 1_000 + SKIP_AFTER_MS }));
    for (const done of [failed, skipped]) {
      expect(done.phase).toBe('finished');
      if (done.phase !== 'finished') return;
      expect([...done.result.winners].sort()).toEqual([a, b].sort());
      expect(done.result.judge).toBeNull();
      expect(toGameView(done, 2).result?.judge).toBeNull();
    }
  });
  it('judging: 同点の絵でない id と空の reason は、審査員が使えなかったことになる', () => {
    const [a, b, c] = keys(3) as [PlayerKey, PlayerKey, PlayerKey];
    let state = toVoting(mode, 3);
    state = apply(state, { type: 'vote', by: a, drawingId: drawingOf(b) });
    state = apply(state, { type: 'vote', by: b, drawingId: drawingOf(a) });
    state = apply(state, { type: 'vote', by: c, drawingId: drawingOf(a) });
    // a が2票、b が1票。同点ではないので judging には入らない
    expect(state.phase).toBe('finished');
    let tie = toVoting(mode, 4);
    tie = apply(tie, { type: 'vote', by: keys(4)[0] as PlayerKey, drawingId: drawingOf(b) });
    tie = apply(tie, { type: 'vote', by: keys(4)[1] as PlayerKey, drawingId: drawingOf(c) });
    tie = apply(tie, { type: 'vote', by: keys(4)[2] as PlayerKey, drawingId: drawingOf(b) });
    tie = apply(tie, { type: 'vote', by: keys(4)[3] as PlayerKey, drawingId: drawingOf(c) });
    expect(stepOf(tie)).toBe('judging');
    for (const event of [
      { type: 'judged', drawingId: drawingOf(a), reason: 'x' }, // 票が少ない絵
      { type: 'judged', drawingId: 'nope', reason: 'x' },
      { type: 'judged', drawingId: drawingOf(b), reason: '  ' },
    ] as const) {
      const done = apply(tie, event);
      expect(done.phase).toBe('finished');
      if (done.phase !== 'finished') return;
      expect([...done.result.winners].sort()).toEqual([b, c].sort());
      expect(done.result.judge).toBeNull();
    }
  });
  it('judging でないときの judged と judge_failed は wrong_phase(遅れた答えを捨てる)', () => {
    const states = [begin(mode, 2), toVoting(mode, 2)];
    for (const state of states) {
      for (const event of [
        { type: 'judged', drawingId: 'x', reason: 'x' },
        { type: 'judge_failed' },
      ] as const) {
        expect(reduceGame(state, event, makeCtx())).toEqual({ ok: false, error: 'wrong_phase' });
      }
    }
    const [a, b] = keys(2) as [PlayerKey, PlayerKey];
    let done = toVoting(mode, 2);
    done = apply(done, { type: 'vote', by: a, drawingId: drawingOf(b) });
    done = apply(done, { type: 'vote', by: b, drawingId: drawingOf(a) });
    done = apply(done, { type: 'judge_failed' });
    expect(reduceGame(done, { type: 'judge_failed' }, makeCtx())).toEqual({
      ok: false,
      error: 'wrong_phase',
    });
  });
  it('judging: 絵・票・スキップ前のスキップは wrong_phase。抜けても審査は続く(最後の1人が抜けたら勝者なし)', () => {
    const [a, b] = keys(2) as [PlayerKey, PlayerKey];
    let state = toVoting(mode, 2);
    state = apply(state, { type: 'vote', by: a, drawingId: drawingOf(b) });
    state = apply(state, { type: 'vote', by: b, drawingId: drawingOf(a) });
    for (const event of [
      { type: 'drawing', by: a, drawingId: 'late' },
      { type: 'vote', by: a, drawingId: drawingOf(b) },
      { type: 'skip', by: a },
    ] as const) {
      expect(reduceGame(state, event, makeCtx())).toEqual({ ok: false, error: 'wrong_phase' });
    }
    const afterLeft = apply(state, { type: 'left', who: a, humansLeft: 1 });
    expect(stepOf(afterLeft)).toBe('judging');
    const none = apply(afterLeft, { type: 'left', who: b, humansLeft: 0 });
    expect(none).toMatchObject({ phase: 'finished', result: { winners: [] } });
  });

  it('同数のときは judging に進み、審査員が使えなければ、最大の票の絵の持ち主全員が勝者になる', () => {
    const [a, b, c, d] = keys(4) as [PlayerKey, PlayerKey, PlayerKey, PlayerKey];
    let state = toVoting(mode, 4);
    state = apply(state, { type: 'vote', by: a, drawingId: drawingOf(b) });
    state = apply(state, { type: 'vote', by: b, drawingId: drawingOf(c) });
    state = apply(state, { type: 'vote', by: c, drawingId: drawingOf(b) });
    state = apply(state, { type: 'vote', by: d, drawingId: drawingOf(c) });
    expect(stepOf(state)).toBe('judging'); // b と c が2票ずつ
    state = failJudging(state);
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

  it('退出: 投票の場面で、まだ入れていない人が抜けて、残りがそろうと数える(同点なら judging)。出した絵は残る', () => {
    const [a, b, c] = keys(3) as [PlayerKey, PlayerKey, PlayerKey];
    let state = toVoting(mode, 3);
    state = apply(state, { type: 'vote', by: a, drawingId: drawingOf(b) });
    state = apply(state, { type: 'vote', by: b, drawingId: drawingOf(a) });
    state = apply(state, { type: 'left', who: c, humansLeft: 2 });
    expect(stepOf(state)).toBe('judging'); // a と b が1票ずつ
    state = failJudging(state);
    if (state.phase !== 'finished') throw new Error('not finished');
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

  it('拒否: 存在しない絵への票は invalid_field', () => {
    const [a] = keys(3) as [PlayerKey];
    const state = toVoting(mode, 3);
    expect(reduceGame(state, { type: 'vote', by: a, drawingId: 'nope' }, makeCtx())).toEqual({
      ok: false,
      error: 'invalid_field',
    });
  });
  it('自分の絵にも票を入れられ、票数に入る(プレイテスト 2)。2票目は wrong_phase', () => {
    const [a, b, c] = keys(3) as [PlayerKey, PlayerKey, PlayerKey];
    let state = toVoting(mode, 3);
    state = apply(state, { type: 'vote', by: a, drawingId: drawingOf(a) });
    expect(reduceGame(state, { type: 'vote', by: a, drawingId: drawingOf(b) }, makeCtx())).toEqual({
      ok: false,
      error: 'wrong_phase',
    });
    state = apply(state, { type: 'vote', by: b, drawingId: drawingOf(a) });
    state = apply(state, { type: 'vote', by: c, drawingId: drawingOf(c) });
    expect(state).toMatchObject({ phase: 'finished', mode });
    if (state.phase !== 'finished') return;
    expect(state.result.winners).toEqual([a]);
    expect(state.result.tally).toEqual({
      [drawingOf(a)]: 2,
      [drawingOf(b)]: 0,
      [drawingOf(c)]: 1,
    });
  });
  it('2人: それぞれ自分に入れると同点で judging。同じ絵に入れると、その持ち主が勝つ', () => {
    const [a, b] = keys(2) as [PlayerKey, PlayerKey];
    let own = toVoting(mode, 2);
    own = apply(own, { type: 'vote', by: a, drawingId: drawingOf(a) });
    own = apply(own, { type: 'vote', by: b, drawingId: drawingOf(b) });
    expect(stepOf(own)).toBe('judging');
    let same = toVoting(mode, 2);
    same = apply(same, { type: 'vote', by: a, drawingId: drawingOf(b) });
    same = apply(same, { type: 'vote', by: b, drawingId: drawingOf(b) });
    expect(same).toMatchObject({ phase: 'finished' });
    if (same.phase === 'finished') expect(same.result.winners).toEqual([b]);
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
  it('Property 5: 1人の絵は高々1枚、票は高々1つ(自分の絵への票も入る)。勝者は票が最大の絵の持ち主全員', () => {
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

  it('Property 5: 勝者は、票が最大の絵の持ち主だけ(自分の絵への票も数える)', () => {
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
            // 自分を含む全員の絵から選ぶ(プレイテスト 2)
            const target = players[(picks[i] ?? 0) % players.length] as PlayerKey;
            state = apply(state, { type: 'vote', by, drawingId: drawingOf(target) });
          }
          state = failJudging(state);
          if (state.phase !== 'finished') return false;
          const tally = state.result.tally ?? {};
          const max = Math.max(...Object.values(tally));
          const expected = players.filter((key) => tally[drawingOf(key)] === max);
          return [...state.result.winners].sort().join() === expected.sort().join();
        },
      ),
    );
  });

  it('Property 20: 2人でも、規則どおりに並べると judging を経て必ず finished になる(judged は1人、失敗は両方が勝者)', () => {
    fc.assert(
      fc.property(fc.constantFrom(...VOTE_MODES), (mode) => {
        const [a, b] = keys(2) as [PlayerKey, PlayerKey];
        let state = toVoting(mode, 2);
        state = apply(state, { type: 'vote', by: a, drawingId: drawingOf(b) });
        state = apply(state, { type: 'vote', by: b, drawingId: drawingOf(a) });
        if (stepOf(state) !== 'judging') return false;
        const judged = apply(state, { type: 'judged', drawingId: drawingOf(a), reason: 'ok' });
        const failed = apply(state, { type: 'judge_failed' });
        return (
          judged.phase === 'finished' &&
          judged.result.winners.length === 1 &&
          failed.phase === 'finished' &&
          failed.result.winners.length === 2
        );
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
          for (let i = 0; i < 4 && state.phase === 'playing'; i += 1) {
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
