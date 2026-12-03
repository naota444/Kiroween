import { pickPrompt } from './content.js';
import type { GameContext, GameData, ModeState, PlayerKey, Reduced } from './types.js';

/** story の playing の状態 */
export type StoryPlaying = Extract<GameData, { phase: 'playing'; mode: 'story' }>;

/** コマ数の下限。人が少なくても、起承転結が出るように、4 コマ以上にする */
export const MIN_STORY_PANELS = 4;

/** コマ数は max(人の数, 4)(人は最大 8 人なので、4〜8) */
export function storyPanelCount(humans: number): number {
  return Math.max(humans, MIN_STORY_PANELS);
}

/**
 * story の最初の状態。お題を ctx.random で1つ選ぶ。コマは全部空(null)で、1人目から描く。
 * 順番(order)は、コマ数より人が少ないとき、繰り返して使う
 */
export function storyStart(order: readonly PlayerKey[], ctx: GameContext): ModeState {
  return {
    mode: 'story',
    prompt: pickPrompt('story', ctx.random),
    cursor: 0,
    turn: 0,
    left: [],
    panels: Array.from({ length: storyPanelCount(order.length) }, () => null),
  };
}

/** order の中で、from の次(繰り返す)から数えて、left にいない最初の位置。いなければ -1 */
function nextTurn(order: readonly PlayerKey[], left: readonly PlayerKey[], from: number): number {
  for (let step = 1; step <= order.length; step += 1) {
    const index = (from + step) % order.length;
    if (!left.includes(order[index] as PlayerKey)) return index;
  }
  return -1;
}

/** ここまでのコマで終わる(最後のコマが終わった、または、続けられる人が 2 人未満になった) */
function finish(state: StoryPlaying, panels: (string | null)[]): Reduced {
  return {
    ok: true,
    effects: [],
    state: {
      phase: 'finished',
      mode: 'story',
      version: state.version + 1,
      involved: state.involved,
      prompt: state.prompt,
      result: { winners: [], scores: null, tally: null, panels, words: null, links: null },
    },
  };
}

/**
 * 今のコマを埋めて(または飛ばして)、次のコマへ進む。drawingId が null なら空のコマ。
 * left は、抜けた人(今回抜けた人を含む)
 */
function fillAndAdvance(
  state: StoryPlaying,
  drawingId: string | null,
  left: PlayerKey[],
  ctx: GameContext,
): Reduced {
  const panels = state.panels.map((panel, i) => (i === state.cursor ? drawingId : panel));
  const cursor = state.cursor + 1;
  const remaining = state.order.filter((key) => !left.includes(key));
  if (cursor >= panels.length || remaining.length < 2) return finish(state, panels);
  const turn = nextTurn(state.order, left, state.turn);
  return {
    ok: true,
    effects: [],
    state: {
      ...state,
      version: state.version + 1,
      stepStartedAt: ctx.now,
      cursor,
      turn,
      left,
      panels,
    },
  };
}

/** 今描く人(order[turn]) */
export function storyDrawer(state: StoryPlaying): PlayerKey | null {
  return state.order[state.turn] ?? null;
}

/** 今の人が描く。ほかの人は wrong_phase */
export function storyDrawing(
  state: StoryPlaying,
  by: PlayerKey,
  drawingId: string,
  ctx: GameContext,
): Reduced {
  if (storyDrawer(state) !== by) return { ok: false, error: 'wrong_phase' };
  return fillAndAdvance(state, drawingId, state.left, ctx);
}

/** 今のコマを飛ばす(空のまま)。待ち時間の判定は、呼び出し側(共通の入口)が行う */
export function storySkip(state: StoryPlaying, ctx: GameContext): Reduced {
  return fillAndAdvance(state, null, state.left, ctx);
}

/**
 * 人が抜けたとき。抜けた人を left に足し、その人の番は飛ばす。
 * 今の人が抜けたなら、そのコマは空にして次へ(60 秒は待たない)。
 * ほかの人なら、コマは変えない。どちらも、残りが 2 人未満なら、ここまでのコマで終わる
 */
export function storyLeft(state: StoryPlaying, who: PlayerKey, ctx: GameContext): Reduced {
  if (!state.order.includes(who) || state.left.includes(who)) {
    return { ok: true, effects: [], state };
  }
  const left = [...state.left, who];
  if (storyDrawer(state) === who) return fillAndAdvance(state, null, left, ctx);
  if (state.order.filter((key) => !left.includes(key)).length < 2)
    return finish(state, state.panels);
  return { ok: true, effects: [], state: { ...state, version: state.version + 1, left } };
}
