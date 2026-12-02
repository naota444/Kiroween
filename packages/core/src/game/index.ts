import {
  MIN_HUMANS,
  SKIP_AFTER_MS,
  eligibleModes,
  pickRoomMode,
  type RoomMode,
} from '../room-modes.js';
import {
  drawAndVoteDrawing,
  drawAndVoteJudgeFailed,
  drawAndVoteJudged,
  drawAndVoteLeft,
  drawAndVoteSkip,
  drawAndVoteStart,
  drawAndVoteVote,
  type DrawAndVotePlaying,
} from './draw-and-vote.js';
import { migrateGame } from './migrate.js';
import {
  pictureChainComment,
  pictureChainDrawing,
  pictureChainLeft,
  pictureChainRead,
  pictureChainSkip,
  pictureChainStart,
  type PictureChainPlaying,
} from './picture-chain.js';
import {
  whatsThisComment,
  whatsThisDrawing,
  whatsThisLeft,
  whatsThisSkip,
  whatsThisStart,
  type WhatsThisPlaying,
} from './whats-this.js';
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

/**
 * Start で決まるモードを選ぶ。ctx.enabledModes のうち、人が humans 人で選べるもの(MODE_MIN_HUMANS)から
 * 等確率で1つ。選べるモードがなければ null。humans を省略すると、人数で絞らない
 */
export function decideStartMode(ctx: GameContext, humans?: number): RoomMode | null {
  const modes = humans === undefined ? ctx.enabledModes : eligibleModes(ctx.enabledModes, humans);
  return modes.length === 0 ? null : pickRoomMode(ctx.random, modes);
}
/**
 * モードごとの最初の状態。5つのモードすべてが規則を持つ。ただし、
 * ENABLED_MODES に入るまで、本番では選ばれない
 */
function modeStart(mode: RoomMode, order: readonly PlayerKey[], ctx: GameContext): ModeState {
  switch (mode) {
    case 'story':
      return storyStart(order, ctx);
    case 'theme_contest':
    case 'find_the_one':
      return drawAndVoteStart(mode, ctx);
    case 'whats_this':
      return whatsThisStart(order, ctx);
    case 'picture_chain':
      return pictureChainStart(order.length);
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
  // 人の数で選べるモードだけから選ぶ(whats_this は3人以上。プレイテスト 2)
  const mode = decideStartMode(ctx, event.players.length);
  if (mode === null) return { ok: false, error: 'not_enough_players' };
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
      ...modeStart(mode, order, ctx),
    },
  };
}

/**
 * finished の部屋が、lobby に戻る条件(判断 38)。stay は Stay した人の数、humans は、いま部屋にいる人の参加者の数。
 * Stay が MIN_HUMANS 人そろったとき、または、1人以上が Stay して、いる人が全員 Stay のとき
 */
export function shouldReturnToLobby(stay: number, humans: number): boolean {
  return stay >= MIN_HUMANS || (stay >= 1 && stay >= humans);
}
type Finished = Extract<GameData, { phase: 'finished' }>;
/** 新しい lobby。モード、結果、Stay はない。version は増え続ける */
function backToLobby(state: Finished): Reduced {
  return {
    ok: true,
    effects: [],
    state: { phase: 'lobby', version: state.version + 1, involved: [] },
  };
}
/** 結果の画面の Stay。同じ人の2回目は、状態を変えない。条件がそろえば lobby へ */
function finishedStay(state: Finished, by: PlayerKey, humans: number): Reduced {
  const current = state.stay ?? [];
  if (current.includes(by)) return { ok: true, effects: [], state };
  const stay = [...current, by];
  if (shouldReturnToLobby(stay.length, humans)) return backToLobby(state);
  return { ok: true, effects: [], state: { ...state, version: state.version + 1, stay } };
}
/** 結果の画面で人が抜けた。Stay から外し、残りの人で条件を調べ直す */
function finishedLeft(state: Finished, who: PlayerKey, humansLeft: number): Reduced {
  const current = state.stay ?? [];
  const stay = current.filter((key) => key !== who);
  if (stay.length > 0 && shouldReturnToLobby(stay.length, humansLeft)) return backToLobby(state);
  if (stay.length === current.length) return { ok: true, effects: [], state };
  return { ok: true, effects: [], state: { ...state, version: state.version + 1, stay } };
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
      ...(state.mode === 'story' ? { prompt: state.prompt } : {}),
      result: { winners: [], scores: null, tally: null, panels, words: null, links: null },
    },
  };
}

