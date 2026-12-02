import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { SKIP_AFTER_MS } from '../room-modes.js';
import { reduceGame } from './index.js';
import {
  MIN_CHAIN_TURNS,
  SKIPPED_WORD,
  chainActor,
  chainLinks,
  chainTurns,
  isLinked,
  type PictureChainPlaying,
} from './picture-chain.js';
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
const say = (state: GameData, text: string): GameData =>
  apply(state, { type: 'comment', by: actorOf(state), text, commentId: 'c' });
const draw = (state: GameData, drawingId: string): GameData =>
  apply(state, { type: 'drawing', by: actorOf(state), drawingId });
const result = (state: GameData, event: GameEvent, now = 1_000) =>
  reduceGame(state, event, makeCtx({ now }));
/** 1 Turn: 言葉を送って、絵を描く */
const turn = (state: GameData, word: string, drawingId: string): GameData =>
  draw(say(state, word), drawingId);

describe('Turn の数', () => {
  it('max(人数, 4)。2〜8人で 4 以上、最大 8', () => {
    expect(MIN_CHAIN_TURNS).toBe(4);
    expect([2, 3, 4, 5, 8].map(chainTurns)).toEqual([4, 4, 4, 5, 8]);
  });
});

describe('isLinked / chainLinks', () => {
  it('隣どうしがつながれば真。「ー」と小さい仮名を直す。飛ばした言葉は偽', () => {
    expect(isLinked('りんご', 'ごりら')).toBe(true);
    expect(isLinked('りんご', 'いぬ')).toBe(false);
    expect(isLinked('コーヒー', 'ひよこ')).toBe(true);
    expect(isLinked('きゃ', 'やま')).toBe(true);
    expect(isLinked('apple', 'dog')).toBe(false);
    expect(isLinked('cat', 'tiger')).toBe(true);
    expect(isLinked(SKIPPED_WORD, 'ごりら')).toBe(false);
    expect(isLinked('りんご', SKIPPED_WORD)).toBe(false);
    expect(isLinked(null, 'ごりら')).toBe(false);
  });
  it('links は words.length - 1 個。空や 1 つなら空', () => {
    expect(chainLinks([])).toEqual([]);
    expect(chainLinks(['りんご'])).toEqual([]);
    expect(chainLinks(['りんご', 'ごりら', 'いぬ'])).toEqual([true, false]);
  });
});

