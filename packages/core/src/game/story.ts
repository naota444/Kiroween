import type { GameContext, GameData, ModeState, PlayerKey, Reduced } from './types.js';

/** story の playing の状態 */
export type StoryPlaying = Extract<GameData, { phase: 'playing'; mode: 'story' }>;

/** story の最初の状態。コマ数は参加者数で、全部空(null) */
export function storyStart(order: readonly PlayerKey[]): ModeState {
  return { mode: 'story', cursor: 0, panels: order.map(() => null) };
}

/** 今のコマを埋める(または飛ばす)ために、drawingId を入れる。null は飛ばしたコマ */
function fillAndAdvance(state: StoryPlaying, drawingId: string | null, ctx: GameContext): Reduced {
  const panels = state.panels.map((panel, i) => (i === state.cursor ? drawingId : panel));
  const next = state.cursor + 1;
  if (next >= state.order.length) {
    return {
      ok: true,
      effects: [],
      state: {
        phase: 'finished',
        mode: 'story',
        version: state.version + 1,
        involved: state.involved,
        result: { winners: [], scores: null, tally: null, panels, words: null, links: null },
      },
    };
  }
  return {
    ok: true,
    effects: [],
    state: { ...state, version: state.version + 1, cursor: next, panels, stepStartedAt: ctx.now },
  };
}

/** 今のコマの人が描く。ほかの人は wrong_phase */
export function storyDrawing(
  state: StoryPlaying,
  by: PlayerKey,
  drawingId: string,
  ctx: GameContext,
): Reduced {
  if (state.order[state.cursor] !== by) return { ok: false, error: 'wrong_phase' };
  return fillAndAdvance(state, drawingId, ctx);
}

/** 今のコマを飛ばす(空のまま)。待ち時間の判定は、呼び出し側(共通の入口)が行う */
export function storySkip(state: StoryPlaying, ctx: GameContext): Reduced {
  return fillAndAdvance(state, null, ctx);
}

/** 今のコマの人が抜けたとき。今の人なら飛ばす。ほかの人なら変えない */
export function storyLeft(state: StoryPlaying, who: PlayerKey, ctx: GameContext): Reduced {
  if (state.order[state.cursor] !== who) return { ok: true, effects: [], state };
  return fillAndAdvance(state, null, ctx);
}
