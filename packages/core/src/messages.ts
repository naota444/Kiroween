import type { GameResult } from './game/types.js';
import type { PANEL_LABELS, RoomMode } from './room-modes.js';
export const MAX_MESSAGE_BYTES = 32_768;
export const MAX_ROOMS = 50;
export const GEOHASH_ALPHABET = '0123456789bcdefghjkmnpqrstuvwxyz'; // a, i, l, o を含まない
export const GEOHASH_LENGTH = 6;
export const MAX_AI_TEXT_LENGTH = 40; // 文字数 (コードポイント)
export const MAX_ERROR_MESSAGE_LENGTH = 200;

export const MAX_PARTICIPANTS = 8; // 1 部屋の定員
export const MAX_DRAWINGS_PER_ROOM = 50; // 1 部屋に残す絵の枚数
export const MAX_COMMENT_SUBMIT_CHARS = 200; // comment_submit.text の上限(整形前。巨大な文字列を先に弾く)
export const MAX_GAME_WORD_LENGTH = 40; // game_secret.word の上限(コードポイント)
export const MAX_IMAGE_SIDE_PX = 512; // 絵の縦横の上限
export const MAX_IMAGE_DATA_CHARS = 30_000; // imageData(base64)の最大文字数

export const PARTICIPANT_COLORS = [
  'red',
  'orange',
  'yellow',
  'green',
  'teal',
  'blue',
  'purple',
  'pink',
] as const; // 8 色
export const PARTICIPANT_ICONS = [
  'cat',
  'dog',
  'rabbit',
  'bear',
  'fox',
  'panda',
  'frog',
  'penguin',
  'owl',
  'koala',
  'tiger',
  'whale',
] as const; // 12 種類。色 × アイコン = 96 通り

export type ParticipantColor = (typeof PARTICIPANT_COLORS)[number];
export type ParticipantIcon = (typeof PARTICIPANT_ICONS)[number];
export type ParticipantIdentity = { color: ParticipantColor; icon: ParticipantIcon };

export type ErrorCode =
  | 'invalid_json'
  | 'unknown_type'
  | 'missing_field'
  | 'invalid_field'
  | 'message_too_large'
  | 'room_not_found'
  | 'room_full'
  | 'internal_error'
  | 'rate_limited'
  | 'comment_blocked'
  | 'wrong_phase'
  | 'invalid_word'
  | 'not_enough_players'
  | 'game_in_progress';

// ---- Client → Server ----
export type Join = {
  type: 'join';
  roomId: string | null;
  geohash: string; // 6 文字、GEOHASH_ALPHABET のみ
  roomCode: string | null; // 4 桁の数字
};
export type Leave = { type: 'leave'; roomId: string };

type DrawingSubmitBase = { type: 'drawing_submit'; roomId: string };
export type DrawingSubmit = DrawingSubmitBase &
  (
    | { imageData: string; imageKey: null } // base64 PNG をそのまま送る
    | { imageData: null; imageKey: string } // 大きい画像は S3 キーだけ送る
  );

export type CreateRoom = {
  type: 'create_room';
  geohash: string | null; // 6 文字、または位置なしを表す null。キー自体は必須
};
export type JoinByCode = {
  type: 'join_by_code'; // 位置情報なしで部屋番号だけで参加する
  roomCode: string; // 4 桁の数字
};

export type GameStart = { type: 'game_start'; roomId: string };
export type GameSkip = { type: 'game_skip'; roomId: string };
/** finished の結果の画面で、もう1回遊ぶ(Stay)と選ぶ。Leave は leave */
export type GameStay = { type: 'game_stay'; roomId: string };
export type CommentSubmit = { type: 'comment_submit'; roomId: string; text: string }; // text は整形前。1〜200 文字
export type VoteSubmit = { type: 'vote_submit'; roomId: string; drawingId: string };
export type ClientMessage =
  | Join
  | Leave
  | DrawingSubmit
  | CreateRoom
  | JoinByCode
  | GameStart
  | GameSkip
  | GameStay
  | CommentSubmit
  | VoteSubmit;

