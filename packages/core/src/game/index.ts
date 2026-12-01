import { MIN_HUMANS, SKIP_AFTER_MS, pickRoomMode, type RoomMode } from '../room-modes.js';
import { storyDrawing, storyLeft, storySkip, storyStart, type StoryPlaying } from './story.js';
import type { GameContext, GameData, GameEvent, ModeState, PlayerKey, Reduced } from './types.js';

/** Fisher-Yates。ctx.random を使い、元の配列は変えない */
function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.min(i, Math.max(0, Math.floor(random() * (i + 1))));
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}

/** Start で決まるモードを選ぶ。5つから(段階の途中は enabledModes から)等確率で1つ */
export function decideStartMode(ctx: GameContext): RoomMode {
  return pickRoomMode(ctx.random, ctx.enabledModes);
}
/**
 * モードごとの最初の状態。story だけが規則を持つ(段階2)。
 * ほかの4つは、段階3〜5で規則を足すまでの仮の最初の状態で、ENABLED_MODES に入るまで本番では選ばれない
 */
function modeStart(mode: RoomMode, order: readonly PlayerKey[]): ModeState {
  switch (mode) {
    case 'story':
      return storyStart(order);
    case 'theme_contest':
    case 'find_the_one':
      return { mode, step: 'drawing', prompt: '', drawings: {}, votes: {} };
    case 'whats_this':
      return {
        mode,
        round: 1,
        step: 'drawing',
        secretWord: '',
        aliases: [],
        roundDrawingId: null,
        scores: {},
        reveal: null,
      };
    case 'picture_chain':
      return { mode, cursor: 0, step: 'draw', hint: null, drawings: [], words: [] };
  }
}

function start(
  state: GameData,
  event: Extract<GameEvent, { type: 'start' }>,
  ctx: GameContext,
): Reduced {
  if (state.phase !== 'lobby') return { ok: false, error: 'wrong_phase' };
  // players は人の参加者だけ(ボットを除く)。人が MIN_HUMANS 未満なら、始めない
  if (event.players.length < MIN_HUMANS) return { ok: false, error: 'not_enough_players' };
  const mode = decideStartMode(ctx);
  const order = shuffle(event.players, ctx.random);
  return {
    ok: true,
    effects: [],
    state: {
      phase: 'playing',
      version: state.version + 1,
      involved: [...event.players],
      stepStartedAt: ctx.now,
      order,
      ...modeStart(mode, order),
    },
  };
}

/** 人が全員いなくなった。ゲームは勝者なしで終わる */
function finishWithoutWinner(state: Extract<GameData, { phase: 'playing' }>): Reduced {
  const panels = 'panels' in state ? state.panels : null;
  return {
    ok: true,
    effects: [],
    state: {
      phase: 'finished',
      mode: state.mode,
      version: state.version + 1,
      involved: state.involved,
      result: { winners: [], scores: null, tally: null, panels, words: null },
    },
  };
}

function isStory(state: Extract<GameData, { phase: 'playing' }>): state is StoryPlaying {
  return state.mode === 'story';
}

/**
 * ゲームの規則。純関数で、保存も送信もしない。
 * 状態が変わらないときは、同じ state(同じ参照)を返す。変わるときは version が 1 増える
 */
export function reduceGame(state: GameData, event: GameEvent, ctx: GameContext): Reduced {
  if (event.type === 'start') return start(state, event, ctx);
  if (state.phase === 'lobby') {
    return event.type === 'left'
      ? { ok: true, effects: [], state }
      : { ok: false, error: 'wrong_phase' };
  }
  if (state.phase === 'finished') {
    return event.type === 'left'
      ? { ok: true, effects: [], state }
      : { ok: false, error: 'wrong_phase' };
  }
  switch (event.type) {
    case 'left':
      if (event.humansLeft <= 0) return finishWithoutWinner(state);
      return isStory(state) ? storyLeft(state, event.who, ctx) : { ok: true, effects: [], state };
    case 'skip':
      if (ctx.now - state.stepStartedAt < SKIP_AFTER_MS) return { ok: false, error: 'wrong_phase' };
      return isStory(state) ? storySkip(state, ctx) : { ok: false, error: 'wrong_phase' };
    case 'drawing':
      return isStory(state)
        ? storyDrawing(state, event.by, event.drawingId, ctx)
        : { ok: false, error: 'wrong_phase' };
    case 'comment':
    case 'vote':
      return { ok: false, error: 'wrong_phase' };
  }
}
