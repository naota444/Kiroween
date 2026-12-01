import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { SKIP_AFTER_MS } from '../room-modes.js';
import { reduceGame } from './index.js';
import { chainActor, SKIPPED_WORD, type PictureChainPlaying } from './picture-chain.js';
import { LOBBY, keys, makeCtx } from './test-support.js';
import { toGameView } from './view.js';
import { hintChar, startsWithHint } from './text.js';
import type { GameData, GameEvent, PlayerKey } from './types.js';

function begin(n: number): PictureChainPlaying {
  const result = reduceGame(
    LOBBY,
    { type: 'start', players: keys(n) },
    makeCtx({ enabledModes: ['picture_chain'] }),
  );
  if (!result.ok || result.state.phase !== 'playing' || result.state.mode !== 'picture_chain') {
    throw new Error('start failed');
  }
  return result.state;
}

function asPlaying(state: GameData): PictureChainPlaying {
  if (state.phase !== 'playing' || state.mode !== 'picture_chain') throw new Error('not playing');
  return state;
}

function apply(state: GameData, event: GameEvent, ctx = makeCtx()): GameData {
  const result = reduceGame(state, event, ctx);
  if (!result.ok) throw new Error(`${event.type}: ${result.error}`);
  return result.state;
}

const actorOf = (state: GameData): PlayerKey => chainActor(asPlaying(state)) as PlayerKey;

const draw = (state: GameData, drawingId: string): GameData =>
  apply(state, { type: 'drawing', by: actorOf(state), drawingId });

const say = (state: GameData, text: string): GameData =>
  apply(state, { type: 'comment', by: actorOf(state), text, commentId: 'c' });

const result = (state: GameData, event: GameEvent, now = 1_000) =>
  reduceGame(state, event, makeCtx({ now }));

