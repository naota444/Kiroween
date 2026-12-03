import type { GamePanelView, GameStep, GameView, ParticipantIdentity } from '../messages.js';
import { PANEL_LABELS, SKIP_AFTER_MS, panelLabelIndex, type RoomMode } from '../room-modes.js';
import { tiedDrawings } from './draw-and-vote.js';
import { migrateGame } from './migrate.js';
import { chainActor, type PictureChainPlaying } from './picture-chain.js';
import {
  identityFromKey,
  type GameData,
  type ChainResult,
  type GameResult,
  type ModeState,
  type PlayerKey,
} from './types.js';

type Playing = Extract<GameData, { phase: 'playing' }>;

function identities(keys: readonly PlayerKey[]): ParticipantIdentity[] {
  const out: ParticipantIdentity[] = [];
  for (const key of keys) {
    const identity = identityFromKey(key);
    if (identity !== null) out.push(identity);
  }
  return out;
}

function storyPanels(drawingIds: readonly (string | null)[]): GamePanelView[] {
  const n = drawingIds.length;
  return drawingIds.map((drawingId, i) => ({
    drawingId,
    label: PANEL_LABELS[panelLabelIndex(i, n)] ?? null,
    word: null,
  }));
}

function plainPanels(
  drawingIds: readonly (string | null)[],
  words: readonly (string | null)[],
): GamePanelView[] {
  return drawingIds.map((drawingId, i) => ({ drawingId, label: null, word: words[i] ?? null }));
}

type ModeView = Pick<
  GameView,
  | 'step'
  | 'prompt'
  | 'actors'
  | 'round'
  | 'rounds'
  | 'hint'
  | 'panels'
  | 'votes'
  | 'scores'
  | 'reveal'
>;

function modeView(state: Playing): ModeView {
  const order = state.order;
  const n = order.length;
  const base: ModeView = {
    step: null,
    prompt: null,
    actors: [],
    round: 1,
    rounds: 1,
    hint: null,
    panels: [],
    votes: null,
    scores: null,
    reveal: null,
  };
  const s: ModeState = state;
  switch (s.mode) {
    case 'story':
      return {
        ...base,
        step: 'turn',
        prompt: s.prompt,
        actors: identities(order.slice(s.turn, s.turn + 1)),
        round: Math.min(s.cursor + 1, s.panels.length),
        rounds: s.panels.length,
        panels: storyPanels(s.panels),
      };
    case 'theme_contest':
    case 'find_the_one': {
      const submitted = Object.keys(s.drawings);
      const view: ModeView = { ...base, step: s.step, prompt: s.prompt };
      if (s.step === 'drawing') {
        return { ...view, actors: identities(order.filter((k) => !(k in s.drawings))) };
      }
      if (s.step === 'judging') {
        // 審査の間は、誰も操作しない。審査中の絵(同点の絵)だけを見せ、票の数は見せない
        return {
          ...view,
          panels: tiedDrawings(s).map((drawingId) => ({ drawingId, label: null, word: null })),
        };
      }
      return {
        ...view,
        actors: identities(submitted.filter((k) => !(k in s.votes))),
        panels: Object.values(s.drawings).map((drawingId) => ({
          drawingId,
          label: null,
          word: null,
        })),
        // 票の数だけ。誰が誰に入れたかは含めない
        votes: { cast: Object.keys(s.votes).length, needed: submitted.length },
      };
    }
    case 'whats_this': {
      const drawer = order[s.round - 1];
      const step: GameStep = s.step;
      const actorKeys =
        s.step === 'drawing'
          ? order.slice(s.round - 1, s.round)
          : order.filter((k) => k !== drawer);
      const winner = s.reveal?.winner ?? null;
      return {
        ...base,
        step,
        actors: identities(actorKeys),
        round: s.round,
        rounds: n,
        panels: s.roundDrawingId === null ? [] : plainPanels([s.roundDrawingId], []),
        scores: scoreList(s.scores, order),
        reveal:
          s.reveal === null
            ? null
            : {
                word: s.reveal.word,
                winner: winner === null ? null : identityFromKey(winner),
              },
      };
    }
    case 'picture_chain': {
      // 候補と Reading は playing の間、誰にも見せない(panels の word は常に null。finished の結果で公開する)
      const chain = s as PictureChainPlaying;
      const actor = chainActor(chain);
      return {
        ...base,
        step: s.step,
        // reading の間は、誰も何もしない(AI が読んでいる)
        actors: identities(s.step === 'reading' || actor === null ? [] : [actor]),
        round: Math.min(s.cursor + 1, s.limit),
        rounds: s.limit,
        panels: plainPanels(s.drawings, []),
      };
    }
  }
}
function scoreList(
  scores: Record<PlayerKey, number>,
  keys: readonly PlayerKey[],
): { identity: ParticipantIdentity; points: number }[] {
  const out: { identity: ParticipantIdentity; points: number }[] = [];
  for (const key of keys) {
    const identity = identityFromKey(key);
    if (identity !== null) out.push({ identity, points: scores[key] ?? 0 });
  }
  return out;
}

function finishedView(result: GameResult, mode: RoomMode): Pick<GameView, 'panels' | 'scores'> {
  const ids = result.panels ?? [];
  const panels = mode === 'story' ? storyPanels(ids) : plainPanels(ids, result.words ?? []);
  const scores =
    result.scores === null ? null : scoreList(result.scores, Object.keys(result.scores));
  return { panels, scores };
}

/**
 * ゲームの状態を、全員に見せてよい形にする。
 * 秘密の言葉(secretWord)と Alias、票の中身(誰が誰に)、参加者の記録(involved)は含めない。
 * lobby の状態には mode がないので mode は null。playing と finished は、状態の mode を使う。
 * humans は、部屋の人の参加者数(ボットを除く)。呼び出し側が数える。
 */
export function toGameView(stored: GameData, humans: number): GameView {
  // 保存された古い picture_chain は、チェーン v3 の形に読み替えて見せる(判断 35)
  const state = migrateGame(stored);
  const empty: GameView = {
    mode: null,
    humans,
    phase: state.phase,
    version: state.version,
    step: null,
    prompt: null,
    order: [],
    actors: [],
    round: 0,
    rounds: 0,
    hint: null,
    panels: [],
    votes: null,
    scores: null,
    reveal: null,
    skipAvailableAt: null,
    stay: [],
    result: null,
  };
  switch (state.phase) {
    case 'lobby':
      return empty;
    case 'finished':
      return {
        ...empty,
        mode: state.mode,
        prompt: state.prompt ?? null,
        stay: identities(state.stay ?? []),
        ...finishedView(state.result, state.mode),
        result: {
          ...state.result,
          judge: state.result.judge ?? null,
          // intent は契約に残すだけ。保存された古い結果の Intent も出さない(プレイテスト 4)
          chain: chainWithoutIntents(state.result.chain ?? null),
        },
      };
    case 'playing':
      return {
        ...empty,
        mode: state.mode,
        order: identities(state.order),
        skipAvailableAt: state.stepStartedAt + SKIP_AFTER_MS,
        ...modeView(state),
      };
  }
}

/** 結果の chain から Intent を外す(intent は常に null) */
function chainWithoutIntents(chain: ChainResult | null): ChainResult | null {
  if (chain === null) return null;
  if (chain.turns.every((t) => t.intent === null)) return chain;
  return { ...chain, turns: chain.turns.map((t) => ({ ...t, intent: null })) };
}
