import {
  MAX_PARTICIPANTS,
  type ErrorCode,
  type GameView,
  type ParticipantIdentity,
  type RoomMode,
  type RoomSummary,
  type ServerMessage,
} from '@doodle-nearby/core';
import type { FlowingComment } from '../components/comment-overlay.js';
import { ERROR_MESSAGES } from '../error-messages.js';

// ---------------------------------------------------------------------------
// Sub-types
// ---------------------------------------------------------------------------

export type LocationState =
  { status: 'pending' } | { status: 'ready'; geohash: string } | { status: 'unavailable' };

export type BoardDrawing = {
  drawingId: string;
  seq: number;
  sender: ParticipantIdentity;
  imageData: string | null; // imageKey drawings use null (placeholder)
};

export type RoomView = {
  roomId: string;
  roomCode: string;
  mode: RoomMode | null; // null = room created before room modes existed (no banner)
  game: GameView | null; // latest public game state; null until the first game_state
  you: ParticipantIdentity | null; // null just after room_created, filled by room_joined
  participants: ParticipantIdentity[];
  drawings: BoardDrawing[]; // sorted by seq, deduplicated by drawingId
  comments: FlowingComment[]; // 答えのコメント(流れる。新しい順に最大 MAX_KEPT_COMMENTS 件)
  commentSeq: number; // 次のコメントの通し番号(レーンの決定に使う)
  secret: { round: number; word: string } | null; // 出題者だけが受け取る秘密の言葉
  answerError: string | null; // 答えの送信で返ったエラーの文言(次の game_state で消える)
  answers: AnswerRound[]; // whats_this の答えの一覧(ラウンドごと。届いた順。端末のメモリだけに持つ)
};

/** whats_this の答え1件(comment_added から作る)。correct は、そのラウンドで勝った答えだけ真 */
export type AnswerEntry = {
  commentId: string;
  sender: ParticipantIdentity;
  text: string;
  correct: boolean;
};
/** 1ラウンドの答えの一覧。drawingId はそのラウンドの出題の絵、round は受け取ったときの game.round */
export type AnswerRound = { drawingId: string; round: number; entries: AnswerEntry[] };
/** 1ラウンドに残す答えの最大数 */
export const MAX_ANSWERS_PER_ROUND = 50;
/** 残すラウンドの最大数。ラウンドは人数分なので、定員と同じ数で全ラウンドが残る */
export const MAX_ANSWER_ROUNDS = MAX_PARTICIPANTS;

/** 答えを、drawingId のラウンドに足す(同じ commentId は無視。上限を超えた分は古いものから捨てる) */
export function addAnswer(
  rounds: readonly AnswerRound[],
  drawingId: string,
  round: number,
  entry: AnswerEntry,
): AnswerRound[] {
  if (rounds.some((r) => r.entries.some((e) => e.commentId === entry.commentId))) {
    return [...rounds];
  }
  const index = rounds.findIndex((r) => r.drawingId === drawingId);
  if (index < 0) {
    return [...rounds, { drawingId, round, entries: [entry] }].slice(-MAX_ANSWER_ROUNDS);
  }
  return rounds.map((r, i) =>
    i === index ? { ...r, entries: [...r.entries, entry].slice(-MAX_ANSWERS_PER_ROUND) } : r,
  );
}

/** 保持するコメントの最大数(画面に出るのは、そのうち流れている最大6件) */
export const MAX_KEPT_COMMENTS = 20;

/** 答えの入力欄に出すエラー(部屋の中で、答えの送信に返るもの) */
const ANSWER_ERRORS = new Set<ErrorCode>([
  'invalid_word',
  'comment_blocked',
  'rate_limited',
  'invalid_field',
  'wrong_phase',
]);

// ---------------------------------------------------------------------------
// AppState
// ---------------------------------------------------------------------------

export type AppState = {
  connection: 'connecting' | 'open' | 'closed';
  location: LocationState;
  rooms: RoomSummary[] | null; // null = room list not yet received
  entry: {
    codeDigits: string; // '' to 4 numeric characters
    showKeypad: boolean;
    pending: 'none' | 'joining' | 'creating';
    error: string | null; // English display string
  };
  room: RoomView | null; // null = Entry screen, non-null = Room screen
  /** auto: 時間切れの前に自動で送った絵(失敗しても文言を出さない。プレイテスト 4) */
  send: { status: 'idle' | 'sending' | 'failed'; auto?: boolean };
};

// ---------------------------------------------------------------------------
// AppAction
// ---------------------------------------------------------------------------

