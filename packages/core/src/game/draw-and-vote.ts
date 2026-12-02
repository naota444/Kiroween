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

/** 票を数えるのに必要な部分(状態の一部だけで数えられる) */
export type VoteCounts = Pick<DrawAndVotePlaying, 'drawings' | 'votes'>;
const hasKey = (record: Record<string, unknown>, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(record, key);

/** 絵を出した人のうち、まだ部屋にいる人(投票できる人) */
function voters(state: DrawAndVotePlaying): PlayerKey[] {
  return state.order.filter((key) => hasKey(state.drawings, key));
}

/** 票の数え方。drawingId ごとの票数(票がない絵は 0) */
function tallyOf(state: VoteCounts): Record<string, number> {
  const tally: Record<string, number> = {};
  for (const drawingId of Object.values(state.drawings)) tally[drawingId] = 0;
  for (const drawingId of Object.values(state.votes)) {
    if (hasKey(tally, drawingId)) tally[drawingId] = (tally[drawingId] ?? 0) + 1;
  }
  return tally;
}

/** 票が最大(1票以上)の絵の drawingId。同点なら複数、票がなければ空 */
export function tiedDrawings(state: VoteCounts): string[] {
  const tally = tallyOf(state);
  const max = Math.max(0, ...Object.values(tally));
  if (max === 0) return [];
  return Object.values(state.drawings).filter((drawingId) => tally[drawingId] === max);
}
/** 勝者を決めて finished にする。judge は、AI 審査員が決めたときだけ */
function conclude(
  state: DrawAndVotePlaying,
  winners: PlayerKey[],
  judge: { winner: PlayerKey; reason: string } | null,
): Reduced {
  return {
    ok: true,
    effects: [],
    state: {
      phase: 'finished',
      mode: state.mode,
      version: state.version + 1,
      involved: state.involved,
      result: {
        winners,
        scores: null,
        tally: tallyOf(state),
        panels: null,
        words: null,
        links: null,
        judge,
      },
    },
  };
}
/** 票が最大の絵の持ち主全員(同数は全員)で finished。票が 0 なら勝者なし。審査員が使えないときも、これ */
function finishAsTie(state: DrawAndVotePlaying): Reduced {
  const tied = new Set(tiedDrawings(state));
  const winners = Object.entries(state.drawings)
    .filter(([, drawingId]) => tied.has(drawingId))
    .map(([owner]) => owner);
  return conclude(state, winners, null);
}
/**
 * 投票を数える。最多票が1人ならその人で finished、票がなければ勝者なしで finished。
 * 同点(最多票が2人以上)なら finished にせず、AI 審査員の場面(judging)へ進む
 */
function finish(state: DrawAndVotePlaying, ctx: GameContext): Reduced {
  if (tiedDrawings(state).length < 2) return finishAsTie(state);
  return {
    ok: true,
    effects: [],
    state: { ...state, step: 'judging', version: state.version + 1, stepStartedAt: ctx.now },
  };
}
/** 絵の提出を締め切る。絵が2枚以上なら投票へ、そうでなければ勝者なしで終わる */
function closeDrawing(state: DrawAndVotePlaying, ctx: GameContext): Reduced {
  if (Object.keys(state.drawings).length < 2) return finishAsTie(state);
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
  if (state.step === 'judging') return { ok: true, effects: [], state: waiting }; // 審査は人を待たない
  if (state.step === 'drawing') {
    const everyoneSubmitted = state.order.every((key) => hasKey(state.drawings, key));
    return everyoneSubmitted ? closeDrawing(state, ctx) : { ok: true, effects: [], state: waiting };
  }
  const everyoneVoted = voters(state).every((key) => hasKey(state.votes, key));
  return everyoneVoted ? finish(state, ctx) : { ok: true, effects: [], state: waiting };
} /** 絵を1枚出す。1人1枚まで。提出の場面だけ */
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

/** 待ち時間のあとのスキップ。提出は締め切り、投票は今ある票で数える。審査は、同点のまま終わる */
export function drawAndVoteSkip(state: DrawAndVotePlaying, ctx: GameContext): Reduced {
  if (state.step === 'drawing') return closeDrawing(state, ctx);
  if (state.step === 'judging') return finishAsTie(state);
  return finish(state, ctx);
}
/**
 * AI 審査員が、同点の絵(drawingId)を選んだ。審査の場面だけ(それ以外は wrong_phase。遅れて届いた答えを捨てる)。
 * 同点の絵でない id や、空の reason は、審査員が使えなかったことにする(同点のまま終わる)
 */
export function drawAndVoteJudged(
  state: DrawAndVotePlaying,
  drawingId: string,
  reason: string,
): Reduced {
  if (state.step !== 'judging') return { ok: false, error: 'wrong_phase' };
  const owner = Object.keys(state.drawings).find((key) => state.drawings[key] === drawingId);
  if (owner === undefined || reason.trim() === '' || !tiedDrawings(state).includes(drawingId)) {
    return finishAsTie(state);
  }
  return conclude(state, [owner], { winner: owner, reason });
}
/** AI 審査員が使えなかった。審査の場面だけ。同点の全員が勝者 */
export function drawAndVoteJudgeFailed(state: DrawAndVotePlaying): Reduced {
  if (state.step !== 'judging') return { ok: false, error: 'wrong_phase' };
  return finishAsTie(state);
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
