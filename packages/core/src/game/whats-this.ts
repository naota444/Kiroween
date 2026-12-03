import { SECRET_WORDS, pickSecretWord, type SecretWordEntry } from './content.js';
import { normalizeAnswer } from './text.js';
import type { GameContext, GameData, ModeState, PlayerKey, Reduced } from './types.js';

/** whats_this の playing の状態 */
export type WhatsThisPlaying = Extract<GameData, { phase: 'playing'; mode: 'whats_this' }>;

/**
 * 秘密の言葉を1つ選ぶ。直前の言葉と同じなら、一覧の次の言葉にする(ラウンドが続けて同じ言葉にならないように)。
 * 乱数は ctx.random だけを使う
 */
function chooseSecret(ctx: GameContext, previousWord: string | null): SecretWordEntry {
  const picked = pickSecretWord(ctx.random);
  if (picked.word !== previousWord) return picked;
  const index = SECRET_WORDS.indexOf(picked);
  return SECRET_WORDS[(index + 1) % SECRET_WORDS.length] as SecretWordEntry;
}

/**
 * 最初の状態。ラウンド数は人の数(order の長さ)。1ラウンド目の出題者は order[0]。
 * 全員の点数を 0 にしておく。出題者へ秘密の言葉を送るのは、GameService(secretRecipient で宛先を知る)
 */
export function whatsThisStart(order: readonly PlayerKey[], ctx: GameContext): ModeState {
  const secret = chooseSecret(ctx, null);
  return {
    mode: 'whats_this',
    round: 1,
    step: 'drawing',
    secretWord: secret.word,
    aliases: [...secret.aliases],
    roundDrawingId: null,
    scores: Object.fromEntries(order.map((key) => [key, 0])),
    reveal: null,
  };
}

/** 今のラウンドの出題者(いなければ null) */
export function currentDrawer(state: WhatsThisPlaying): PlayerKey | null {
  return state.order[state.round - 1] ?? null;
}

/**
 * 秘密の言葉(secretWord)を受け取る人。今のラウンドの出題者だけ。
 * game_secret を送る宛先を GameService が決めるために使う(roomId は状態にないので、メッセージは GameService が作る)
 */
export function secretRecipient(state: GameData): PlayerKey | null {
  if (state.phase !== 'playing' || state.mode !== 'whats_this') return null;
  return currentDrawer(state);
}

/** 答えが正解か。整形した文字列が、秘密の言葉または Alias と一致するとき。整形して空になる答えは不正解 */
export function isCorrectAnswer(state: WhatsThisPlaying, text: string): boolean {
  const answer = normalizeAnswer(text);
  if (answer === '') return false;
  return [state.secretWord, ...state.aliases].some((word) => normalizeAnswer(word) === answer);
}

/** 最後のラウンドのあと(または、続けられなくなったとき)。点数が最大の人が勝者(0 点なら勝者なし) */
function finish(state: WhatsThisPlaying, scores: Record<PlayerKey, number>): Reduced {
  const max = Math.max(0, ...Object.values(scores));
  const winners = max === 0 ? [] : Object.keys(scores).filter((key) => scores[key] === max);
  return {
    ok: true,
    effects: [],
    state: {
      phase: 'finished',
      mode: 'whats_this',
      version: state.version + 1,
      involved: state.involved,
      result: { winners, scores, tally: null, panels: null, words: null, links: null },
    },
  };
}

/**
 * 今のラウンドを終えて、次のラウンドへ進む(最後なら finished)。
 * winner が null なら、点は動かず、答えだけを公開する。drawer は、正解したときに +1 を受け取る出題者
 */
function endRound(
  state: WhatsThisPlaying,
  drawer: PlayerKey | null,
  winner: PlayerKey | null,
  ctx: GameContext,
): Reduced {
  const scores = { ...state.scores };
  if (winner !== null) {
    scores[winner] = (scores[winner] ?? 0) + 1;
    if (drawer !== null) scores[drawer] = (scores[drawer] ?? 0) + 1;
  }
  const nextRound = state.round + 1;
  if (nextRound > state.order.length) return finish(state, scores);
  const secret = chooseSecret(ctx, state.secretWord);
  return {
    ok: true,
    effects: [],
    state: {
      ...state,
      version: state.version + 1,
      stepStartedAt: ctx.now,
      round: nextRound,
      step: 'drawing',
      secretWord: secret.word,
      aliases: [...secret.aliases],
      roundDrawingId: null,
      scores,
      reveal: { word: state.secretWord, winner },
    },
  };
}

/** 出題者が絵を送る。出題者以外、または絵の場面でないときは wrong_phase */
export function whatsThisDrawing(
  state: WhatsThisPlaying,
  by: PlayerKey,
  drawingId: string,
  ctx: GameContext,
): Reduced {
  if (state.step !== 'drawing' || currentDrawer(state) !== by) {
    return { ok: false, error: 'wrong_phase' };
  }
  return {
    ok: true,
    effects: [],
    state: {
      ...state,
      version: state.version + 1,
      stepStartedAt: ctx.now,
      step: 'guessing',
      roundDrawingId: drawingId,
    },
  };
}

/**
 * 答えを送る(text は整形済み)。推測の場面で、出題者以外の参加者だけが送れる。
 * 間違いは状態を変えない(同じ参照を返す。全員への comment_added は GameService が送る)。
 * 正解は、勝者と出題者に +1 して、答えを公開し、次のラウンドへ進む
 */
export function whatsThisComment(
  state: WhatsThisPlaying,
  by: PlayerKey,
  text: string,
  ctx: GameContext,
): Reduced {
  const drawer = currentDrawer(state);
  if (state.step !== 'guessing' || !state.order.includes(by) || by === drawer) {
    return { ok: false, error: 'wrong_phase' };
  }
  if (!isCorrectAnswer(state, text)) return { ok: true, effects: [], state };
  return endRound(state, drawer, by, ctx);
}

/** 待ち時間のあとのスキップ。答えだけを公開して(勝者なし)、次のラウンドへ進む */
export function whatsThisSkip(state: WhatsThisPlaying, ctx: GameContext): Reduced {
  return endRound(state, currentDrawer(state), null, ctx);
}

/**
 * 参加者が抜けたとき。抜けた人を order から除く(出題の順番が詰まり、ラウンド数も減る)。
 * 今の出題者が抜けたときは、そのラウンドを飛ばして次へ進む(60 秒は待たない)。
 * 残りが2人未満になったら、続けられないので、そこまでの点数で終わる
 */
export function whatsThisLeft(state: WhatsThisPlaying, who: PlayerKey, ctx: GameContext): Reduced {
  const index = state.order.indexOf(who);
  if (index < 0) return { ok: true, effects: [], state };
  const order = state.order.filter((key) => key !== who);
  const removed = { ...state, order };
  if (order.length < 2) return finish(removed, state.scores);
  if (index === state.round - 1) {
    // 今の出題者が抜けた。次の出題者は、詰まった order の同じ位置にいる
    return endRound({ ...removed, round: state.round - 1 }, null, null, ctx);
  }
  const round = index < state.round - 1 ? state.round - 1 : state.round;
  return { ok: true, effects: [], state: { ...removed, round, version: state.version + 1 } };
}
