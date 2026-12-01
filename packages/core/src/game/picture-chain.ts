import { hintChar, startsWithHint } from './text.js';
import type { GameContext, GameData, ModeState, PlayerKey, Reduced } from './types.js';

/** picture_chain の playing の状態 */
export type PictureChainPlaying = Extract<GameData, { phase: 'playing'; mode: 'picture_chain' }>;

/** 飛ばした場面の言葉 */
export const SKIPPED_WORD = '-';

/** 最初の状態。1人目は何を描いてもよい(hint なし) */
export function pictureChainStart(): ModeState {
  return { mode: 'picture_chain', cursor: 0, step: 'draw', hint: null, drawings: [], words: [] };
}

/**
 * 今、操作する人。
 * draw の場面は order[cursor] が描く。word の場面は、直前の絵の次の人(order[cursor + 1]。
 * 最後の絵のあとは 1人目)が、その絵の言葉を答える
 */
export function chainActor(state: PictureChainPlaying): PlayerKey | null {
  const n = state.order.length;
  const index = state.step === 'draw' ? state.cursor : (state.cursor + 1) % n;
  return state.order[index] ?? null;
}

/** 最後まで進んだ状態。絵と言葉を結果に入れる(勝者はいない) */
function finish(
  state: PictureChainPlaying,
  drawings: (string | null)[],
  words: (string | null)[],
): Reduced {
  return {
    ok: true,
    effects: [],
    state: {
      phase: 'finished',
      mode: 'picture_chain',
      version: state.version + 1,
      involved: state.involved,
      result: { winners: [], scores: null, tally: null, panels: drawings, words },
    },
  };
}

/** 言葉を記録して、次へ進む。最後の絵の言葉なら finished。ヒントは、この言葉の最後の文字 */
function recordWord(
  state: PictureChainPlaying,
  word: string,
  hint: string | null,
  ctx: GameContext,
): Reduced {
  const words = [...state.words, word];
  const next = state.cursor + 1;
  if (next >= state.order.length) return finish(state, state.drawings, words);
  return {
    ok: true,
    effects: [],
    state: {
      ...state,
      version: state.version + 1,
      stepStartedAt: ctx.now,
      cursor: next,
      step: 'draw',
      hint,
      words,
    },
  };
}

/** 今描く人が絵を送る。言葉の場面になる(次の人が、この絵の言葉を答える) */
export function pictureChainDrawing(
  state: PictureChainPlaying,
  by: PlayerKey,
  drawingId: string,
  ctx: GameContext,
): Reduced {
  if (state.step !== 'draw' || state.order[state.cursor] !== by) {
    return { ok: false, error: 'wrong_phase' };
  }
  return {
    ok: true,
    effects: [],
    state: {
      ...state,
      version: state.version + 1,
      stepStartedAt: ctx.now,
      step: 'word',
      drawings: [...state.drawings, drawingId],
    },
  };
}

/**
 * 言葉を答える(text は整形済み)。答える人だけ。最初の言葉と、ヒントがないとき以外は、hint で始まること。
 * 合わない言葉と、整形すると空になる言葉は invalid_word(状態は変えず、もう一度送れる)
 */
export function pictureChainComment(
  state: PictureChainPlaying,
  by: PlayerKey,
  text: string,
  ctx: GameContext,
): Reduced {
  if (state.step !== 'word' || chainActor(state) !== by) return { ok: false, error: 'wrong_phase' };
  const next = hintChar(text);
  if (next === null) return { ok: false, error: 'invalid_word' };
  if (state.hint !== null && !startsWithHint(text, state.hint)) {
    return { ok: false, error: 'invalid_word' };
  }
  return recordWord(state, text, next, ctx);
}

/**
 * 今の場面を飛ばす。待ち時間の判定は、呼び出し側(共通の入口)が行う。
 * word の場面は、言葉を '-' にして、ヒントをなしにする。
 * draw の場面は、絵を空(null)にして、その絵の言葉も '-' にし(答える場面は作らない)、次の人が描く
 */
export function pictureChainSkip(state: PictureChainPlaying, ctx: GameContext): Reduced {
  if (state.step === 'word') return recordWord(state, SKIPPED_WORD, null, ctx);
  const drawings = [...state.drawings, null];
  const words = [...state.words, SKIPPED_WORD];
  const next = state.cursor + 1;
  if (next >= state.order.length) return finish(state, drawings, words);
  return {
    ok: true,
    effects: [],
    state: {
      ...state,
      version: state.version + 1,
      stepStartedAt: ctx.now,
      cursor: next,
      step: 'draw',
      hint: null,
      drawings,
      words,
    },
  };
}

/** 今の人が抜けたとき。skip と同じ(45 秒を待たない)。ほかの人なら変えない */
export function pictureChainLeft(
  state: PictureChainPlaying,
  who: PlayerKey,
  ctx: GameContext,
): Reduced {
  if (chainActor(state) !== who) return { ok: true, effects: [], state };
  return pictureChainSkip(state, ctx);
}