describe('picture_chain の規則', () => {
  it('start: 1人目の word の場面。絵も言葉もまだない', () => {
    const state = begin(3);
    expect(state).toMatchObject({ cursor: 0, step: 'word', drawings: [], words: [] });
    expect(actorOf(state)).toBe(state.order[0]);
  });
  it('同じ人が word → draw の順に行い、描いたら次の人の word になる', () => {
    let state: GameData = begin(3);
    const [a, b] = asPlaying(state).order as [PlayerKey, PlayerKey];
    expect(actorOf(state)).toBe(a);
    state = say(state, 'りんご');
    expect(asPlaying(state)).toMatchObject({ step: 'draw', cursor: 0, words: ['りんご'] });
    expect(actorOf(state)).toBe(a);
    state = draw(state, 'd0');
    expect(asPlaying(state)).toMatchObject({ step: 'word', cursor: 1, drawings: ['d0'] });
    expect(actorOf(state)).toBe(b);
  });
  it('2人: Turn は 4 つ(A, B, A, B)。描くのが4回、言葉が4回、つながりが3つで finished', () => {
    let state: GameData = begin(2);
    const [a, b] = asPlaying(state).order as [PlayerKey, PlayerKey];
    const actors: PlayerKey[] = [];
    const words = ['りんご', 'ごりら', 'らっぱ', 'ぱん'];
    for (let i = 0; i < 4; i += 1) {
      actors.push(actorOf(state));
      state = turn(state, words[i] as string, `d${i}`);
    }
    expect(actors).toEqual([a, b, a, b]);
    expect(state).toMatchObject({
      phase: 'finished',
      mode: 'picture_chain',
      result: {
        winners: [],
        panels: ['d0', 'd1', 'd2', 'd3'],
        words,
        links: [true, true, true],
      },
    });
  });
  it('5人: Turn は 5 つで、全員が1回ずつ', () => {
    let state: GameData = begin(5);
    const order = asPlaying(state).order;
    for (let i = 0; i < 5; i += 1) {
      expect(actorOf(state)).toBe(order[i]);
      expect(toGameView(state, 5)).toMatchObject({ round: i + 1, rounds: 5 });
      state = turn(state, 'あ', `d${i}`);
    }
    expect(state.phase).toBe('finished');
  });
  it('つながっていない言葉も受け付ける(invalid_word にしない)。結果の links が偽になる', () => {
    let state: GameData = begin(2);
    state = turn(state, 'りんご', 'd0');
    state = turn(state, 'いぬ', 'd1'); // つながらない
    state = turn(state, 'ぬいぐるみ', 'd2'); // つながる
    state = turn(state, 'ねこ', 'd3'); // つながらない
    expect(state).toMatchObject({ phase: 'finished', result: { links: [false, true, false] } });
  });
  it('最初の言葉も、つながり方も自由。整形すると空の言葉も、ここでは拒否しない(長さは呼び出し側)', () => {
    const state = begin(3);
    const r = result(state, { type: 'comment', by: actorOf(state), text: '!!!', commentId: 'c' });
    expect(r).toMatchObject({ ok: true });
  });
  it('wrong_phase: 番でない人、場面が違う出来事、投票', () => {
    const state = begin(3);
    const other = state.order[1] as PlayerKey;
    const me = actorOf(state);
    expect(result(state, { type: 'comment', by: other, text: 'ねこ', commentId: 'c' })).toEqual({
      ok: false,
      error: 'wrong_phase',
    });
    expect(result(state, { type: 'drawing', by: me, drawingId: 'x' })).toEqual({
      ok: false,
      error: 'wrong_phase',
    });
    const drawing = say(state, 'ねこ');
    expect(result(drawing, { type: 'comment', by: me, text: 'いぬ', commentId: 'c' })).toEqual({
      ok: false,
      error: 'wrong_phase',
    });
    expect(result(drawing, { type: 'drawing', by: other, drawingId: 'x' })).toEqual({
      ok: false,
      error: 'wrong_phase',
    });
    expect(result(drawing, { type: 'vote', by: other, drawingId: 'x' })).toEqual({
      ok: false,
      error: 'wrong_phase',
    });
  });
  it('スキップ(word の場面): 言葉は "-"、絵は null で、次の人の word になる', () => {
    let state: GameData = begin(3);
    state = apply(state, { type: 'skip', by: 'red:cat' }, makeCtx({ now: 1_000 + SKIP_AFTER_MS }));
    expect(asPlaying(state)).toMatchObject({
      step: 'word',
      cursor: 1,
      drawings: [null],
      words: [SKIPPED_WORD],
    });
  });
  it('スキップ(draw の場面): 送った言葉も "-" にして、絵は null。次の人の word になる', () => {
    let state: GameData = say(begin(3), 'りんご');
    state = apply(state, { type: 'skip', by: 'red:cat' }, makeCtx({ now: 1_000 + SKIP_AFTER_MS }));
    expect(asPlaying(state)).toMatchObject({
      step: 'word',
      cursor: 1,
      drawings: [null],
      words: [SKIPPED_WORD],
    });
  });
  it('スキップは、45 秒より前なら wrong_phase。全部の Turn を飛ばすと finished で、links はすべて偽', () => {
    const state = begin(2);
    expect(result(state, { type: 'skip', by: 'red:cat' }, 1_000 + SKIP_AFTER_MS - 1)).toEqual({
      ok: false,
      error: 'wrong_phase',
    });
    let s: GameData = state;
    for (let i = 0; i < 4; i += 1) {
      s = apply(s, { type: 'skip', by: 'red:cat' }, makeCtx({ now: 50_000 * (i + 1) }));
    }
    expect(s).toMatchObject({
      phase: 'finished',
      result: {
        panels: [null, null, null, null],
        words: ['-', '-', '-', '-'],
        links: [false, false, false],
      },
    });
  });
  it('飛ばした Turn の前後のつながりは、偽になる', () => {
    let state: GameData = turn(begin(2), 'りんご', 'd0');
    state = apply(state, { type: 'skip', by: 'red:cat' }, makeCtx({ now: 1_000 + SKIP_AFTER_MS }));
    state = turn(state, 'ごりら', 'd2');
    state = turn(state, 'らっぱ', 'd3');
    expect(state).toMatchObject({
      phase: 'finished',
      result: {
        panels: ['d0', null, 'd2', 'd3'],
        words: ['りんご', '-', 'ごりら', 'らっぱ'],
        links: [false, false, true],
      },
    });
  });
  it('退出: 今の人が抜けると skip と同じ(待たない)。ほかの人なら変わらない', () => {
    const state = say(begin(3), 'りんご');
    const actor = actorOf(state);
    const other = asPlaying(state).order.find((k) => k !== actor) as PlayerKey;
    const same = result(state, { type: 'left', who: other, humansLeft: 2 });
    expect(same).toMatchObject({ ok: true });
    if (same.ok) expect(same.state).toBe(state);
    const next = apply(state, { type: 'left', who: actor, humansLeft: 2 });
    expect(asPlaying(next)).toMatchObject({ step: 'word', cursor: 1, words: [SKIPPED_WORD] });
  });
  it('退出: 残りが2人未満なら、そこまでの絵と言葉で finished(勝者なし)', () => {
    let state: GameData = turn(begin(3), 'りんご', 'd0');
    state = say(state, 'ごりら');
    expect(apply(state, { type: 'left', who: 'red:cat', humansLeft: 1 })).toMatchObject({
      phase: 'finished',
      result: { winners: [], panels: ['d0', null], words: ['りんご', 'ごりら'], links: [true] },
    });
    expect(apply(begin(2), { type: 'left', who: 'red:cat', humansLeft: 0 })).toMatchObject({
      phase: 'finished',
      result: { winners: [], panels: [], words: [], links: [] },
    });
  });
  it('GameView: playing の間は、言葉も hint も出ない(絵は出る)', () => {
    let state: GameData = turn(begin(3), 'りんご', 'd0');
    state = say(state, 'ごりら');
    const view = toGameView(state, 3);
    expect(view).toMatchObject({ step: 'drawing', hint: null, result: null });
    expect(view.panels).toEqual([{ drawingId: 'd0', label: null, word: null }]);
    expect(JSON.stringify(view)).not.toMatch(/りんご|ごりら/);
  });
  it('GameView: finished で、言葉と links が公開される', () => {
    let state: GameData = begin(2);
    for (const [i, w] of ['りんご', 'ごりら', 'いぬ', 'ぬ'].entries()) {
      state = turn(state, w, `d${i}`);
    }
    const view = toGameView(state, 2);
    expect(view.panels.map((p) => p.word)).toEqual(['りんご', 'ごりら', 'いぬ', 'ぬ']);
    expect(view.result).toMatchObject({ links: [true, false, true] });
  });
});

