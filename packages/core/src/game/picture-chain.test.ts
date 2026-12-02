import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { SKIP_AFTER_MS } from '../room-modes.js';
import { reduceGame } from './index.js';
import {
  chainActor,
  chainLink,
  chainTurnLimit,
  chainNamer,
  type PictureChainPlaying,
} from './picture-chain.js';
import { LOBBY, keys, makeCtx } from './test-support.js';
import { normalizeCandidates, normalizeReading } from './text.js';
import type { GameData, GameEvent, PlayerKey } from './types.js';

function begin(n: number): GameData {
  const result = reduceGame(
    LOBBY,
    { type: 'start', players: keys(n) },
    makeCtx({ enabledModes: ['picture_chain'] }),
  );
  if (!result.ok) throw new Error('start failed');
  return result.state;
}

function asPlaying(state: GameData): PictureChainPlaying {
  if (state.phase !== 'playing' || state.mode !== 'picture_chain') throw new Error('not playing');
  return state;
}

function apply(state: GameData, event: GameEvent, now = 1_000): GameData {
  const result = reduceGame(state, event, makeCtx({ now }));
  if (!result.ok) throw new Error(`${event.type}: ${result.error}`);
  return result.state;
}

const actorOf = (state: GameData): PlayerKey => chainActor(asPlaying(state)) as PlayerKey;
const draw = (state: GameData, id: string): GameData =>
  apply(state, { type: 'drawing', by: actorOf(state), drawingId: id });
const read = (state: GameData, words: string[] | null): GameData =>
  apply(state, { type: 'read', turn: asPlaying(state).cursor, words });
/** 1 Turn: 描いて、AI の読みを受ける */
const turn = (state: GameData, id: string, words: string[] | null): GameData =>
  read(draw(state, id), words);

describe('Turn の上限', () => {
  it('2人は 6、3人は 9、4人以上は 人数×2(最大 16)', () => {
    expect([2, 3, 4, 5, 8].map(chainTurnLimit)).toEqual([6, 9, 8, 10, 16]);
  });
});

describe('normalizeReading / normalizeCandidates', () => {
  it('小文字にして、冠詞と記号を落とす。空や長すぎるものは null', () => {
    expect(normalizeReading(' The  Cat! ')).toBe('cat');
    expect(normalizeReading('An Apple')).toBe('apple');
    expect(normalizeReading('ＤＯＧ')).toBe('dog');
    expect(normalizeReading('ねこ')).toBeNull();
    expect(normalizeReading('a'.repeat(25))).toBeNull();
  });
  it('重複を除き、最大 3 つ、順番は保つ。残らなければ null', () => {
    expect(normalizeCandidates(['Cat', 'cat', 'kitten', 'kitty', 'puppy'])).toEqual([
      'cat',
      'kitten',
      'kitty',
    ]);
    expect(normalizeCandidates(['ねこ', ''])).toBeNull();
    expect(normalizeCandidates([])).toBeNull();
  });
});

describe('chainLink', () => {
  it('前の候補と今の候補のどれかがつながれば ok。つながった今の候補が Reading', () => {
    expect(chainLink(['cat', 'kitten'], ['dog', 'newt'], [])).toEqual({
      kind: 'ok',
      reading: 'newt',
      linkedFrom: 'kitten',
    });
  });
  it('つながる組み合わせがなければ broken', () => {
    expect(chainLink(['cat'], ['dog'], [])).toEqual({ kind: 'broken' });
  });
  it('つながるものがこれまでの Reading と同じなら repeat。別の候補があればそれを選ぶ', () => {
    expect(chainLink(['cat'], ['tiger'], ['tiger'])).toEqual({ kind: 'repeat' });
    expect(chainLink(['cat'], ['tiger', 'tree'], ['tiger'])).toEqual({
      kind: 'ok',
      reading: 'tree',
      linkedFrom: 'cat',
    });
  });
  it('どちらかが読めなければ、つながったものとして扱う', () => {
    expect(chainLink(['cat'], null, [])).toEqual({ kind: 'ok', reading: null, linkedFrom: null });
    expect(chainLink(null, ['dog'], [])).toEqual({ kind: 'ok', reading: 'dog', linkedFrom: null });
  });
});