// ---- Server → Client ----
export type RoomSummary = {
  roomId: string;
  roomCode: string;
  geohash: string;
  participantCount: number; // 0 以上の整数
  sameHash: boolean;
  inGame: boolean; // Game が playing の間は真。新しい人は入れない(game_in_progress)
};
export type RoomList = { type: 'room_list'; rooms: RoomSummary[] }; // 最大 50 件
export type AiComment = { type: 'ai_comment'; roomId: string; text: string };
export type AiPrompt = { type: 'ai_prompt'; roomId: string; text: string };
export type AiCard = { type: 'ai_card'; roomId: string; text: string; imageKey: string };
export type ErrorMessage = { type: 'error'; code: ErrorCode; message: string };

export type RoomCreated = {
  type: 'room_created';
  roomId: string;
  roomCode: string;
  mode: RoomMode | null; // 常に null(モードは Start で決まる)
};
export type RoomJoined = {
  type: 'room_joined';
  roomId: string;
  roomCode: string;
  mode: RoomMode | null; // lobby の間と古い部屋は null。playing と finished では決まったモード
  you: ParticipantIdentity;
  participants: ParticipantIdentity[]; // 自分を含む全員。1〜MAX_PARTICIPANTS 件
};
export type RoomLeft = { type: 'room_left'; roomId: string };
export type ParticipantJoined = {
  type: 'participant_joined';
  roomId: string;
  participant: ParticipantIdentity; // 新しく入った人
};
export type ParticipantLeft = {
  type: 'participant_left';
  roomId: string;
  participant: ParticipantIdentity; // 出た人
};
type DrawingAddedBase = {
  type: 'drawing_added';
  roomId: string;
  drawingId: string; // 部屋内で一意
  seq: number; // 部屋ごとの受理順(1 から。整数)
  sender: ParticipantIdentity;
};
export type DrawingAdded = DrawingAddedBase &
  ({ imageData: string; imageKey: null } | { imageData: null; imageKey: string }); // DrawingSubmit と同じ「どちらか一方」の形

// word は古い部屋の picture_chain だけ。reading と naming は picture_chain(チェーン v3)の場面
export const GAME_STEPS = [
  'drawing',
  'voting',
  'guessing',
  'word',
  'turn',
  'judging',
  'reading',
  'naming',
] as const;
export type GameStep = (typeof GAME_STEPS)[number];
export type GamePanelView = {
  drawingId: string | null;
  label: (typeof PANEL_LABELS)[number] | null;
  word: string | null;
};
// 全員に見せてよい、ゲーム状況の要約(秘密の言葉、票の中身、接続 ID は含めない)
export type GameView = {
  mode: RoomMode | null; // lobby では null(Start で決まる)。playing と finished では決まったモード
  humans: number; // 人の参加者数(ボットは数えない)。0 以上の整数。lobby の Start の可否に使う
  phase: 'lobby' | 'playing' | 'finished';
  version: number; // 0 以上の整数
  step: GameStep | null;
  prompt: string | null; // お題または条件。whats_this では常に null(秘密)
  order: ParticipantIdentity[]; // 順番。lobby では空
  actors: ParticipantIdentity[]; // 今、何かをするはずの人
  round: number; // 1 から。whats_this は何ラウンド目、story と picture_chain は何コマ目。lobby は 0
  rounds: number; // lobby は 0
  hint: string | null; // picture_chain の Hint_Char
  panels: GamePanelView[];
  votes: { cast: number; needed: number } | null; // 誰が誰に入れたかは含まない
  scores: { identity: ParticipantIdentity; points: number }[] | null;
  reveal: { word: string; winner: ParticipantIdentity | null } | null; // ラウンドの終わりだけ
  skipAvailableAt: number | null; // epoch ミリ秒。この時刻以降に game_skip が使える
  stay: ParticipantIdentity[]; // finished で、もう1回遊ぶ(Stay)と選んだ人。ほかの場面は空
  result: GameResult | null; // finished のとき
};
export type GameState = { type: 'game_state'; roomId: string; view: GameView };
export type GameSecret = { type: 'game_secret'; roomId: string; round: number; word: string };
export type CommentAdded = {
  type: 'comment_added';
  roomId: string;
  commentId: string;
  drawingId: string;
  sender: ParticipantIdentity;
  text: string;
  /** whats_this: そのラウンドで勝った答え(最初の正解)だけ真。古いサーバーのものは false として読む */
  correct: boolean;
};
export type ServerMessage =
  | RoomList
  | AiComment
  | AiPrompt
  | AiCard
  | ErrorMessage
  | RoomCreated
  | RoomJoined
  | RoomLeft
  | ParticipantJoined
  | ParticipantLeft
  | DrawingAdded
  | GameState
  | GameSecret
  | CommentAdded;
