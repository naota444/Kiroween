import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { toGameView } from './game/view.js';
import { COMMENT_MAX_CHARS, ROOM_MODES } from './room-modes.js';
import {
  MAX_COMMENT_SUBMIT_CHARS,
  PARTICIPANT_COLORS,
  PARTICIPANT_ICONS,
  type ClientMessage,
  type GameView,
  type ServerMessage,
} from './messages.js';
import { parseClientMessage, parseServerMessage } from './parser.js';

const sender = { color: 'red', icon: 'cat' } as const;
const lobbyView = (version = 0): GameView =>
  toGameView({ phase: 'lobby', version, involved: [] }, 1);

const validClient: Record<string, unknown>[] = [
  { type: 'game_start', roomId: 'r1' },
  { type: 'game_skip', roomId: 'r1' },
  { type: 'game_stay', roomId: 'r1' },
  { type: 'comment_submit', roomId: 'r1', text: 'ねこ' },
  { type: 'vote_submit', roomId: 'r1', drawingId: 'd1' },
];

const validServer: Record<string, unknown>[] = [
  { type: 'game_state', roomId: 'r1', view: lobbyView() },
  { type: 'game_secret', roomId: 'r1', round: 1, word: 'ねこ' },
  {
    type: 'comment_added',
    roomId: 'r1',
    commentId: 'c1',
    drawingId: 'd1',
    sender,
    text: 'かわいい',
    correct: false,
  },
  {
    type: 'comment_added',
    roomId: 'r1',
    commentId: 'c2',
    drawingId: 'd1',
    sender,
    text: 'cat',
    correct: true,
  },
  { type: 'room_created', roomId: 'r1', roomCode: '0427', mode: 'whats_this' },
  { type: 'room_created', roomId: 'r1', roomCode: '0427', mode: null },
];

