import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { SKIP_AFTER_MS } from '../room-modes.js';
import { SECRET_WORDS } from './content.js';
import { reduceGame } from './index.js';
import { LOBBY, keys, makeCtx } from './test-support.js';
import { toGameView } from './view.js';
import { currentDrawer, secretRecipient, type WhatsThisPlaying } from './whats-this.js';
import type { GameContext, GameData, GameEvent, PlayerKey } from './types.js';

function begin(n: number, ctx: Partial<GameContext> = {}): WhatsThisPlaying {
  const result = reduceGame(
    LOBBY,
    { type: 'start', players: keys(n) },
    makeCtx({ enabledModes: ['whats_this'], ...ctx }),
  );
  if (!result.ok || result.state.phase !== 'playing' || result.state.mode !== 'whats_this') {
    throw new Error('start failed');
  }
  return result.state;
}

function apply(state: GameData, event: GameEvent, ctx = makeCtx()): GameData {
  const result = reduceGame(state, event, ctx);
  if (!result.ok) throw new Error(`${event.type}: ${result.error}`);
  return result.state;
}

function asPlaying(state: GameData): WhatsThisPlaying {
  if (state.phase !== 'playing' || state.mode !== 'whats_this') throw new Error('not playing');
  return state;
}

const drawerOf = (state: GameData): PlayerKey => currentDrawer(asPlaying(state)) as PlayerKey;

/** 出題者が絵を送って、推測の場面にする */
function draw(state: GameData, drawingId = 'pic'): GameData {
  return apply(state, { type: 'drawing', by: drawerOf(state), drawingId });
}

/** 出題者でない最初の人 */
function guesserOf(state: GameData): PlayerKey {
  const playing = asPlaying(state);
  return playing.order.find((key) => key !== currentDrawer(playing)) as PlayerKey;
}

const comment = (by: PlayerKey, text: string): GameEvent => ({
  type: 'comment',
  by,
  text,
  commentId: 'c1',
});

/** 今のラウンドを、正解で終える */
function solveRound(state: GameData): GameData {
  const playing = asPlaying(draw(state));
  return apply(playing, comment(guesserOf(playing), playing.secretWord));
}

const sum = (scores: Record<string, number>): number =>
  Object.values(scores).reduce((a, b) => a + b, 0);