type Step = { kind: 'word' | 'draw' | 'skip' | 'left'; who: number };
const stepArb = fc.record({
  kind: fc.constantFrom('word', 'draw', 'skip', 'left'),
  who: fc.nat(7),
}) as fc.Arbitrary<Step>;
const textArb = fc.string({ minLength: 1, maxLength: 12 });

describe('picture_chain のプロパティ', () => {
  it('Property 9: links[i] は、startsWithHint(words[i+1], hintChar(words[i])) と等しい。"-" が隣なら偽', () => {
    fc.assert(
      fc.property(
        fc.array(fc.oneof(textArb, fc.constant(SKIPPED_WORD)), { maxLength: 12 }),
        (words) => {
          const links = chainLinks(words);
          if (links.length !== Math.max(words.length - 1, 0)) return false;
          return links.every((linked, i) => {
            const a = words[i] as string;
            const b = words[i + 1] as string;
            if (a === SKIPPED_WORD || b === SKIPPED_WORD) return linked === false;
            const hint = hintChar(a);
            return linked === (hint !== null && startsWithHint(b, hint));
          });
        },
      ),
    );
  });
  it('どんな列でも、playing の GameView に送った言葉は出ない', () => {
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
              step.kind === 'word'
                ? { type: 'comment', by: actor, text: 'ひみつのことば', commentId: 'c' }
                : step.kind === 'draw'
                  ? { type: 'drawing', by: actor, drawingId: 'p' }
                  : step.kind === 'skip'
                    ? { type: 'skip', by: actor }
                    : { type: 'left', who: actor, humansLeft: n };
            now += SKIP_AFTER_MS;
            const r = reduceGame(state, event, makeCtx({ now }));
            if (r.ok) state = r.state;
            if (state.phase === 'playing') {
              if (JSON.stringify(toGameView(state, n)).includes('ひみつのことば')) return false;
            }
          }
          return true;
        },
      ),
    );
  });
  it('Turn と番の人: 描くたびに cursor が 1 増え、番の人は order を繰り返す', () => {
    fc.assert(
      fc.property(fc.integer({ min: 2, max: 8 }), (n) => {
        let state: GameData = begin(n);
        const order = asPlaying(state).order;
        const turns = chainTurns(n);
        for (let i = 0; i < turns; i += 1) {
          if (state.phase !== 'playing') return false;
          if (actorOf(state) !== order[i % n]) return false;
          if (asPlaying(state).cursor !== i) return false;
          state = turn(state, 'あい', `d${i}`);
        }
        return (
          state.phase === 'finished' &&
          state.result.panels?.length === turns &&
          state.result.words?.length === turns &&
          state.result.links?.length === turns - 1
        );
      }),
    );
  });
  it('Property 20: 2人でも、規則どおりに並べると必ず finished(描くのが4回、言葉が4回)', () => {
    fc.assert(
      fc.property(fc.array(textArb, { minLength: 4, maxLength: 4 }), (words) => {
        let state: GameData = begin(2);
        let draws = 0;
        let said = 0;
        while (state.phase === 'playing') {
          if (asPlaying(state).step === 'word') {
            state = say(state, words[said] as string);
            said += 1;
          } else {
            state = draw(state, `d${draws}`);
            draws += 1;
          }
          if (draws + said > 10) return false;
        }
        return draws === 4 && said === 4 && state.phase === 'finished';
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
              step.kind === 'word'
                ? { type: 'comment', by: actor, text: 'あい', commentId: 'c' }
                : step.kind === 'draw'
                  ? { type: 'drawing', by: actor, drawingId: 'p' }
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