describe('ゲーム用メッセージ(例)', () => {
  it.each(validClient)('クライアント: 有効な例を受理する %j', (msg) => {
    expect(parseClientMessage(JSON.stringify(msg))).toEqual({ ok: true, value: msg });
  });

  it.each(validServer)('サーバー: 有効な例を受理する %j', (msg) => {
    expect(parseServerMessage(JSON.stringify(msg))).toEqual({ ok: true, value: msg });
  });

  it('必須フィールドなしは missing_field', () => {
    for (const msg of validClient) {
      const rest = Object.fromEntries(Object.entries(msg).filter(([key]) => key !== 'roomId'));
      const r = parseClientMessage(JSON.stringify(rest));
      expect(r.ok === false && r.error.code).toBe('missing_field');
    }
    const noText = parseClientMessage(JSON.stringify({ type: 'comment_submit', roomId: 'r1' }));
    expect(noText.ok === false && noText.error.code).toBe('missing_field');
    const noMode = parseServerMessage(
      JSON.stringify({ type: 'room_created', roomId: 'r1', roomCode: '0427' }),
    );
    expect(noMode.ok === false && noMode.error.code).toBe('missing_field');
    const noView = parseServerMessage(JSON.stringify({ type: 'game_state', roomId: 'r1' }));
    expect(noView.ok === false && noView.error.code).toBe('missing_field');
    const noHumans = Object.fromEntries(
      Object.entries(lobbyView()).filter(([key]) => key !== 'humans'),
    );
    const noHumansMessage = parseServerMessage(
      JSON.stringify({ type: 'game_state', roomId: 'r1', view: noHumans }),
    );
    expect(noHumansMessage.ok === false && noHumansMessage.error.code).toBe('missing_field');
  });

  it('不正な値は invalid_field', () => {
    const cases: [string, Record<string, unknown>][] = [
      ['client', { type: 'comment_submit', roomId: 'r1', text: '' }],
      [
        'client',
        { type: 'comment_submit', roomId: 'r1', text: 'あ'.repeat(MAX_COMMENT_SUBMIT_CHARS + 1) },
      ],
      ['client', { type: 'comment_submit', roomId: 'r1', text: 1 }],
      ['client', { type: 'vote_submit', roomId: 'r1', drawingId: 1 }],
      ['client', { type: 'game_start', roomId: 1 }],
      ['server', { type: 'room_created', roomId: 'r1', roomCode: '0427', mode: 'unknown' }],
      ['server', { type: 'game_state', roomId: 'r1', view: { ...lobbyView(), mode: 'unknown' } }],
      ['server', { type: 'game_state', roomId: 'r1', view: { ...lobbyView(), phase: 'x' } }],
      ['server', { type: 'game_state', roomId: 'r1', view: lobbyView(-1) }],
      ['server', { type: 'game_state', roomId: 'r1', view: { ...lobbyView(), humans: -1 } }],
      ['server', { type: 'game_state', roomId: 'r1', view: { ...lobbyView(), humans: 1.5 } }],
      ['server', { type: 'game_state', roomId: 'r1', view: { ...lobbyView(), humans: '2' } }],
      ['server', { type: 'game_secret', roomId: 'r1', round: 0, word: 'ねこ' }],
      [
        'server',
        {
          type: 'comment_added',
          roomId: 'r1',
          commentId: 'c1',
          drawingId: 'd1',
          sender,
          text: 'あ'.repeat(COMMENT_MAX_CHARS + 1),
        },
      ],
    ];
    for (const [side, msg] of cases) {
      const raw = JSON.stringify(msg);
      const r = side === 'client' ? parseClientMessage(raw) : parseServerMessage(raw);
      expect(r.ok === false && r.error.code, raw).toBe('invalid_field');
    }
  });

  it('comment_submit は 200 文字ちょうどまで受理する', () => {
    const text = 'あ'.repeat(MAX_COMMENT_SUBMIT_CHARS);
    const r = parseClientMessage(JSON.stringify({ type: 'comment_submit', roomId: 'r1', text }));
    expect(r.ok).toBe(true);
  });

  it('反対方向は unknown_type', () => {
    for (const msg of validClient) {
      const r = parseServerMessage(JSON.stringify(msg));
      expect(r.ok === false && r.error.code).toBe('unknown_type');
    }
    for (const msg of validServer.slice(0, 3)) {
      const r = parseClientMessage(JSON.stringify(msg));
      expect(r.ok === false && r.error.code).toBe('unknown_type');
    }
  });

  it('未知のフィールドは捨てる(game_state の view の中も)', () => {
    const r = parseServerMessage(
      JSON.stringify({
        type: 'game_state',
        roomId: 'r1',
        extra: 1,
        view: { ...lobbyView(3), secret: 'x', secretWord: 'ねこ' },
      }),
    );
    expect(r).toEqual({
      ok: true,
      value: {
        type: 'game_state',
        roomId: 'r1',
        view: lobbyView(3),
      },
    });
    const c = parseClientMessage(JSON.stringify({ type: 'game_start', roomId: 'r1', extra: 1 }));
    expect(c).toEqual({ ok: true, value: { type: 'game_start', roomId: 'r1' } });
  });

  it('comment_added の correct: ないものは false として読む(古いサーバー)。真偽値以外は invalid_field', () => {
    const base = {
      type: 'comment_added',
      roomId: 'r1',
      commentId: 'c1',
      drawingId: 'd1',
      sender: { color: 'red', icon: 'cat' },
      text: 'cat',
    };
    expect(parseServerMessage(JSON.stringify(base))).toEqual({
      ok: true,
      value: { ...base, correct: false },
    });
    for (const correct of ['true', 1, null, {}]) {
      const r = parseServerMessage(JSON.stringify({ ...base, correct }));
      expect(r.ok === false && r.error.code).toBe('invalid_field');
    }
  });
  it('新しいエラーコードを error メッセージで受理する', () => {
    for (const code of [
      'rate_limited',
      'comment_blocked',
      'wrong_phase',
      'invalid_word',
      'not_enough_players',
      'game_in_progress',
    ]) {
      const r = parseServerMessage(JSON.stringify({ type: 'error', code, message: 'x' }));
      expect(r.ok, code).toBe(true);
    }
  });
});

