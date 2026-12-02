import type { ErrorCode, ParticipantIdentity, ServerMessage } from '../messages.js';
import { PARTICIPANT_COLORS, PARTICIPANT_ICONS } from '../messages.js';
import type { RoomMode } from '../room-modes.js';

/**
 * 参加者を指す文字列('red:cat' のように「色:アイコン」)。
 * 接続 ID は再接続で変わり、外へ出さないので、ゲームの状態には入れない。
 */
export type PlayerKey = string;

export function playerKey(identity: ParticipantIdentity): PlayerKey {
  return `${identity.color}:${identity.icon}`;
}

/** playerKey の逆。色またはアイコンが未知なら null */
export function identityFromKey(key: PlayerKey): ParticipantIdentity | null {
  const [color, icon, ...rest] = key.split(':');
  if (rest.length > 0) return null;
  const knownColor = PARTICIPANT_COLORS.find((c) => c === color);
  const knownIcon = PARTICIPANT_ICONS.find((i) => i === icon);
  if (knownColor === undefined || knownIcon === undefined) return null;
  return { color: knownColor, icon: knownIcon };
}

/** 部屋に保存するゲームの全情報(秘密を含む。そのまま外へ出さない。見せる形は toGameView) */
type Common = {
  version: number; // 更新のたびに +1(RoomStore.updateGame の CAS で使う)
  involved: PlayerKey[]; // 参加した全員(退出した人も含む)
};

export type ModeState =
  | {
      mode: 'story';
      prompt: string; // お題(Start のときに一覧から1つ)
      cursor: number; // 何コマ目か(0 から)。コマ数は panels.length
      turn: number; // 今描く人の、order の位置
      left: PlayerKey[]; // 抜けた人(順番から飛ばす)
      panels: (string | null)[];
    }
  | {
      mode: 'theme_contest' | 'find_the_one';
      step: 'drawing' | 'voting' | 'judging'; // judging: 同点を AI 審査員が決める(playing のまま)
      prompt: string;
      drawings: Record<PlayerKey, string>; // 提出した絵の drawingId
      votes: Record<PlayerKey, string>; // 票: 誰が、どの絵に
    }
  | {
      mode: 'whats_this';
      round: number;
      step: 'drawing' | 'guessing';
      secretWord: string;
      aliases: string[];
      roundDrawingId: string | null;
      scores: Record<PlayerKey, number>;
      reveal: { word: string; winner: PlayerKey | null } | null;
    }
  | {
      mode: 'picture_chain';
      cursor: number; // 何番目の Turn か(0 から)。番の人は order[cursor % order.length]
      step: 'word' | 'draw'; // 同じ人が word → draw の順に行う
      drawings: (string | null)[]; // 描いた Turn の絵。飛ばした Turn は null
      words: (string | null)[]; // 送った言葉(playing の間は誰にも送らない)。飛ばした Turn は '-'
    };

export type GameResult = {
  winners: PlayerKey[]; // 同点は全員。勝者なしは空
  scores: Record<PlayerKey, number> | null; // whats_this の点数
  tally: Record<string, number> | null; // 投票のモード: drawingId ごとの票数
  panels: (string | null)[] | null; // story / picture_chain: 絵の drawingId を順番に。飛ばしたコマは null
  words: (string | null)[] | null; // picture_chain の言葉(finished のときだけ公開する)
  links: boolean[] | null; // picture_chain: 隣どうしの言葉がつながったか(words.length - 1 個)
  /** 投票のモードで、AI 審査員が同点を決めたときだけ。ない・null は審査なし(古い部屋では欠けている) */
  judge?: { winner: PlayerKey; reason: string } | null;
};

export type GameData =
  | ({ phase: 'lobby' } & Common)
  | ({
      phase: 'finished';
      mode: RoomMode;
      result: GameResult;
      /** story だけが入れる。結果の見出し(GameView.prompt)に使う */
      prompt?: string;
    } & Common)
  | ({ phase: 'playing'; stepStartedAt: number; order: PlayerKey[] } & Common & ModeState);

// ---- 規則を決める純関数(2.1 以降)の入出力 ----

export type GameEvent =
  | { type: 'start'; players: PlayerKey[] } // 人の参加者だけ(ボットを除く)
  | { type: 'drawing'; by: PlayerKey; drawingId: string }
  | { type: 'comment'; by: PlayerKey; text: string; commentId: string }
  | { type: 'vote'; by: PlayerKey; drawingId: string }
  | { type: 'skip'; by: PlayerKey }
  | { type: 'judged'; drawingId: string; reason: string } // AI 審査員の答え(同点の絵の drawingId)
  | { type: 'judge_failed' } // AI 審査員が使えなかった
  | { type: 'left'; who: PlayerKey; humansLeft: number };

export type GameContext = {
  now: number;
  random: () => number;
  /** start でモードを選ぶ対象。段階の途中は ENABLED_MODES。要件のテストは ROOM_MODES を渡す */
  enabledModes: readonly RoomMode[];
};

/** 送るもの。to が 'all' なら全員、PlayerKey ならその人だけ */
export type GameEffect = { to: 'all' | PlayerKey; message: ServerMessage };

export type Reduced =
  { ok: true; state: GameData; effects: GameEffect[] } | { ok: false; error: ErrorCode };
