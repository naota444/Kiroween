import { toGameView } from '@doodle-nearby/core';
import type { GameView, ServerMessage } from '@doodle-nearby/core';
import type { AppAction, AppState } from './app-state.js';
import { INITIAL_STATE, reducer } from './app-state.js';
import { describe, expect, it } from 'vitest';

function apply(actions: AppAction[], start = INITIAL_STATE): AppState {
  return actions.reduce(reducer, start);
}

// ---------------------------------------------------------------------------
// Connection lifecycle
// ---------------------------------------------------------------------------

describe('connection lifecycle', () => {
  it('starts as connecting', () => {
    expect(INITIAL_STATE.connection).toBe('connecting');
  });

  it('transitions to open on connection_opened', () => {
    const s = apply([{ type: 'connection_opened' }]);
    expect(s.connection).toBe('open');
  });

  it('transitions to closed on connection_closed', () => {
    const s = apply([{ type: 'connection_opened' }, { type: 'connection_closed' }]);
    expect(s.connection).toBe('closed');
  });

  it('reset_connection goes back to connecting and keeps location', () => {
    const s = apply([
      { type: 'location_ready', geohash: 'xn76ur' },
      { type: 'connection_closed' },
      { type: 'reset_connection' },
    ]);
    expect(s.connection).toBe('connecting');
    expect(s.location).toEqual({ status: 'ready', geohash: 'xn76ur' });
    expect(s.room).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Entry → Room → Entry transition
// ---------------------------------------------------------------------------

describe('Entry → Room → Entry', () => {
  it('room_created sets up room skeleton with you:null', () => {
    const s = apply([
      { type: 'connection_opened' },
      {
        type: 'server_message',
        message: { type: 'room_created', roomId: 'r1', roomCode: '1234', mode: null },
      },
    ]);
    expect(s.room).not.toBeNull();
    expect(s.room?.roomCode).toBe('1234');
    expect(s.room?.you).toBeNull();
  });

  it('room_joined fills in identity after room_created', () => {
    const s = apply([
      {
        type: 'server_message',
        message: { type: 'room_created', roomId: 'r1', roomCode: '1234', mode: null },
      },
      {
        type: 'server_message',
        message: {
          type: 'room_joined',
          roomId: 'r1',
          roomCode: '1234',
          mode: null,
          you: { color: 'red', icon: 'cat' },
          participants: [{ color: 'red', icon: 'cat' }],
        },
      },
    ]);
    expect(s.room?.you).toEqual({ color: 'red', icon: 'cat' });
    expect(s.room?.participants).toHaveLength(1);
  });

  it('left_room returns to Entry', () => {
    const inRoom = apply([
      {
        type: 'server_message',
        message: { type: 'room_created', roomId: 'r1', roomCode: '1234', mode: null },
      },
    ]);
    const s = reducer(inRoom, { type: 'left_room' });
    expect(s.room).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// drawing_added deduplication and ordering
// ---------------------------------------------------------------------------

describe('drawing_added', () => {
  const inRoom: AppState = {
    ...INITIAL_STATE,
    room: {
      roomId: 'r1',
      roomCode: '1234',
      mode: null,
      game: null,
      you: { color: 'red', icon: 'cat' },
      participants: [{ color: 'red', icon: 'cat' }],
      drawings: [],
      comment: null,
      comments: [],
      commentSeq: 0,
      secret: null,
      answerError: null,
    },
  };

  it('adds drawings in seq order regardless of arrival order', () => {
    const s = apply(
      [
        {
          type: 'server_message',
          message: {
            type: 'drawing_added',
            roomId: 'r1',
            drawingId: 'd2',
            seq: 2,
            sender: { color: 'blue', icon: 'dog' },
            imageData: 'b64b',
            imageKey: null,
          },
        },
        {
          type: 'server_message',
          message: {
            type: 'drawing_added',
            roomId: 'r1',
            drawingId: 'd1',
            seq: 1,
            sender: { color: 'blue', icon: 'dog' },
            imageData: 'b64a',
            imageKey: null,
          },
        },
      ],
      inRoom,
    );
    expect(s.room?.drawings.map((d) => d.seq)).toEqual([1, 2]);
  });

  it('ignores duplicate drawingId', () => {
    const s = apply(
      [
        {
          type: 'server_message',
          message: {
            type: 'drawing_added',
            roomId: 'r1',
            drawingId: 'd1',
            seq: 1,
            sender: { color: 'blue', icon: 'dog' },
            imageData: 'b64a',
            imageKey: null,
          },
        },
        {
          type: 'server_message',
          message: {
            type: 'drawing_added',
            roomId: 'r1',
            drawingId: 'd1',
            seq: 1,
            sender: { color: 'blue', icon: 'dog' },
            imageData: 'b64a',
            imageKey: null,
          },
        },
      ],
      inRoom,
    );
    expect(s.room?.drawings).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// Error in entry — codeDigits preserved
// ---------------------------------------------------------------------------

describe('error handling', () => {
  it('shows error text in entry and keeps codeDigits', () => {
    const withDigits = apply([
      { type: 'keypad_digit', digit: '1' },
      { type: 'keypad_digit', digit: '2' },
    ]);
    const s = reducer(withDigits, {
      type: 'server_message',
      message: { type: 'error', code: 'room_not_found', message: 'not found' },
    });
    expect(s.entry.error).toBe("We couldn't find that room. Check the code and try again.");
    expect(s.entry.codeDigits).toBe('12');
  });

  it('marks send as failed when error arrives during sending', () => {
    const sending: AppState = { ...INITIAL_STATE, send: { status: 'sending' } };
    const s = reducer(sending, {
      type: 'server_message',
      message: {
        type: 'error',
        code: 'message_too_large',
        message: 'too large',
      },
    });
    expect(s.send.status).toBe('failed');
  });
});

// ---------------------------------------------------------------------------
// Room modes
// ---------------------------------------------------------------------------
describe('room modes', () => {
  const lobbyView = (version: number): GameView =>
    toGameView({ phase: 'lobby', version, involved: [] }, 1);
  const msg = (message: ServerMessage): AppAction => ({ type: 'server_message', message });
  const created = msg({ type: 'room_created', roomId: 'r1', roomCode: '1234', mode: 'story' });

  it('room_created stores the mode', () => {
    expect(apply([created]).room?.mode).toBe('story');
    expect(apply([created]).room?.game).toBeNull();
  });

  it('room_joined without a prior room_created stores the mode', () => {
    const s = apply([
      msg({
        type: 'room_joined',
        roomId: 'r1',
        roomCode: '1234',
        mode: 'whats_this',
        you: { color: 'red', icon: 'cat' },
        participants: [{ color: 'red', icon: 'cat' }],
      }),
    ]);
    expect(s.room?.mode).toBe('whats_this');
  });

  it('room_joined after room_created updates the mode', () => {
    const s = apply([
      created,
      msg({
        type: 'room_joined',
        roomId: 'r1',
        roomCode: '1234',
        mode: 'story',
        you: { color: 'red', icon: 'cat' },
        participants: [{ color: 'red', icon: 'cat' }],
      }),
    ]);
    expect(s.room?.mode).toBe('story');
  });

  it('a room without a mode keeps mode null and does not break', () => {
    const s = apply([msg({ type: 'room_created', roomId: 'r1', roomCode: '1234', mode: null })]);
    expect(s.room?.mode).toBeNull();
  });

  it('game_state is stored for the current room', () => {
    const s = apply([created, msg({ type: 'game_state', roomId: 'r1', view: lobbyView(0) })]);
    expect(s.room?.game).toEqual(lobbyView(0));
  });

  it('game_state for another room is ignored', () => {
    const s = apply([created, msg({ type: 'game_state', roomId: 'other', view: lobbyView(0) })]);
    expect(s.room?.game).toBeNull();
  });

  it('game_state with an older version is ignored, a newer one replaces', () => {
    const s1 = apply([created, msg({ type: 'game_state', roomId: 'r1', view: lobbyView(3) })]);
    const older = reducer(s1, msg({ type: 'game_state', roomId: 'r1', view: lobbyView(2) }));
    expect(older.room?.game?.version).toBe(3);
    const newer = reducer(s1, msg({ type: 'game_state', roomId: 'r1', view: lobbyView(4) }));
    expect(newer.room?.game?.version).toBe(4);
  });

  it('game_state outside a room is ignored', () => {
    const s = apply([msg({ type: 'game_state', roomId: 'r1', view: lobbyView(0) })]);
    expect(s.room).toBeNull();
  });
});
// ---------------------------------------------------------------------------
// ai_comment
// ---------------------------------------------------------------------------
describe('ai_comment', () => {
  const identity = { color: 'red', icon: 'cat' } as const;
  const inRoom = apply([
    {
      type: 'server_message',
      message: { type: 'room_created', roomId: 'r1', roomCode: '1234', mode: 'story' },
    },
    {
      type: 'server_message',
      message: {
        type: 'game_state',
        roomId: 'r1',
        view: toGameView({ phase: 'lobby', version: 1, involved: [] }, 1),
      },
    },
  ]);
  const comment = (roomId: string, text: string): AppAction => ({
    type: 'server_message',
    message: { type: 'ai_comment', roomId, text },
  });
  it('部屋に入った直後はコメントがない', () => {
    expect(inRoom.room?.comment).toBeNull();
  });
  it('現在の部屋のコメントを受け取る', () => {
    expect(apply([comment('r1', 'Nice cat!')], inRoom).room?.comment).toBe('Nice cat!');
  });
  it('コメントを受け取っても mode と game は残る', () => {
    const s = apply([comment('r1', 'Nice cat!')], inRoom);
    expect(s.room?.mode).toBe('story');
    expect(s.room?.game?.version).toBe(1);
  });
  it('game_state を受け取ってもコメントは残る', () => {
    const view = toGameView({ phase: 'lobby', version: 2, involved: [] }, 1);
    const s = apply(
      [
        comment('r1', 'hi'),
        { type: 'server_message', message: { type: 'game_state', roomId: 'r1', view } },
      ],
      inRoom,
    );
    expect(s.room?.comment).toBe('hi');
    expect(s.room?.game?.version).toBe(2);
  });
  it('新しいコメントで置き換わる', () => {
    const s = apply([comment('r1', 'one'), comment('r1', 'two')], inRoom);
    expect(s.room?.comment).toBe('two');
  });
  it('複数のボットが続けて話しても、部屋のコメントは最新の1件だけ', () => {
    const s = apply(
      [comment('r1', 'bot A'), comment('r1', 'bot B'), comment('r1', 'bot C')],
      inRoom,
    );
    expect(s.room?.comment).toBe('bot C');
  });
  it('別の部屋の roomId のコメントは無視する', () => {
    const s = apply([comment('r1', 'mine'), comment('other', 'theirs')], inRoom);
    expect(s.room?.comment).toBe('mine');
  });
  it('部屋に入っていないときは無視する', () => {
    const s = reducer(INITIAL_STATE, comment('r1', 'x'));
    expect(s).toBe(INITIAL_STATE);
  });
  it.each([
    ['left_room', { type: 'left_room' } as AppAction],
    ['room_left', { type: 'server_message', message: { type: 'room_left' } } as AppAction],
    ['reset_connection', { type: 'reset_connection' } as AppAction],
  ])('%s でコメント・mode・game がまとめて消える', (_name, leave) => {
    const withComment = apply([comment('r1', 'hello')], inRoom);
    expect(withComment.room?.comment).toBe('hello');
    const left = reducer(withComment, leave);
    expect(left.room).toBeNull();
    // 同じ部屋に入り直しても、前のコメントと game は出ない
    const again = apply(
      [
        {
          type: 'server_message',
          message: {
            type: 'room_joined',
            roomId: 'r1',
            roomCode: '1234',
            mode: 'story',
            you: identity,
            participants: [identity],
          },
        },
      ],
      left,
    );
    expect(again.room?.comment).toBeNull();
    expect(again.room?.game).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// whats_this: コメント・秘密の言葉・答えのエラー
// ---------------------------------------------------------------------------
describe('whats_this の答え', () => {
  const inRoom: AppState = apply([
    {
      type: 'server_message',
      message: {
        type: 'room_joined',
        roomId: 'r1',
        roomCode: '1234',
        mode: null,
        you: { color: 'red', icon: 'cat' },
        participants: [{ color: 'red', icon: 'cat' }],
      },
    },
  ]);
  const added = (id: string, text: string) =>
    ({
      type: 'comment_added',
      roomId: 'r1',
      commentId: id,
      drawingId: 'd1',
      sender: { color: 'blue', icon: 'dog' },
      text,
      correct: false,
    }) as const;
  it('comment_added は、受け取った時刻と通し番号を付けて、順に積む。同じ commentId は無視する', () => {
    const s = apply(
      [
        { type: 'server_message', message: added('c1', 'cat'), receivedAt: 1000 },
        { type: 'server_message', message: added('c2', 'dog'), receivedAt: 2000 },
        { type: 'server_message', message: added('c2', 'dog'), receivedAt: 3000 },
      ],
      inRoom,
    );
    expect(s.room?.comments.map((c) => [c.commentId, c.text, c.addedAt, c.seq])).toEqual([
      ['c1', 'cat', 1000, 0],
      ['c2', 'dog', 2000, 1],
    ]);
  });
  it('別の部屋の comment_added は無視する。保持は最大 20 件', () => {
    const other = apply(
      [{ type: 'server_message', message: { ...added('x', 'a'), roomId: 'other' } }],
      inRoom,
    );
    expect(other.room?.comments).toEqual([]);
    const many = apply(
      Array.from({ length: 25 }, (_, i) => ({
        type: 'server_message' as const,
        message: added(`c${i}`, 'a'),
        receivedAt: i,
      })),
      inRoom,
    );
    expect(many.room?.comments).toHaveLength(20);
    expect(many.room?.comments[0]?.commentId).toBe('c5');
  });
  it('game_secret は、ラウンドと言葉を保存する', () => {
    const s = apply(
      [
        {
          type: 'server_message',
          message: { type: 'game_secret', roomId: 'r1', round: 2, word: 'cat' },
        },
      ],
      inRoom,
    );
    expect(s.room?.secret).toEqual({ round: 2, word: 'cat' });
  });
  it('答えのエラー(invalid_word など)は入力欄の下に出し、次の game_state で消える。入口のエラーにはしない', () => {
    const failed = apply(
      [{ type: 'server_message', message: { type: 'error', code: 'invalid_word', message: 'x' } }],
      inRoom,
    );
    expect(failed.room?.answerError).toContain('does not fit');
    expect(failed.entry.error).toBeNull();
    const cleared = apply(
      [
        {
          type: 'server_message',
          message: {
            type: 'game_state',
            roomId: 'r1',
            view: toGameView({ phase: 'lobby', version: 1 } as never, 1),
          },
        },
      ],
      failed,
    );
    expect(cleared.room?.answerError).toBeNull();
  });
});