describe('picture_chain の規則', () => {
  it('start: 絵だけを描く場面。言葉は求めない', () => {
    const state = asPlaying(begin(3));
    expect(state).toMatchObject({ cursor: 0, step: 'drawing', limit: 9, drawings: [] });
    expect(actorOf(state)).toBe(state.order[0]);
  });

  it('描くと reading になり、読みが届くと次の人の drawing になる', () => {
    let state = begin(3);
    const [a, b] = asPlaying(state).order as [PlayerKey, PlayerKey];
    state = draw(state, 'd0');
    expect(asPlaying(state)).toMatchObject({ step: 'reading', cursor: 0 });
    expect(() => draw(state, 'dx')).toThrow('wrong_phase');
    state = read(state, ['cat']);
    expect(asPlaying(state)).toMatchObject({ step: 'drawing', cursor: 1, readings: ['cat'] });
    expect(actorOf(state)).toBe(b);
    expect(a).not.toBe(b);
  });

  it('遅れて届いた読みは wrong_phase で捨てる', () => {
    let state = begin(2);
    state = turn(state, 'd0', ['cat']);
    const late = reduceGame(state, { type: 'read', turn: 0, words: ['tree'] }, makeCtx());
    expect(late).toMatchObject({ ok: false, error: 'wrong_phase' });
  });

  it('つながらなかったら broken で終わり、そこまでの絵の Intent を求める(Property 26)', () => {
    let state = begin(3);
    state = turn(state, 'd0', ['cat']);
    state = turn(state, 'd1', ['dog']);
    expect(asPlaying(state)).toMatchObject({
      step: 'naming',
      cursor: 0,
      end: { reason: 'broken', turn: 1 },
    });
  });

  it('これまでと同じ単語なら repeat で終わる(Property 26)', () => {
    let state = begin(3);
    state = turn(state, 'd0', ['cat']);
    state = turn(state, 'd1', ['tiger']);
    state = turn(state, 'd2', ['rabbit']);
    state = turn(state, 'd3', ['tiger']);
    expect(asPlaying(state)).toMatchObject({ step: 'naming', end: { reason: 'repeat', turn: 3 } });
  });

  it('AI が読めなくても、つながったものとして上限まで続く(Property 27)', () => {
    let state = begin(2);
    for (let i = 0; i < 6; i += 1) {
      expect(asPlaying(state).step).toBe('drawing');
      state = turn(state, `d${i}`, null);
    }
    expect(asPlaying(state)).toMatchObject({ step: 'naming', end: { reason: 'limit', turn: 5 } });
  });

  it('Intent を Turn の順に、描いた人が送り、全員終えたら finished。結果に Reading と ✓✗', () => {
    let state = begin(2);
    const [a, b] = asPlaying(state).order as [PlayerKey, PlayerKey];
    state = turn(state, 'd0', ['cat']);
    state = turn(state, 'd1', ['tiger']);
    state = turn(state, 'd2', ['dog']);
    expect(asPlaying(state)).toMatchObject({ step: 'naming', cursor: 0 });
    expect(chainNamer(asPlaying(state))).toBe(a);
    expect(() => apply(state, { type: 'comment', by: b, text: 'x', commentId: 'c' })).toThrow();
    state = apply(state, { type: 'comment', by: a, text: 'a cat', commentId: 'c' });
    expect(chainNamer(asPlaying(state))).toBe(b);
    state = apply(state, { type: 'comment', by: b, text: 'tiger', commentId: 'c' });
    state = apply(state, { type: 'skip', by: a }, 1_000 + SKIP_AFTER_MS);
    expect(state).toMatchObject({
      phase: 'finished',
      mode: 'picture_chain',
      result: {
        panels: ['d0', 'd1', 'd2'],
        words: null,
        chain: {
          end: { reason: 'broken', turn: 2 },
          unread: 0,
          turns: [
            { drawingId: 'd0', drawer: a, intent: 'a cat', reading: 'cat', linked: null },
            {
              drawingId: 'd1',
              drawer: b,
              intent: 'tiger',
              reading: 'tiger',
              linkedFrom: 'cat',
              linked: true,
            },
            { drawingId: 'd2', drawer: a, intent: null, reading: 'dog', linked: false },
          ],
        },
      },
    });
  });

  it('読めなかった Turn の数が unread に入る', () => {
    let state = begin(2);
    state = turn(state, 'd0', null);
    state = turn(state, 'd1', ['dog']);
    state = turn(state, 'd2', ['xylophone']);
    state = apply(
      state,
      { type: 'skip', by: asPlaying(state).drawers[0] as PlayerKey },
      1_000 + 1 * SKIP_AFTER_MS,
    );
    state = apply(
      state,
      { type: 'skip', by: asPlaying(state).drawers[1] as PlayerKey },
      1_000 + 2 * SKIP_AFTER_MS,
    );
    state = apply(
      state,
      { type: 'skip', by: asPlaying(state).drawers[2] as PlayerKey },
      1_000 + 3 * SKIP_AFTER_MS,
    );
    expect(state).toMatchObject({
      phase: 'finished',
      result: { chain: { unread: 1, end: { reason: 'broken', turn: 2 } } },
    });
  });
  it('45 秒たったら、drawing は Turn を飛ばし、reading は読めなかったことにする', () => {
    let state = begin(3);
    state = apply(state, { type: 'skip', by: actorOf(state) }, 1_000 + SKIP_AFTER_MS);
    expect(asPlaying(state)).toMatchObject({ step: 'drawing', cursor: 1 });
    state = draw(state, 'd1');
    state = apply(state, { type: 'skip', by: actorOf(state) }, 2_000 + SKIP_AFTER_MS);
    expect(asPlaying(state)).toMatchObject({
      step: 'drawing',
      cursor: 2,
      candidates: [null, null],
    });
  });

  it('人が 2 人未満になったら left で描く部分を終える。0 人なら finished', () => {
    let state = begin(2);
    state = turn(state, 'd0', ['cat']);
    const [a, b] = asPlaying(state).order as [PlayerKey, PlayerKey];
    const left = apply(state, { type: 'left', who: b, humansLeft: 1 });
    expect(asPlaying(left)).toMatchObject({ step: 'naming', end: { reason: 'left' } });
    expect(chainNamer(asPlaying(left))).toBe(a);
    const none = apply(state, { type: 'left', who: b, humansLeft: 0 });
    expect(none.phase).toBe('finished');
  });
});

describe('Property 26: ぐるっと続く読みの列は、必ず終わる', () => {
  it('どんな読みの列でも、上限を超えて drawing に戻らない', () => {
    const word = fc.constantFrom('cat', 'tiger', 'rabbit', 'tree', 'dog', 'egg', 'goat');
    fc.assert(
      fc.property(
        fc.integer({ min: 2, max: 8 }),
        fc.array(fc.option(fc.array(word, { maxLength: 3 }), { nil: null }), { maxLength: 20 }),
        (n, reads) => {
          let state = begin(n);
          let drawings = 0;
          for (const words of reads) {
            if (state.phase !== 'playing' || asPlaying(state).step !== 'drawing') break;
            state = turn(state, `d${drawings}`, words);
            drawings += 1;
          }
          expect(drawings).toBeLessThanOrEqual(chainTurnLimit(n));
          if (state.phase === 'playing')
            expect(asPlaying(state).cursor).toBeLessThan(chainTurnLimit(n));
        },
      ),
    );
  });
});