export type AppAction =
  | { type: 'connection_opened' }
  | { type: 'connection_closed' }
  | { type: 'location_ready'; geohash: string }
  | { type: 'location_unavailable' }
  | { type: 'server_message'; message: ServerMessage; receivedAt?: number }
  | { type: 'keypad_digit'; digit: string }
  | { type: 'keypad_backspace' }
  | { type: 'keypad_toggle' }
  | { type: 'join_requested' }
  | { type: 'create_requested' }
  | { type: 'left_room' }
  | { type: 'send_started'; auto?: boolean }
  | { type: 'send_timeout' }
  | { type: 'reset_connection' };

// ---------------------------------------------------------------------------
// Initial state
// ---------------------------------------------------------------------------

export const INITIAL_STATE: AppState = {
  connection: 'connecting',
  location: { status: 'pending' },
  rooms: null,
  entry: {
    codeDigits: '',
    showKeypad: false,
    pending: 'none',
    error: null,
  },
  room: null,
  send: { status: 'idle' },
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Insert a drawing into the sorted list, ignoring duplicates by drawingId */
function insertDrawing(drawings: BoardDrawing[], next: BoardDrawing): BoardDrawing[] {
  if (drawings.some((d) => d.drawingId === next.drawingId)) return drawings;
  const updated = [...drawings, next];
  updated.sort((a, b) => a.seq - b.seq);
  return updated;
}

// ---------------------------------------------------------------------------
// Reducer
// ---------------------------------------------------------------------------

export function reducer(state: AppState, action: AppAction): AppState {
  switch (action.type) {
    // ---- Connection lifecycle ----

    case 'connection_opened':
      return { ...state, connection: 'open' };

    case 'connection_closed':
      return { ...state, connection: 'closed' };

    case 'reset_connection':
      return {
        ...INITIAL_STATE,
        location: state.location, // keep location across reconnect
        connection: 'connecting',
      };

    // ---- Location ----

    case 'location_ready':
      return { ...state, location: { status: 'ready', geohash: action.geohash } };

    case 'location_unavailable':
      return { ...state, location: { status: 'unavailable' } };

    // ---- Keypad ----

    case 'keypad_digit': {
      const { codeDigits } = state.entry;
      if (codeDigits.length >= 4) return state;
      return {
        ...state,
        entry: { ...state.entry, codeDigits: codeDigits + action.digit },
      };
    }

    case 'keypad_backspace':
      return {
        ...state,
        entry: {
          ...state.entry,
          codeDigits: state.entry.codeDigits.slice(0, -1),
        },
      };

    case 'keypad_toggle':
      return {
        ...state,
        entry: { ...state.entry, showKeypad: !state.entry.showKeypad },
      };

    // ---- Entry actions ----

    case 'join_requested':
      return {
        ...state,
        entry: { ...state.entry, pending: 'joining', error: null },
      };

    case 'create_requested':
      return {
        ...state,
        entry: { ...state.entry, pending: 'creating', error: null },
      };

    case 'left_room':
      return { ...state, room: null, send: { status: 'idle' } };

    // ---- Send status ----

    case 'send_started':
      return {
        ...state,
        send: action.auto ? { status: 'sending', auto: true } : { status: 'sending' },
      };

    case 'send_timeout':
      // 自動で送った絵(時間切れの前)は、待ちが切れても何も出さない
      return { ...state, send: { status: state.send.auto ? 'idle' : 'failed' } };

    // ---- Server messages ----

    case 'server_message':
      return handleServerMessage(state, action.message, action.receivedAt ?? 0);

    default:
      return state;
  }
}

function handleServerMessage(
  state: AppState,
  message: ServerMessage,
  receivedAt: number,
): AppState {
  switch (message.type) {
    case 'room_list':
      return { ...state, rooms: message.rooms };

    case 'room_created':
      return {
        ...state,
        entry: { ...state.entry, pending: 'none' },
        room: {
          roomId: message.roomId,
          roomCode: message.roomCode,
          mode: message.mode,
          game: null,
          you: null,
          participants: [],
          drawings: [],
          comments: [],
          commentSeq: 0,
          secret: null,
          answerError: null,
          answers: [],
        },
      };

    case 'room_joined':
      if (state.room === null) {
        // Joining a room for the first time (no prior room_created)
        return {
          ...state,
          entry: { ...state.entry, pending: 'none' },
          room: {
            roomId: message.roomId,
            roomCode: message.roomCode,
            mode: message.mode,
            game: null,
            you: message.you,
            participants: message.participants,
            drawings: [],
            comments: [],
            commentSeq: 0,
            secret: null,
            answerError: null,
            answers: [],
          },
        };
      }
      // Filling in identity after room_created
      return {
        ...state,
        room: {
          ...state.room,
          roomId: message.roomId,
          roomCode: message.roomCode,
          mode: message.mode,
          you: message.you,
          participants: message.participants,
        },
      };

    case 'ai_comment':
      // AI 司会者のコメントは出さない(プレイテスト 4)。古いサーバーから届いても無視する
      return state;
    case 'room_left':
      return { ...state, room: null, send: { status: 'idle' } };

    case 'participant_joined': {
      if (state.room === null) return state;
      return {
        ...state,
        room: {
          ...state.room,
          participants: [...state.room.participants, message.participant],
        },
      };
    }

    case 'participant_left': {
      if (state.room === null) return state;
      return {
        ...state,
        room: {
          ...state.room,
          participants: state.room.participants.filter(
            (p) => !(p.color === message.participant.color && p.icon === message.participant.icon),
          ),
        },
      };
    }

    case 'drawing_added': {
      if (state.room === null) return state;

      const drawing: BoardDrawing = {
        drawingId: message.drawingId,
        seq: message.seq,
        sender: message.sender,
        imageData: message.imageData ?? null,
      };

      const drawings = insertDrawing(state.room.drawings, drawing);

      // If this is our own drawing being acknowledged, clear send state
      const isMine =
        state.room.you !== null &&
        message.sender.color === state.room.you.color &&
        message.sender.icon === state.room.you.icon;
      const send =
        isMine && state.send.status === 'sending' ? { status: 'idle' as const } : state.send;

      return {
        ...state,
        room: { ...state.room, drawings },
        send,
      };
    }

    case 'game_state': {
      if (state.room === null || state.room.roomId !== message.roomId) return state;
      // 古い更新で新しい状態に戻らないようにする
      if (state.room.game !== null && message.view.version < state.room.game.version) return state;
      // 結果の画面から lobby に戻った(Stay)ら、前のゲームの絵と記録を手元から消す(サーバーも部屋の絵を消している)
      const backToLobby =
        state.room.game !== null &&
        state.room.game.phase === 'finished' &&
        message.view.phase === 'lobby';
      return {
        ...state,
        room: {
          ...state.room,
          game: message.view,
          answerError: null,
          ...(backToLobby ? { drawings: [], answers: [], comments: [], secret: null } : {}),
        },
      };
    }
    case 'game_secret': {
      if (state.room === null || state.room.roomId !== message.roomId) return state;
      return {
        ...state,
        room: { ...state.room, secret: { round: message.round, word: message.word } },
      };
    }
    case 'comment_added': {
      if (state.room === null || state.room.roomId !== message.roomId) return state;
      if (state.room.comments.some((c) => c.commentId === message.commentId)) return state;
      // 一覧のラウンドの番号は、受け取ったときの game.round(勝った答えは、次のラウンドの game_state より先に届く)
      const game = state.room.game;
      const round =
        game !== null && game.mode === 'whats_this' && game.phase === 'playing'
          ? game.round
          : state.room.answers.length + 1;
      const answers = addAnswer(state.room.answers, message.drawingId, round, {
        commentId: message.commentId,
        sender: message.sender,
        text: message.text,
        correct: message.correct,
      });
      const next: FlowingComment = {
        commentId: message.commentId,
        sender: message.sender,
        text: message.text,
        addedAt: receivedAt,
        seq: state.room.commentSeq,
      };
      return {
        ...state,
        room: {
          ...state.room,
          comments: [...state.room.comments, next].slice(-MAX_KEPT_COMMENTS),
          commentSeq: state.room.commentSeq + 1,
          answers,
        },
      };
    }
    case 'error': {
      const text = ERROR_MESSAGES[message.code];
      // If sending, mark as failed
      if (state.send.status === 'sending') {
        // 自動で送った絵が断られた(場面が先に進んだなど)ときは、何も出さずに戻る(判断 44)
        if (state.send.auto) return { ...state, send: { status: 'idle' } };
        return { ...state, send: { status: 'failed' } };
      }
      // 部屋の中で答えを送って断られたときは、入力欄の下に出す
      if (state.room !== null && ANSWER_ERRORS.has(message.code)) {
        return { ...state, room: { ...state.room, answerError: text } };
      }
      // Otherwise show error in entry (keep codeDigits)
      return {
        ...state,
        entry: { ...state.entry, error: text, pending: 'none' },
      };
    }

    // Ignore AI messages and others not relevant to this UI
    default:
      return state;
  }
}
