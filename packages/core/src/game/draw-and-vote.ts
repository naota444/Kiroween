import { pickPrompt } from './content.js';
import type { GameContext, GameData, ModeState, PlayerKey, Reduced } from './types.js';

/** theme_contest と find_the_one(描いて投票)の playing の状態 */
export type DrawAndVotePlaying = Extract<
  GameData,
  { phase: 'playing'; mode: 'theme_contest' | 'find_the_one' }
>;

/** 最初の状態。お題(または条件)を一覧から1つ選び、絵の提出を待つ */
export function drawAndVoteStart(
  mode: 'theme_contest' | 'find_the_one',
  ctx: GameContext,
): ModeState {
  return { mode, step: 'drawing', prompt: pickPrompt(mode, ctx.random), drawings: {}, votes: {} };
}

const hasKey = (record: Record<string, unknown>, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(record, key);

/** 絵を出した人のうち、まだ部屋にいる人(投票できる人) */
function voters(state: DrawAndVotePlaying): PlayerKey[] {
  return state.order.filter((key) => hasKey(state.drawings, key));
}

/** 票の数え方。drawingId ごとの票数(票がない絵は 0) */
function tallyOf(state: DrawAndVotePlaying): Record<string, number> {
  const tally: Record<string, number> = {};
  for (const drawingId of Object.values(state.drawings)) tally[drawingId] = 0;
  for (const drawingId of Object.values(state.votes)) {
    if (hasKey(tally, drawingId)) tally[drawingId] = (tally[drawingId] ?? 0) + 1;
  }
  return tally;
}

/** 票が最大の絵の持ち主全員(同数は全員)。票が 0 なら勝者なし */
function finish(state: DrawAndVotePlaying): Reduced {
  const tally = tallyOf(state);
  const max = Math.max(0, ...Object.values(tally));
  const winners =
    max === 0
      ? []
      : Object.entries(state.drawings)
          .filter(([, drawingId]) => tally[drawingId] === max)
          .map(([owner]) => owner);
  return {
    ok: true,
    effects: [],
    state: {
      phase: 'finished',
      mode: state.mode,
      version: state.version + 1,
      involved: state.involved,
      result: { winners, scores: null, tally, panels: null, words: null, links: null },
    },
  };
}

/** 絵の提出を締め切る。絵が2枚以上なら投票へ、そうでなければ勝者なしで終わる */
function closeDrawing(state: DrawAndVotePlaying, ctx: GameContext): Reduced {
  if (Object.keys(state.drawings).length < 2) return finish(state);
  return {
    ok: true,
    effects: [],
    state: { ...state, step: 'voting', version: state.version + 1, stepStartedAt: ctx.now },
  };
}

/**
 * 変更を入れた状態(version はまだ増やしていない)を受け取る。
 * 待つ人がそろっていれば次へ進め、そろっていなければ、その状態のまま version を 1 増やして返す
 */
function settle(state: DrawAndVotePlaying, ctx: GameContext): Reduced {
  const waiting = { ...state, version: state.version + 1 };
  if (state.step === 'drawing') {
    const everyoneSubmitted = state.order.every((key) => hasKey(state.drawings, key));
    return everyoneSubmitted ? closeDrawing(state, ctx) : { ok: true, effects: [], state: waiting };
  }
  const everyoneVoted = voters(state).every((key) => hasKey(state.votes, key));
  return everyoneVoted ? finish(state) : { ok: true, effects: [], state: waiting };
}

/** 絵を1枚出す。1人1枚まで。提出の場面だけ */
export function drawAndVoteDrawing(
  state: DrawAndVotePlaying,
  by: PlayerKey,
  drawingId: string,
  ctx: GameContext,
): Reduced {
  if (state.step !== 'drawing') return { ok: false, error: 'wrong_phase' };
  if (!state.order.includes(by) || hasKey(state.drawings, by)) {
    return { ok: false, error: 'wrong_phase' };
  }
  return settle(
    {
      ...state,
      drawings: { ...state.drawings, [by]: drawingId },
    },
    ctx,
  );
}

/** 票を1つ入れる。絵を出した人が、1人1票まで。自分の絵と、存在しない絵には入れられない */
export function drawAndVoteVote(
  state: DrawAndVotePlaying,
  by: PlayerKey,
  drawingId: string,
  ctx: GameContext,
): Reduced {
  if (state.step !== 'voting') return { ok: false, error: 'wrong_phase' };
  if (!voters(state).includes(by) || hasKey(state.votes, by)) {
    return { ok: false, error: 'wrong_phase' };
  }
  if (!Object.values(state.drawings).includes(drawingId) || state.drawings[by] === drawingId) {
    return { ok: false, error: 'invalid_field' };
  }
  return settle({ ...state, votes: { ...state.votes, [by]: drawingId } }, ctx);
}

/** 待ち時間のあとのスキップ。提出は締め切り、投票は今ある票で終わる */
export function drawAndVoteSkip(state: DrawAndVotePlaying, ctx: GameContext): Reduced {
  return state.step === 'drawing' ? closeDrawing(state, ctx) : finish(state);
}

/** 抜けた人を、待つ人から除く(出した絵と票は残す)。そろったら進める */
export function drawAndVoteLeft(
  state: DrawAndVotePlaying,
  who: PlayerKey,
  ctx: GameContext,
): Reduced {
  if (!state.order.includes(who)) return { ok: true, effects: [], state };
  return settle(
    {
      ...state,
      order: state.order.filter((key) => key !== who),
    },
    ctx,
  );
}