describe('whats_this の規則', () => {
  it('start: ラウンド数は人の数。1ラウンド目の出題者は order[0]。全員 0 点。秘密の言葉が一覧から選ばれる', () => {
    const state = begin(3);
    expect(state).toMatchObject({ round: 1, step: 'drawing', roundDrawingId: null, reveal: null });
    expect(state.scores).toEqual(Object.fromEntries(keys(3).map((key) => [key, 0])));
    expect(currentDrawer(state)).toBe(state.order[0]);
    expect(SECRET_WORDS.some((entry) => entry.word === state.secretWord)).toBe(true);
    const entry = SECRET_WORDS.find((e) => e.word === state.secretWord);
    expect(state.aliases).toEqual(entry?.aliases);
    expect(toGameView(state, 3)).toMatchObject({ round: 1, rounds: 3 });
  });

  it('秘密の言葉の受取人は、今のラウンドの出題者だけ', () => {
    const state = begin(3);
    expect(secretRecipient(state)).toBe(state.order[0]);
    expect(secretRecipient(LOBBY)).toBeNull();
    const next = asPlaying(solveRound(state));
    expect(secretRecipient(next)).toBe(next.order[1]);
  });

  it('GameView に、秘密の言葉も Alias も含まれない(playing の全場面)', () => {
    const state = begin(3);
    const guessing = asPlaying(draw(state));
    for (const s of [state, guessing]) {
      const json = JSON.stringify(toGameView(s, 3));
      expect(json).not.toContain(s.secretWord);
      for (const alias of s.aliases) expect(json).not.toContain(alias);
    }
  });

  it('2人では始まらない(MODE_MIN_HUMANS が 3。プレイテスト 2)', () => {
    const result = reduceGame(
      LOBBY,
      { type: 'start', players: keys(2) },
      makeCtx({ enabledModes: ['whats_this'] }),
    );
    expect(result).toEqual({ ok: false, error: 'not_enough_players' });
  });
  it('3人で始めて、答える人が1人抜けても、残りの2人で最後まで進む(プレイテスト 2)', () => {
    let state: GameData = begin(3);
    const [first, second, third] = asPlaying(state).order as [PlayerKey, PlayerKey, PlayerKey];
    const word1 = asPlaying(state).secretWord;
    state = draw(state);
    state = apply(state, comment(second, word1));
    expect(asPlaying(state)).toMatchObject({
      round: 2,
      step: 'drawing',
      reveal: { word: word1, winner: second },
    });
    // 3人目(まだ出題していない)が抜ける。残りの2人で続ける
    state = apply(state, { type: 'left', who: third, humansLeft: 2 });
    expect(asPlaying(state).order).toEqual([first, second]);
    expect(currentDrawer(asPlaying(state))).toBe(second);
    const word2 = asPlaying(state).secretWord;
    state = draw(state);
    state = apply(state, comment(first, word2));
    expect(state).toMatchObject({ phase: 'finished', mode: 'whats_this' });
    if (state.phase !== 'finished') return;
    expect(state.result.scores).toEqual({ [first]: 2, [second]: 2, [third]: 0 });
    expect([...state.result.winners].sort()).toEqual([first, second].sort());
  });

  for (const n of [3, 4, 8]) {
    it(`${n}人: ${n} ラウンドで finished。出題者は order の順番に交代する`, () => {
      let state: GameData = begin(n);
      const order = asPlaying(state).order;
      for (let i = 0; i < n; i += 1) {
        expect(state.phase).toBe('playing');
        expect(drawerOf(state)).toBe(order[i]);
        state = solveRound(state);
      }
      expect(state).toMatchObject({ phase: 'finished' });
    });
  }

  it('正解の判定は整形して比べる: 大文字、全角、カタカナ、Alias でも正解', () => {
    const base = begin(3);
    const word = base.secretWord;
    const alias = base.aliases[0] as string;
    const variants = [word.toUpperCase(), ` ${word} `, `${word}!`, alias];
    for (const text of variants) {
      const guessing = asPlaying(draw(base));
      const result = apply(guessing, comment(guesserOf(guessing), text));
      expect(asPlaying(result).round, text).toBe(2);
    }
  });

  it('間違いは、状態を変えない(同じ参照を返す)', () => {
    const guessing = asPlaying(draw(begin(3)));
    for (const text of ['zzzz', '', '!!!']) {
      const result = reduceGame(guessing, comment(guesserOf(guessing), text), makeCtx());
      expect(result).toMatchObject({ ok: true });
      if (result.ok) expect(result.state).toBe(guessing);
    }
  });

  it('wrong_phase: 出題者の答え、絵の前の答え、参加者でない人の答え', () => {
    const drawing = begin(3);
    expect(reduceGame(drawing, comment(guesserOf(drawing), drawing.secretWord), makeCtx())).toEqual(
      {
        ok: false,
        error: 'wrong_phase',
      },
    );
    const guessing = asPlaying(draw(drawing));
    expect(
      reduceGame(guessing, comment(drawerOf(guessing), guessing.secretWord), makeCtx()),
    ).toEqual({ ok: false, error: 'wrong_phase' });
    expect(reduceGame(guessing, comment('gray:koala', guessing.secretWord), makeCtx())).toEqual({
      ok: false,
      error: 'wrong_phase',
    });
  });

  it('wrong_phase: 出題者でない人の絵、推測の場面での絵', () => {
    const drawing = begin(3);
    expect(
      reduceGame(drawing, { type: 'drawing', by: guesserOf(drawing), drawingId: 'x' }, makeCtx()),
    ).toEqual({ ok: false, error: 'wrong_phase' });
    const guessing = draw(drawing);
    expect(
      reduceGame(guessing, { type: 'drawing', by: drawerOf(guessing), drawingId: 'y' }, makeCtx()),
    ).toEqual({ ok: false, error: 'wrong_phase' });
  });

  it('vote は wrong_phase', () => {
    const state = begin(3);
    expect(reduceGame(state, { type: 'vote', by: 'red:cat', drawingId: 'x' }, makeCtx())).toEqual({
      ok: false,
      error: 'wrong_phase',
    });
  });

  it('スキップ: 45 秒以上たてば、答えだけを公開して次のラウンドへ(勝者なし。絵の前でも後でも)', () => {
    const now = 1_000 + SKIP_AFTER_MS;
    const drawing = begin(3);
    const skippedDrawing = asPlaying(
      apply(drawing, { type: 'skip', by: 'red:cat' }, makeCtx({ now })),
    );
    expect(skippedDrawing).toMatchObject({
      round: 2,
      step: 'drawing',
      reveal: { word: drawing.secretWord, winner: null },
      stepStartedAt: now,
    });
    expect(sum(skippedDrawing.scores)).toBe(0);
    const guessing = asPlaying(draw(drawing));
    const skippedGuessing = asPlaying(
      apply(guessing, { type: 'skip', by: 'red:cat' }, makeCtx({ now })),
    );
    expect(skippedGuessing).toMatchObject({ round: 2, reveal: { winner: null } });
    expect(sum(skippedGuessing.scores)).toBe(0);
  });

  it('スキップは、45 秒より前なら wrong_phase', () => {
    expect(
      reduceGame(
        begin(3),
        { type: 'skip', by: 'red:cat' },
        makeCtx({ now: 1_000 + SKIP_AFTER_MS - 1 }),
      ),
    ).toEqual({ ok: false, error: 'wrong_phase' });
  });

  it('最後のラウンドをスキップすると finished。点が 0 なら勝者なし', () => {
    const now = 1_000 + SKIP_AFTER_MS;
    let state: GameData = begin(3);
    state = apply(state, { type: 'skip', by: 'red:cat' }, makeCtx({ now }));
    state = apply(state, { type: 'skip', by: 'red:cat' }, makeCtx({ now: now + SKIP_AFTER_MS }));
    state = apply(
      state,
      { type: 'skip', by: 'red:cat' },
      makeCtx({ now: now + 2 * SKIP_AFTER_MS }),
    );
    expect(state).toMatchObject({ phase: 'finished', result: { winners: [] } });
  });

  it('得点の高い人が勝者(同点は全員)', () => {
    const now = 1_000 + SKIP_AFTER_MS;
    let state: GameData = begin(3);
    const [a, b, c] = asPlaying(state).order as [PlayerKey, PlayerKey, PlayerKey];
    state = solveRound(state); // a が出題、b が答える: a=1 b=1
    state = apply(state, { type: 'skip', by: a }, makeCtx({ now })); // b の出題を飛ばす
    state = solveRound(state); // c が出題、a が答える: c=1 a=2
    expect(state).toMatchObject({ phase: 'finished' });
    if (state.phase !== 'finished') return;
    expect(state.result.scores).toEqual({ [a]: 2, [b]: 1, [c]: 1 });
    expect(state.result.winners).toEqual([a]);
  });

  describe('退出', () => {
    it('今の出題者が抜けると、そのラウンドを飛ばして次へ(45 秒を待たない)。ラウンド数も減る', () => {
      const state = begin(4);
      const [a, b, c, d] = state.order as [PlayerKey, PlayerKey, PlayerKey, PlayerKey];
      const next = asPlaying(apply(state, { type: 'left', who: a, humansLeft: 3 }));
      expect(next.order).toEqual([b, c, d]);
      expect(next).toMatchObject({
        round: 1,
        step: 'drawing',
        reveal: { word: state.secretWord, winner: null },
      });
      expect(currentDrawer(next)).toBe(b);
      expect(toGameView(next, 3)).toMatchObject({ round: 1, rounds: 3 });
    });

    it('最後の出題者が抜けると finished', () => {
      let state: GameData = begin(3);
      state = solveRound(state);
      state = solveRound(state);
      const last = drawerOf(state);
      state = apply(state, { type: 'left', who: last, humansLeft: 2 });
      expect(state).toMatchObject({ phase: 'finished' });
      if (state.phase === 'finished') expect(state.result.scores).toBeTruthy();
    });

    it('答える人が抜けても、ラウンドは続く。2人未満になったら終わる', () => {
      const state = asPlaying(draw(begin(3)));
      const guesser = guesserOf(state);
      const after = asPlaying(apply(state, { type: 'left', who: guesser, humansLeft: 2 }));
      expect(after).toMatchObject({ round: 1, step: 'guessing' });
      expect(after.order).not.toContain(guesser);
      const alone = apply(after, { type: 'left', who: guesserOf(after), humansLeft: 1 });
      expect(alone).toMatchObject({ phase: 'finished' });
    });

    it('あとの順番の人が抜けると、その人の出題はなくなる。前の順番の人が抜けても、今の出題者は変わらない', () => {
      const state = begin(4);
      const [a, b, c, d] = state.order as [PlayerKey, PlayerKey, PlayerKey, PlayerKey];
      const afterFuture = asPlaying(apply(state, { type: 'left', who: c, humansLeft: 3 }));
      expect(afterFuture.order).toEqual([a, b, d]);
      expect(currentDrawer(afterFuture)).toBe(a);

      const round2 = asPlaying(solveRound(state)); // b が出題
      expect(currentDrawer(round2)).toBe(b);
      const afterPast = asPlaying(apply(round2, { type: 'left', who: a, humansLeft: 3 }));
      expect(afterPast.order).toEqual([b, c, d]);
      expect(afterPast.round).toBe(1);
      expect(currentDrawer(afterPast)).toBe(b);
    });

    it('部屋の順番にいない人が抜けても、状態は変わらない。人が0人なら勝者なしで finished', () => {
      const state = begin(3);
      const same = reduceGame(state, { type: 'left', who: 'gray:koala', humansLeft: 3 }, makeCtx());
      expect(same).toMatchObject({ ok: true });
      if (same.ok) expect(same.state).toBe(state);
      expect(apply(state, { type: 'left', who: 'red:cat', humansLeft: 0 })).toMatchObject({
        phase: 'finished',
        result: { winners: [] },
      });
    });
  });
});