// Feature: room-modes, Property 17: ゲーム用メッセージのラウンドトリップ
describe('Property 17: ゲーム用メッセージのラウンドトリップ', () => {
  const NUM_RUNS = 100;
  const id = fc.string({ minLength: 1, maxLength: 20 });
  const identity = fc.record({
    color: fc.constantFrom(...PARTICIPANT_COLORS),
    icon: fc.constantFrom(...PARTICIPANT_ICONS),
  });
  const clientCases: [string, fc.Arbitrary<ClientMessage>][] = [
    ['game_start', fc.record({ type: fc.constant('game_start' as const), roomId: id })],
    ['game_skip', fc.record({ type: fc.constant('game_skip' as const), roomId: id })],
    ['game_stay', fc.record({ type: fc.constant('game_stay' as const), roomId: id })],
    [
      'comment_submit',
      fc.record({
        type: fc.constant('comment_submit' as const),
        roomId: id,
        text: fc.string({ minLength: 1, maxLength: 50 }),
      }),
    ],
    [
      'vote_submit',
      fc.record({ type: fc.constant('vote_submit' as const), roomId: id, drawingId: id }),
    ],
  ];
  const serverCases: [string, fc.Arbitrary<ServerMessage>][] = [
    [
      'game_state',
      fc.record({
        type: fc.constant('game_state' as const),
        roomId: id,
        view: fc
          .tuple(
            fc.option(fc.constantFrom(...ROOM_MODES), { nil: null }),
            fc.integer({ min: 0, max: 1_000_000 }),
          )
          .map(([mode, version]): GameView => ({ ...lobbyView(version), mode })),
      }),
    ],
    [
      'game_secret',
      fc.record({
        type: fc.constant('game_secret' as const),
        roomId: id,
        round: fc.integer({ min: 1, max: 100 }),
        word: fc.string({ minLength: 1, maxLength: 40 }),
      }),
    ],
    [
      'comment_added',
      fc.record({
        type: fc.constant('comment_added' as const),
        roomId: id,
        commentId: id,
        drawingId: id,
        sender: identity,
        text: fc.string({ minLength: 1, maxLength: COMMENT_MAX_CHARS }),
        correct: fc.boolean(),
      }),
    ],
  ];

  it.each(clientCases)('%s: クライアント向けにラウンドトリップする', (_name, arb) => {
    fc.assert(
      fc.property(arb, (msg) => {
        expect(parseClientMessage(JSON.stringify(msg))).toEqual({ ok: true, value: msg });
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it.each(serverCases)('%s: サーバー向けにラウンドトリップする', (_name, arb) => {
    fc.assert(
      fc.property(arb, (msg) => {
        expect(parseServerMessage(JSON.stringify(msg))).toEqual({ ok: true, value: msg });
      }),
      { numRuns: NUM_RUNS },
    );
  });
});

describe('審査員(judging と result.judge)のメッセージ', () => {
  const finishedView = (): Record<string, unknown> => ({
    ...toGameView(
      {
        phase: 'finished',
        mode: 'theme_contest',
        version: 7,
        involved: ['red:cat', 'blue:dog'],
        result: {
          winners: ['red:cat'],
          scores: null,
          tally: { d1: 1, d2: 1 },
          panels: null,
          words: null,
          links: null,
          judge: { winner: 'red:cat', reason: 'Nice colors!' },
        },
      },
      2,
    ),
  });
  const send = (view: unknown) =>
    parseServerMessage(JSON.stringify({ type: 'game_state', roomId: 'r1', view }));
  it('judging の場面の view と、judge つきの結果を往復できる', () => {
    const judging = toGameView(
      {
        phase: 'playing',
        version: 5,
        involved: ['red:cat', 'blue:dog'],
        stepStartedAt: 1000,
        order: ['red:cat', 'blue:dog'],
        mode: 'theme_contest',
        step: 'judging',
        prompt: 'a cat',
        drawings: { 'red:cat': 'd1', 'blue:dog': 'd2' },
        votes: { 'red:cat': 'd2', 'blue:dog': 'd1' },
      },
      2,
    );
    expect(judging.step).toBe('judging');
    expect(send(judging)).toMatchObject({ ok: true, value: { view: { step: 'judging' } } });
    const done = finishedView();
    expect(send(done)).toEqual({
      ok: true,
      value: { type: 'game_state', roomId: 'r1', view: done },
    });
  });
  it('judge が欠けている(古い部屋)か null のときは null として受理し、形が違うと拒否する', () => {
    const base = finishedView() as { result: Record<string, unknown> };
    const withoutJudge = { ...base, result: { ...base.result, judge: undefined } };
    const accepted = send(withoutJudge);
    expect(accepted).toMatchObject({ ok: true, value: { view: { result: { judge: null } } } });
    for (const bad of [
      'x',
      { winner: 1, reason: 'a' },
      { winner: 'red:cat' },
      { winner: 'red:cat', reason: 'a'.repeat(101) },
    ]) {
      const result = send({ ...base, result: { ...base.result, judge: bad } });
      expect(result.ok === false && result.error.code).toBe('invalid_field');
    }
  });
});

describe('部屋の流れ(プレイテスト 3)のメッセージ', () => {
  const stayer = { color: 'blue', icon: 'dog' } as const;
  it('game_stay は roomId だけ。ないと missing_field、空は invalid_field', () => {
    const missing = parseClientMessage(JSON.stringify({ type: 'game_stay' }));
    expect(missing.ok === false && missing.error.code).toBe('missing_field');
    const bad = parseClientMessage(JSON.stringify({ type: 'game_stay', roomId: 1 }));
    expect(bad.ok === false && bad.error.code).toBe('invalid_field');
  });
  it('game_state の stay を往復できる。欠けていれば空として読む。形が違えば invalid_field', () => {
    const view: GameView = { ...lobbyView(3), stay: [stayer] };
    const msg: ServerMessage = { type: 'game_state', roomId: 'r1', view };
    expect(parseServerMessage(JSON.stringify(msg))).toEqual({ ok: true, value: msg });
    const { stay: _stay, ...old } = view;
    void _stay;
    const read = parseServerMessage(JSON.stringify({ ...msg, view: old }));
    expect(read.ok && read.value.type === 'game_state' && read.value.view.stay).toEqual([]);
    const bad = parseServerMessage(JSON.stringify({ ...msg, view: { ...view, stay: [1] } }));
    expect(bad.ok === false && bad.error.code).toBe('invalid_field');
  });
  it('room_list の inGame を往復できる。ない、または真偽値でなければ invalid', () => {
    const room = { roomId: 'r1', roomCode: '1234', geohash: 'xn76ur', participantCount: 2 };
    const ok: ServerMessage = {
      type: 'room_list',
      rooms: [
        { ...room, sameHash: true, inGame: true },
        { ...room, roomId: 'r2', sameHash: false, inGame: false },
      ],
    };
    expect(parseServerMessage(JSON.stringify(ok))).toEqual({ ok: true, value: ok });
    const noField = parseServerMessage(
      JSON.stringify({ type: 'room_list', rooms: [{ ...room, sameHash: true }] }),
    );
    expect(noField.ok).toBe(false);
    const notBool = parseServerMessage(
      JSON.stringify({ type: 'room_list', rooms: [{ ...room, sameHash: true, inGame: 'yes' }] }),
    );
    expect(notBool.ok === false && notBool.error.code).toBe('invalid_field');
  });
});