function isDrawAndVote(
  state: Extract<GameData, { phase: 'playing' }>,
): state is DrawAndVotePlaying {
  return state.mode === 'theme_contest' || state.mode === 'find_the_one';
}

function isWhatsThis(state: Extract<GameData, { phase: 'playing' }>): state is WhatsThisPlaying {
  return state.mode === 'whats_this';
}

function isPictureChain(
  state: Extract<GameData, { phase: 'playing' }>,
): state is PictureChainPlaying {
  return state.mode === 'picture_chain';
}

function isStory(state: Extract<GameData, { phase: 'playing' }>): state is StoryPlaying {
  return state.mode === 'story';
}

/**
 * ゲームの規則。純関数で、保存も送信もしない。
 * 状態が変わらないときは、同じ state(同じ参照)を返す。変わるときは version が 1 増える
 */
export function reduceGame(stored: GameData, event: GameEvent, ctx: GameContext): Reduced {
  // 保存された古い picture_chain は、先にチェーン v3 の形に読み替える(判断 35)
  const state = migrateGame(stored);
  if (event.type === 'start') return start(state, event, ctx);
  if (state.phase === 'lobby') {
    // lobby の stay は、結果の画面の操作が遅れて届いたもの。状態は変えない
    return event.type === 'left'
      ? { ok: true, effects: [], state }
      : { ok: false, error: 'wrong_phase' };
  }
  if (state.phase === 'finished') {
    if (event.type === 'stay') return finishedStay(state, event.by, event.humans);
    if (event.type === 'left') return finishedLeft(state, event.who, event.humansLeft);
    return { ok: false, error: 'wrong_phase' };
  }
  switch (event.type) {
    case 'left':
      if (isPictureChain(state)) {
        return pictureChainLeft(state, event.who, event.humansLeft, ctx);
      }
      if (event.humansLeft <= 0) return finishWithoutWinner(state);
      if (isStory(state)) return storyLeft(state, event.who, ctx);
      if (isDrawAndVote(state)) return drawAndVoteLeft(state, event.who, ctx);
      if (isWhatsThis(state)) return whatsThisLeft(state, event.who, ctx);
      return { ok: true, effects: [], state };
    case 'skip':
      if (ctx.now - state.stepStartedAt < SKIP_AFTER_MS) return { ok: false, error: 'wrong_phase' };
      if (isStory(state)) return storySkip(state, ctx);
      if (isDrawAndVote(state)) return drawAndVoteSkip(state, ctx);
      if (isWhatsThis(state)) return whatsThisSkip(state, ctx);
      if (isPictureChain(state)) return pictureChainSkip(state, ctx);
      return { ok: false, error: 'wrong_phase' };
    case 'drawing':
      if (isStory(state)) return storyDrawing(state, event.by, event.drawingId, ctx);
      if (isDrawAndVote(state)) return drawAndVoteDrawing(state, event.by, event.drawingId, ctx);
      if (isWhatsThis(state)) return whatsThisDrawing(state, event.by, event.drawingId, ctx);
      if (isPictureChain(state)) return pictureChainDrawing(state, event.by, event.drawingId, ctx);
      return { ok: false, error: 'wrong_phase' };
    case 'vote':
      return isDrawAndVote(state)
        ? drawAndVoteVote(state, event.by, event.drawingId, ctx)
        : { ok: false, error: 'wrong_phase' };
    case 'judged':
      return isDrawAndVote(state)
        ? drawAndVoteJudged(state, event.drawingId, event.reason)
        : { ok: false, error: 'wrong_phase' };
    case 'judge_failed':
      return isDrawAndVote(state)
        ? drawAndVoteJudgeFailed(state)
        : { ok: false, error: 'wrong_phase' };
    case 'read':
      return isPictureChain(state)
        ? pictureChainRead(state, event.turn, event.words, ctx)
        : { ok: false, error: 'wrong_phase' };
    case 'stay':
      return { ok: false, error: 'wrong_phase' };
    case 'comment':
      if (isWhatsThis(state)) return whatsThisComment(state, event.by, event.text, ctx);
      if (isPictureChain(state)) return pictureChainComment(state, event.by, event.text, ctx);
      return { ok: false, error: 'wrong_phase' };
  }
}