type Step = { kind: 'drawing' | 'right' | 'wrong' | 'skip' | 'left'; who: number };

const stepArb = fc.record({
  kind: fc.constantFrom('drawing', 'right', 'wrong', 'skip', 'left'),
  who: fc.nat(7),
}) as fc.Arbitrary<Step>;

describe('whats_this のプロパティ', () => {
  it('Property 7: 最初の正解だけが勝つ。ラウンドの点は、勝者と出題者の +1 ずつだけ', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 3, max: 8 }),
        fc.array(stepArb, { maxLength: 60 }),
        (n, steps) => {
          let state: GameData = begin(n);
          let now = 1_000;
          let humans = n;
          for (const step of steps) {
            if (state.phase !== 'playing' || state.mode !== 'whats_this') break;
            const before = state;
            const by = keys(n)[step.who % n] as PlayerKey;
            let event: GameEvent;
            if (step.kind === 'drawing') event = { type: 'drawing', by, drawingId: 'p' };
            else if (step.kind === 'right') event = comment(by, state.secretWord);
            else if (step.kind === 'wrong') event = comment(by, 'no-such-word');
            else if (step.kind === 'skip') {
              now += SKIP_AFTER_MS;
              event = { type: 'skip', by };
            } else {
              if (humans <= 1) continue;
              humans -= 1;
              event = { type: 'left', who: by, humansLeft: humans };
            }
            const result = reduceGame(state, event, makeCtx({ now }));
            if (!result.ok) continue;
            state = result.state;
            const delta =
              sum(
                state.phase === 'finished' ? (state.result.scores ?? {}) : asPlaying(state).scores,
              ) - sum(asPlaying(before).scores);
            // ラウンドが終わる出来事だけが点を動かし、その動きは 0 か 2(勝者 +1、出題者 +1)
            if (delta !== 0 && delta !== 2) return false;
            if (step.kind === 'wrong' && delta !== 0) return false;
            if (step.kind === 'drawing' && delta !== 0) return false;
            if (step.kind === 'skip' && delta !== 0) return false;
            if (step.kind === 'left' && delta !== 0) return false;
          }
          return true;
        },
      ),
    );
  });

  it('Property 7: 正解を送ったあと、同じ正解をもう一度送っても、点は増えない', () => {
    fc.assert(
      fc.property(fc.integer({ min: 3, max: 8 }), (n) => {
        const guessing = asPlaying(draw(begin(n)));
        const by = guesserOf(guessing);
        const event = comment(by, guessing.secretWord);
        const first = apply(guessing, event);
        const again = reduceGame(first, event, makeCtx());
        if (first.phase === 'finished') return !again.ok;
        // 次のラウンドは絵の場面なので、答えは受け付けられない
        return !again.ok && again.error === 'wrong_phase';
      }),
    );
  });

  it('Property 20: 3人で、規則どおりに答えていくと、3ラウンドで finished になる。途中で1人抜けても終わる', () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 0.999999, noNaN: true }), fc.boolean(), (r, leave) => {
        let state: GameData = begin(3, { random: () => r });
        let rounds = 0;
        while (state.phase === 'playing') {
          if (leave && rounds === 1) {
            // 2ラウンド目の前に、出題者でない人が1人抜けて、2人になる
            state = apply(state, { type: 'left', who: guesserOf(state), humansLeft: 2 });
            if (state.phase !== 'playing') return false;
          }
          state = solveRound(state);
          rounds += 1;
          if (rounds > 3) return false;
        }
        // 抜けたのは出題を終えた人なので、残りの2人の出題が続き、合計は3ラウンドのまま
        return state.phase === 'finished' && rounds === 3;
      }),
    );
  });

  it('Property 14: どんな出来事の列のあとでも、スキップを重ねれば finished になる', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 3, max: 8 }),
        fc.array(stepArb, { maxLength: 30 }),
        (n, steps) => {
          let state: GameData = begin(n);
          let now = 1_000;
          for (const step of steps) {
            if (state.phase !== 'playing') break;
            const by = keys(n)[step.who % n] as PlayerKey;
            const event: GameEvent =
              step.kind === 'drawing'
                ? { type: 'drawing', by, drawingId: 'p' }
                : step.kind === 'right' && state.mode === 'whats_this'
                  ? comment(by, state.secretWord)
                  : { type: 'skip', by };
            now += step.kind === 'skip' ? SKIP_AFTER_MS : 0;
            const result = reduceGame(state, event, makeCtx({ now }));
            if (result.ok) state = result.state;
          }
          for (let i = 0; i < 9 && state.phase === 'playing'; i += 1) {
            now += SKIP_AFTER_MS;
            state = apply(state, { type: 'skip', by: 'red:cat' }, makeCtx({ now }));
          }
          return state.phase === 'finished';
        },
      ),
    );
  });
});