describe('picture_chain の規則', () => {
  it('start: 1人目が描く。hint はなく、絵も言葉もまだない', () => {
    const state = begin(3);
    expect(state).toMatchObject({ cursor: 0, step: 'draw', hint: null, drawings: [], words: [] });
    expect(actorOf(state)).toBe(state.order[0]);
  });

  it('2人: 描く → 言葉を答えて描く → 最初の人が最後の絵の言葉を答える、で finished(絵2枚、言葉2つ)', () => {
    let state: GameData = begin(2);
    const [a, b] = asPlaying(state).order as [PlayerKey, PlayerKey];
    state = draw(state, 'd0');
    expect(asPlaying(state)).toMatchObject({ step: 'word', cursor: 0 });
    expect(actorOf(state)).toBe(b);
    state = say(state, 'りんご');
    expect(asPlaying(state)).toMatchObject({ step: 'draw', cursor: 1, hint: 'ご' });
    expect(actorOf(state)).toBe(b);
    state = draw(state, 'd1');
    expect(asPlaying(state)).toMatchObject({ step: 'word', cursor: 1 });
    expect(actorOf(state)).toBe(a);
    state = say(state, 'ごりら');
    expect(state).toMatchObject({
      phase: 'finished',
      mode: 'picture_chain',
      result: { winners: [], panels: ['d0', 'd1'], words: ['りんご', 'ごりら'] },
    });
  });

  it('4人: 全員の絵と言葉が、順番に並ぶ', () => {
    let state: GameData = begin(4);
    const words = ['りんご', 'ごりら', 'らっぱ', 'ぱん'];
    for (let i = 0; i < 4; i += 1) {
      state = draw(state, `d${i}`);
      state = say(state, words[i] as string);
    }
    expect(state).toMatchObject({
      phase: 'finished',
      result: { panels: ['d0', 'd1', 'd2', 'd3'], words },
    });
  });

  it('最初の言葉は何でもよい。ヒントは、末尾の「ー」と小さい仮名を直した最後の文字', () => {
    let state: GameData = draw(begin(3), 'd0');
    state = say(state, 'コーヒー');
    expect(asPlaying(state).hint).toBe('ひ');
    state = draw(state, 'd1');
    state = say(state, 'ひよこ');
    expect(asPlaying(state).hint).toBe('こ');
  });

  it('invalid_word: ヒントで始まらない言葉。状態は変わらず、もう一度送れる', () => {
    let state: GameData = draw(begin(3), 'd0');
    state = say(state, 'りんご');
    state = draw(state, 'd1');
    const by = actorOf(state);
    expect(result(state, { type: 'comment', by, text: 'いぬ', commentId: 'c' })).toEqual({
      ok: false,
      error: 'invalid_word',
    });
    state = say(state, 'ゴリラ'); // カタカナでも、整形して合えば通る
    expect(asPlaying(state)).toMatchObject({ step: 'draw', cursor: 2, hint: 'ら' });
  });

  it('invalid_word: 整形すると空になる言葉(最初の言葉でも)', () => {
    const state = draw(begin(3), 'd0');
    expect(
      result(state, { type: 'comment', by: actorOf(state), text: '!!!', commentId: 'c' }),
    ).toEqual({ ok: false, error: 'invalid_word' });
  });

  it('wrong_phase: 描く番でない人の絵、答える番でない人の言葉、場面が違う出来事', () => {
    const state = begin(3);
    const other = state.order[1] as PlayerKey;
    const drawer = actorOf(state);
    expect(result(state, { type: 'drawing', by: other, drawingId: 'x' })).toEqual({
      ok: false,
      error: 'wrong_phase',
    });
    expect(result(state, { type: 'comment', by: drawer, text: 'ねこ', commentId: 'c' })).toEqual({
      ok: false,
      error: 'wrong_phase',
    });
    const word = draw(state, 'd0');
    expect(result(word, { type: 'drawing', by: other, drawingId: 'x' })).toEqual({
      ok: false,
      error: 'wrong_phase',
    });
    expect(result(word, { type: 'comment', by: drawer, text: 'ねこ', commentId: 'c' })).toEqual({
      ok: false,
      error: 'wrong_phase',
    });
    expect(result(word, { type: 'vote', by: other, drawingId: 'x' })).toEqual({
      ok: false,
      error: 'wrong_phase',
    });
  });

  it('スキップ(言葉の場面): 言葉は "-"、ヒントはなし。次の人は何でも描ける', () => {
    let state: GameData = draw(begin(3), 'd0');
    state = apply(state, { type: 'skip', by: 'red:cat' }, makeCtx({ now: 1_000 + SKIP_AFTER_MS }));
    expect(asPlaying(state)).toMatchObject({
      step: 'draw',
      cursor: 1,
      hint: null,
      words: [SKIPPED_WORD],
    });
  });

  it('スキップ(描く場面): 絵は空、言葉は "-" で、答える場面は作らず、次の人が描く', () => {
    let state: GameData = begin(3);
    state = apply(state, { type: 'skip', by: 'red:cat' }, makeCtx({ now: 1_000 + SKIP_AFTER_MS }));
    expect(asPlaying(state)).toMatchObject({
      step: 'draw',
      cursor: 1,
      drawings: [null],
      words: [SKIPPED_WORD],
    });
  });

  it('スキップは、45 秒より前なら wrong_phase。最後の場面のスキップで finished', () => {
    const state = begin(2);
    expect(result(state, { type: 'skip', by: 'red:cat' }, 1_000 + SKIP_AFTER_MS - 1)).toEqual({
      ok: false,
      error: 'wrong_phase',
    });
    let s: GameData = apply(state, { type: 'skip', by: 'red:cat' }, makeCtx({ now: 50_000 }));
    s = apply(s, { type: 'skip', by: 'red:cat' }, makeCtx({ now: 100_000 }));
    expect(s).toMatchObject({
      phase: 'finished',
      result: { panels: [null, null], words: ['-', '-'] },
    });
  });

  it('退出: 今の人が抜けると skip と同じ(待たない)。ほかの人なら変わらない', () => {
    const state = draw(begin(3), 'd0');
    const actor = actorOf(state);
    const other = asPlaying(state).order.find((k) => k !== actor) as PlayerKey;
    const same = result(state, { type: 'left', who: other, humansLeft: 2 });
    expect(same).toMatchObject({ ok: true });
    if (same.ok) expect(same.state).toBe(state);
    const next = apply(state, { type: 'left', who: actor, humansLeft: 2 });
    expect(asPlaying(next)).toMatchObject({ step: 'draw', cursor: 1, words: [SKIPPED_WORD] });
  });

  it('退出: 人が0人なら、勝者なしで finished', () => {
    expect(apply(begin(2), { type: 'left', who: 'red:cat', humansLeft: 0 })).toMatchObject({
      phase: 'finished',
      result: { winners: [] },
    });
  });

  it('GameView に、言葉と hint が出る', () => {
    let state: GameData = draw(begin(3), 'd0');
    state = say(state, 'りんご');
    const view = toGameView(state, 3);
    expect(view).toMatchObject({ step: 'drawing', hint: 'ご' });
    expect(view.panels).toEqual([{ drawingId: 'd0', label: null, word: 'りんご' }]);
  });
});

