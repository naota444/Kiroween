import { MIN_HUMANS } from '../room-modes.js';
import { hintChar, startsWithHint } from './text.js';
import type { GameContext, GameData, ModeState, PlayerKey, Reduced } from './types.js';

/** picture_chain の playing の状態 */
export type PictureChainPlaying = Extract<GameData, { phase: 'playing'; mode: 'picture_chain' }>;

/** 飛ばした Turn の言葉 */
export const SKIPPED_WORD = '-';

/** Turn の最小の数。人が少ないときは、順番を繰り返して、この数にする */
export const MIN_CHAIN_TURNS = 4;

/** Turn の数は max(人数, 4)(人数は最大 8 なので、最大 8) */
export function chainTurns(players: number): number {
  return Math.max(players, MIN_CHAIN_TURNS);
}

/**
 * 最初の状態。1人目は何を送ってもよい。
 * 同じ人が、word(自分の言葉を送る)→ draw(その絵を描く)の順に行う
 */
export function pictureChainStart(): ModeState {
  return { mode: 'picture_chain', cursor: 0, step: 'word', drawings: [], words: [] };
}

/** 今、操作する人。word も draw も同じ人(order を繰り返して使う) */
export function chainActor(state: PictureChainPlaying): PlayerKey | null {
  const n = state.order.length;
  if (n === 0) return null;
  return state.order[state.cursor % n] ?? null;
}

/** words[i] と words[i + 1] がしりとりでつながるか。どちらかが飛ばした言葉(または空)なら偽 */
export function isLinked(previous: string | null, next: string | null): boolean {
  if (previous === null || next === null) return false;
  if (previous === SKIPPED_WORD || next === SKIPPED_WORD) return false;
  const hint = hintChar(previous);
  return hint !== null && startsWithHint(next, hint);
}

/** 隣どうしの言葉のつながり(words.length - 1 個。言葉が 0 個のときは空) */
export function chainLinks(words: readonly (string | null)[]): boolean[] {
  const links: boolean[] = [];
  for (let i = 0; i + 1 < words.length; i += 1) {
    links.push(isLinked(words[i] ?? null, words[i + 1] ?? null));
  }
  return links;
}

/** 終わらせる。絵と言葉を結果に入れる(勝者はいない)。絵は、言葉の数にそろえる */
function finish(
  state: PictureChainPlaying,
  drawings: readonly (string | null)[],
  words: readonly (string | null)[],
): Reduced {
  const length = Math.max(drawings.length, words.length);
  const panels: (string | null)[] = [];
  const allWords: (string | null)[] = [];
  for (let i = 0; i < length; i += 1) {
    panels.push(drawings[i] ?? null);
    allWords.push(words[i] ?? null);
  }
  return {
    ok: true,
    effects: [],
    state: {
      phase: 'finished',
      mode: 'picture_chain',
      version: state.version + 1,
      involved: state.involved,
      result: {
        winners: [],
        scores: null,
        tally: null,
        panels,
        words: allWords,
        links: chainLinks(allWords),
      },
    },
  };
}

/** 次の Turn の word へ進む。最後の Turn なら finished */
function nextTurn(
  state: PictureChainPlaying,
  drawings: (string | null)[],
  words: (string | null)[],
  ctx: GameContext,
): Reduced {
  const next = state.cursor + 1;
  if (next >= chainTurns(state.order.length)) return finish(state, drawings, words);
  return {
    ok: true,
    effects: [],
    state: {
      ...state,
      version: state.version + 1,
      stepStartedAt: ctx.now,
      cursor: next,
      step: 'word',
      drawings,
      words,
    },
  };
}

/**
 * 番の人が言葉を送る(text は整形済み)。つながっていなくても受け付ける。
 * 整形すると空になる言葉は、呼び出し側の長さの検査が先に断る。ここでは何も検査しない
 */
export function pictureChainComment(
  state: PictureChainPlaying,
  by: PlayerKey,
  text: string,
  ctx: GameContext,
): Reduced {
  if (state.step !== 'word' || chainActor(state) !== by) return { ok: false, error: 'wrong_phase' };
  return {
    ok: true,
    effects: [],
    state: {
      ...state,
      version: state.version + 1,
      stepStartedAt: ctx.now,
      step: 'draw',
      words: [...state.words, text],
    },
  };
}

/** 番の人が、自分の言葉の絵を送る。最後の Turn なら finished、そうでなければ次の Turn */
export function pictureChainDrawing(
  state: PictureChainPlaying,
  by: PlayerKey,
  drawingId: string,
  ctx: GameContext,
): Reduced {
  if (state.step !== 'draw' || chainActor(state) !== by) return { ok: false, error: 'wrong_phase' };
  return nextTurn(state, [...state.drawings, drawingId], state.words, ctx);
}

/**
 * 今の Turn を飛ばす。待ち時間の判定は、呼び出し側(共通の入口)が行う。
 * 言葉を '-'、絵を null にして、次の Turn の word へ進む(word の場面で飛ばしても、draw の場面でも同じ)
 */
export function pictureChainSkip(state: PictureChainPlaying, ctx: GameContext): Reduced {
  const words = state.words.slice(0, state.cursor);
  words.push(SKIPPED_WORD);
  const drawings = state.drawings.slice(0, state.cursor);
  drawings.push(null);
  return nextTurn(state, drawings, words, ctx);
}

/**
 * 人が抜けたとき。残りの人が MIN_HUMANS 未満なら、そこまでの絵と言葉で finished。
 * 今の番の人が抜けたら skip と同じ(45 秒を待たない)。ほかの人なら変えない
 */
export function pictureChainLeft(
  state: PictureChainPlaying,
  who: PlayerKey,
  humansLeft: number,
  ctx: GameContext,
): Reduced {
  if (humansLeft < MIN_HUMANS) return finish(state, state.drawings, state.words);
  if (chainActor(state) !== who) return { ok: true, effects: [], state };
  return pictureChainSkip(state, ctx);
}