type Step = { kind: 'draw' | 'good' | 'bad' | 'skip' | 'left'; who: number };
const stepArb = fc.record({
  kind: fc.constantFrom('draw', 'good', 'bad', 'skip', 'left'),
  who: fc.nat(7),
}) as fc.Arbitrary<Step>;

/** ヒントで始まる言葉(「あ」で始まり、最後の文字がバラバラ) */
const wordFor = (hint: string | null, tail: string): string => `${hint ?? 'あ'}${tail}`;

describe('picture_chain のプロパティ', () => {
  it('Property 9: 受け付けた言葉(最初以外)は、直前のヒントで始まる。ヒントは言葉の最後の文字', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 2, max: 8 }),
        fc.array(stepArb, { maxLength: 60 }),
        fc.array(fc.constantFrom('あ', 'い', 'ん', 'ー', 'ゃ', 'k', 'ア'), {
          minLength: 1,
          maxLength: 60,
        }),
        (n, steps, tails) => {
          let state: GameData = begin(n);
          let now = 1_000;
          let humans = n;
          let tailIndex = 0;
          for (const step of steps) {
            if (state.phase !== 'playing' || state.mode !== 'picture_chain') break;
            const actor = chainActor(state) as PlayerKey;
            const tail = tails[tailIndex++ % tails.length] as string;
            let event: GameEvent;
            if (step.kind === 'draw') event = { type: 'drawing', by: actor, drawingId: 'p' };
            else if (step.kind === 'good') {
              event = {
                type: 'comment',
                by: actor,
                text: wordFor(state.hint, tail),
                commentId: 'c',
              };
            } else if (step.kind === 'bad') {
              event = { type: 'comment', by: actor, text: 'zzz', commentId: 'c' };
            } else if (step.kind === 'skip') {
              now += SKIP_AFTER_MS;
              event = { type: 'skip', by: actor };
            } else {
              if (humans <= 1) continue;
              humans -= 1;
              event = { type: 'left', who: actor, humansLeft: humans };
            }
            const before = state;
            const r = reduceGame(state, event, makeCtx({ now }));
            if (!r.ok) {
              // 拒否された言葉は、状態を変えない
              continue;
            }
            state = r.state;
            if (event.type === 'comment' && state.phase !== 'finished' && state.phase !== 'lobby') {
              const word = event.text;
              if (
                before.phase === 'playing' &&
                before.mode === 'picture_chain' &&
                before.hint !== null
              ) {
                if (!startsWithHint(word, before.hint)) return false;
              }
              if (asPlaying(state).hint !== hintChar(word)) return false;
            }
          }
          return true;
        },
      ),
    );
  });

  it('Property 20: 2人でも、規則どおりに並べると必ず finished(描くのが2回、言葉が2つ)', () => {
    fc.assert(
      fc.property(fc.constantFrom('あ', 'い', 'う', 'ん', 'ー'), (tail) => {
        let state: GameData = begin(2);
        let draws = 0;
        let words = 0;
        while (state.phase === 'playing') {
          if (asPlaying(state).step === 'draw') {
            state = draw(state, `d${draws}`);
            draws += 1;
          } else {
            state = say(state, wordFor(asPlaying(state).hint, `${tail}い`));
            words += 1;
          }
          if (draws + words > 10) return false;
        }
        return draws === 2 && words === 2 && state.phase === 'finished';
      }),
    );
  });

  it('Property 14: どんな列のあとでも、スキップを重ねれば finished になる', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 2, max: 8 }),
        fc.array(stepArb, { maxLength: 40 }),
        (n, steps) => {
          let state: GameData = begin(n);
          let now = 1_000;
          for (const step of steps) {
            if (state.phase !== 'playing' || state.mode !== 'picture_chain') break;
            const actor = chainActor(state) as PlayerKey;
            const event: GameEvent =
              step.kind === 'draw'
                ? { type: 'drawing', by: actor, drawingId: 'p' }
                : step.kind === 'good'
                  ? { type: 'comment', by: actor, text: wordFor(state.hint, 'い'), commentId: 'c' }
                  : { type: 'skip', by: actor };
            now += SKIP_AFTER_MS;
            const r = reduceGame(state, event, makeCtx({ now }));
            if (r.ok) state = r.state;
          }
          for (let i = 0; i < 20 && state.phase === 'playing'; i += 1) {
            now += SKIP_AFTER_MS;
            state = apply(state, { type: 'skip', by: 'red:cat' }, makeCtx({ now }));
          }
          return state.phase === 'finished';
        },
      ),
    );
  });
});
