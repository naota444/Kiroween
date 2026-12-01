import { describe, expect, it } from 'vitest';
import { createManualClock } from './clock.js';
import { GameService } from './game-service.js';
import { BANNED_WORDS } from './game/banned-words.js';
import { LOBBY, keys } from './game/test-support.js';
import { identityFromKey, playerKey } from './game/types.js';
import type { GameData } from './game/types.js';
import { MemoryRoomStore } from './memory-room-store.js';
import type { ErrorCode, ServerMessage } from './messages.js';
import { COMMENT_INTERVAL_MS, type RoomMode } from './room-modes.js';
import type { ConnectionState, Room } from './room-types.js';
import { createFakePorts, createSequentialIds } from './testing/room-service-fixture.js';

const START = 1_700_000_000_000;
const ROOM_ID = 'room1';

function makeRoom(humans: number): Room {
  return {
    roomId: ROOM_ID,
    roomCode: '1234',
    geohash: null,
    createdAt: START,
    expiresAt: START + 10_800_000,
    participants: keys(humans).map((k, i) => ({
      connectionId: `c${i + 1}`,
      identity: identityFromKey(k)!,
      joinedAt: START,
    })),
    game: LOBBY,
  };
}

/** 接続状態は、テストが持つ(lastCommentAt を受け取って、次の送信に渡す) */
type Client = { state: ConnectionState };

async function setup(mode: RoomMode, humans: number) {
  const store = new MemoryRoomStore();
  const ports = createFakePorts();
  const clock = createManualClock(START);
  const service = new GameService({
    store,
    ports,
    clock,
    random: () => 0,
    newId: createSequentialIds('id'),
    enabledModes: [mode],
  });
  await store.createRoom(makeRoom(humans), START);
  const clients: Client[] = Array.from({ length: humans }, (_, i) => ({
    state: { connectionId: `c${i + 1}`, geohash: null, roomId: ROOM_ID },
  }));
  await service.handle(clients[0]!.state, { type: 'game_start', roomId: ROOM_ID });
  const game = async () => (await store.getRoomById(ROOM_ID))?.game as GameData;
  /** この人の絵(drawing_submit の門番を通す) */
  const draw = async (c: Client) => {
    const gate = await service.gateDrawing(c.state, ROOM_ID);
    if (!gate.ok) throw new Error(`gate refused: ${gate.error}`);
    await gate.publish();
  };
  const say = async (c: Client, text: string) => {
    c.state = await service.handle(c.state, { type: 'comment_submit', roomId: ROOM_ID, text });
  };
  /** いまの場面の actors の中の、最初のクライアント */
  const actor = async (): Promise<Client> => {
    const g = await game();
    if (g.phase !== 'playing') throw new Error('not playing');
    const key = g.mode === 'whats_this' ? g.order[g.round - 1] : undefined;
    const room = await store.getRoomById(ROOM_ID);
    const p = room?.participants.find((x) => playerKey(x.identity) === key);
    return clients.find((c) => c.state.connectionId === p?.connectionId) as Client;
  };
  return { store, ports, clock, service, clients, game, draw, say, actor };
}

const errors = (messages: ServerMessage[]): ErrorCode[] =>
  messages.flatMap((m) => (m.type === 'error' ? [m.code] : []));
const added = (messages: ServerMessage[]) =>
  messages.flatMap((m) => (m.type === 'comment_added' ? [m] : []));
const secrets = (messages: ServerMessage[]) =>
  messages.flatMap((m) => (m.type === 'game_secret' ? [m] : []));

/** whats_this を、人 humans 人で始め、出題者が絵を出した(推測の場面)ところまで進める */
async function guessing(humans: number) {
  const env = await setup('whats_this', humans);
  const drawer = await env.actor();
  await env.draw(drawer);
  const guessers = env.clients.filter((c) => c !== drawer);
  return { ...env, drawer, guessers };
}

describe('GameService: whats_this の答え', () => {
  it('Start のとき、秘密の言葉は、出題者の接続だけに game_secret で届く', async () => {
    const env = await setup('whats_this', 3);
    const g = (await env.game()) as Extract<GameData, { phase: 'playing'; mode: 'whats_this' }>;
    const drawer = await env.actor();
    const all = env.clients.map((c) => secrets(env.ports.messagesTo(c.state.connectionId)));
    const mine = secrets(env.ports.messagesTo(drawer.state.connectionId));
    expect(mine).toEqual([{ type: 'game_secret', roomId: ROOM_ID, round: 1, word: g.secretWord }]);
    expect(all.flat()).toHaveLength(1);
    // game_state のどこにも、秘密の言葉は出ない
    for (const sent of env.ports.sent) {
      if (sent.message.type === 'game_state') {
        expect(JSON.stringify(sent.message)).not.toContain('"word"');
      }
    }
  });

  it('出題者が絵を出す前の答えと、出題者の答えは wrong_phase', async () => {
    const env = await setup('whats_this', 3);
    const drawer = await env.actor();
    const other = env.clients.find((c) => c !== drawer)!;
    await env.say(other, 'cat');
    expect(errors(env.ports.messagesTo(other.state.connectionId))).toEqual(['wrong_phase']);
    await env.draw(drawer);
    env.ports.clear();
    await env.say(drawer, 'cat');
    expect(errors(env.ports.messagesTo(drawer.state.connectionId))).toEqual(['wrong_phase']);
    expect(added(env.ports.sent.map((s) => s.message))).toEqual([]);
  });

  it('間違いの答えは、全員(送信者にも)に comment_added で届き、状態は変わらず、保存もされない', async () => {
    const env = await guessing(3);
    const before = await env.game();
    const guesser = env.guessers[0]!;
    env.ports.clear();
    await env.say(guesser, 'zzzzz');
    const g = before as Extract<GameData, { phase: 'playing'; mode: 'whats_this' }>;
    for (const c of env.clients) {
      const got = added(env.ports.messagesTo(c.state.connectionId));
      expect(got).toHaveLength(1);
      expect(got[0]).toMatchObject({
        roomId: ROOM_ID,
        drawingId: g.roundDrawingId,
        text: 'zzzzz',
        sender: identityFromKey(
          playerKey(
            (await env.store.getRoomById(ROOM_ID))!.participants.find(
              (p) => p.connectionId === guesser.state.connectionId,
            )!.identity,
          ),
        ),
      });
      expect(got[0]).not.toHaveProperty('connectionId');
    }
    expect(await env.game()).toEqual(before);
    expect(JSON.stringify(await env.store.listDrawings(ROOM_ID))).not.toContain('zzzzz');
    expect(guesser.state.lastCommentAt).toBe(START);
  });

  it('正解: 答えが全員に届き、2人に +1 点、答えが公開され、次の出題者だけに game_secret が届く', async () => {
    const env = await guessing(3);
    const g = (await env.game()) as Extract<GameData, { phase: 'playing'; mode: 'whats_this' }>;
    const first = env.drawer;
    env.ports.clear();
    await env.say(env.guessers[0]!, g.secretWord);
    const after = (await env.game()) as Extract<GameData, { phase: 'playing'; mode: 'whats_this' }>;
    expect(after.round).toBe(2);
    expect(Object.values(after.scores).sort()).toEqual([0, 1, 1]);
    const view = env.ports
      .messagesTo(first.state.connectionId)
      .flatMap((m) => (m.type === 'game_state' ? [m.view] : []))
      .at(-1);
    expect(view?.reveal?.word).toBe(g.secretWord);
    // 次の出題者だけが、新しい秘密の言葉を受け取る
    const nextDrawer = await env.actor();
    expect(nextDrawer).not.toBe(first);
    for (const c of env.clients) {
      const got = secrets(env.ports.messagesTo(c.state.connectionId));
      expect(got).toHaveLength(c === nextDrawer ? 1 : 0);
    }
  });

  it('同時の2つの正解は、最初の1つだけが勝つ(Property 7、13)', async () => {
    const env = await guessing(3);
    const g = (await env.game()) as Extract<GameData, { phase: 'playing'; mode: 'whats_this' }>;
    const [a, b] = env.guessers as [Client, Client];
    await Promise.all([env.say(a, g.secretWord), env.say(b, g.secretWord)]);
    const after = (await env.game()) as Extract<GameData, { phase: 'playing'; mode: 'whats_this' }>;
    expect(after.round).toBe(2);
    expect(Object.values(after.scores).reduce((x, y) => x + y, 0)).toBe(2);
    const refused = [a, b].filter(
      (c) => errors(env.ports.messagesTo(c.state.connectionId)).length > 0,
    );
    expect(refused).toHaveLength(1);
  });

  it('全ラウンドが終わると finished になり、点数が結果に出る', async () => {
    const env = await setup('whats_this', 2);
    for (let round = 0; round < 2; round += 1) {
      const drawer = await env.actor();
      await env.draw(drawer);
      const g = (await env.game()) as Extract<GameData, { phase: 'playing'; mode: 'whats_this' }>;
      const guesser = env.clients.find((c) => c !== drawer)!;
      env.clock.advance(COMMENT_INTERVAL_MS);
      await env.say(guesser, g.secretWord);
    }
    const final = await env.game();
    expect(final.phase).toBe('finished');
    expect(final.phase === 'finished' && final.result.scores).toBeTruthy();
    expect(final.phase === 'finished' && final.result.winners).toHaveLength(2);
  });
});

describe('GameService: Comment の制限(要件 8)', () => {
  it('2秒より前は rate_limited で、記録は更新しない。2秒ちょうどなら受け付ける', async () => {
    const env = await guessing(3);
    const guesser = env.guessers[0]!;
    await env.say(guesser, 'one');
    expect(guesser.state.lastCommentAt).toBe(START);
    env.clock.advance(COMMENT_INTERVAL_MS - 1);
    env.ports.clear();
    await env.say(guesser, 'two');
    expect(errors(env.ports.messagesTo(guesser.state.connectionId))).toEqual(['rate_limited']);
    expect(added(env.ports.messagesTo('c1').concat(env.ports.messagesTo('c2')))).toEqual([]);
    expect(guesser.state.lastCommentAt).toBe(START);
    env.clock.advance(1);
    await env.say(guesser, 'three');
    expect(added(env.ports.messagesTo(guesser.state.connectionId)).map((m) => m.text)).toEqual([
      'three',
    ]);
    expect(guesser.state.lastCommentAt).toBe(START + COMMENT_INTERVAL_MS);
  });

  it('連投制限は、接続ごと(別の人は、すぐに送れる)', async () => {
    const env = await guessing(3);
    const [a, b] = env.guessers as [Client, Client];
    await env.say(a, 'one');
    env.ports.clear();
    await env.say(b, 'two');
    expect(errors(env.ports.messagesTo(b.state.connectionId))).toEqual([]);
  });

  it('20文字までは受け付け、21文字は invalid_field(短くして受け付けない)。絵文字は1文字', async () => {
    const env = await guessing(3);
    const guesser = env.guessers[0]!;
    await env.say(guesser, 'あ'.repeat(20));
    expect(guesser.state.lastCommentAt).toBe(START);
    env.clock.advance(COMMENT_INTERVAL_MS);
    env.ports.clear();
    await env.say(guesser, 'あ'.repeat(21));
    expect(errors(env.ports.messagesTo(guesser.state.connectionId))).toEqual(['invalid_field']);
    expect(guesser.state.lastCommentAt).toBe(START);
    await env.say(guesser, '\u{1F600}'.repeat(20));
    expect(errors(env.ports.messagesTo(guesser.state.connectionId))).toEqual(['invalid_field']);
    await env.say(guesser, '\u{1F600}'.repeat(20));
  });

  it('空、空白だけ、制御文字だけは invalid_field。改行と連続する空白は整形される', async () => {
    const env = await guessing(3);
    const guesser = env.guessers[0]!;
    for (const text of ['', '   ', '\n\t\u0007']) {
      env.ports.clear();
      await env.say(guesser, text);
      expect(errors(env.ports.messagesTo(guesser.state.connectionId))).toEqual(['invalid_field']);
    }
    env.ports.clear();
    await env.say(guesser, '  ab \n  cd  ');
    expect(added(env.ports.messagesTo('c1')).map((m) => m.text)).toEqual(['ab cd']);
  });

  it('禁止語は comment_blocked: 配信も保存もせず、記録も更新しない', async () => {
    const env = await guessing(3);
    const guesser = env.guessers[0]!;
    const bad = BANNED_WORDS[0]!;
    env.ports.clear();
    await env.say(guesser, `x ${bad} y`);
    expect(errors(env.ports.messagesTo(guesser.state.connectionId))).toEqual(['comment_blocked']);
    expect(JSON.stringify(env.ports.sent)).not.toContain(bad);
    expect(guesser.state.lastCommentAt).toBeUndefined();
    expect(added(env.ports.sent.map((s) => s.message))).toEqual([]);
  });

  it('whats_this と picture_chain 以外のモード、lobby、finished では wrong_phase', async () => {
    for (const mode of ['story', 'theme_contest', 'find_the_one'] as const) {
      const env = await setup(mode, 2);
      env.ports.clear();
      await env.say(env.clients[0]!, 'hello');
      expect(errors(env.ports.messagesTo('c1'))).toEqual(['wrong_phase']);
    }
    // lobby
    const store = new MemoryRoomStore();
    const ports = createFakePorts();
    const service = new GameService({ store, ports, clock: createManualClock(START) });
    await store.createRoom(makeRoom(2), START);
    await service.handle(
      { connectionId: 'c1', geohash: null, roomId: ROOM_ID },
      { type: 'comment_submit', roomId: ROOM_ID, text: 'hi' },
    );
    expect(errors(ports.messagesTo('c1'))).toEqual(['wrong_phase']);
  });

  it('参加者でない接続、別の部屋の接続状態は invalid_field', async () => {
    const env = await guessing(3);
    env.ports.clear();
    await env.service.handle(
      { connectionId: 'stranger', geohash: null, roomId: ROOM_ID },
      { type: 'comment_submit', roomId: ROOM_ID, text: 'hi' },
    );
    await env.service.handle(
      { connectionId: 'c1', geohash: null, roomId: null },
      { type: 'comment_submit', roomId: ROOM_ID, text: 'hi' },
    );
    expect(errors(env.ports.messagesTo('stranger'))).toEqual(['invalid_field']);
    expect(errors(env.ports.messagesTo('c1'))).toEqual(['invalid_field']);
  });
});

describe('GameService: picture_chain の言葉', () => {
  async function chainUntilLastWord() {
    const env = await setup('picture_chain', 2);
    const view = async () => {
      const g = await env.game();
      return g.phase === 'playing' && g.mode === 'picture_chain' ? g : null;
    };
    const who = async (): Promise<Client> => {
      const g = (await view())!;
      const answerer =
        g.step === 'word' ? g.order[(g.cursor + 1) % g.order.length] : g.order[g.cursor];
      const room = await env.store.getRoomById(ROOM_ID);
      const p = room?.participants.find((x) => playerKey(x.identity) === answerer);
      return env.clients.find((c) => c.state.connectionId === p?.connectionId)!;
    };
    await env.draw(await who()); // 1人目の絵
    env.clock.advance(COMMENT_INTERVAL_MS);
    await env.say(await who(), 'りんご'); // 2人目が、1枚目の言葉を答える(最初の言葉は何でもよい)
    await env.draw(await who()); // 2人目の絵
    return { ...env, who, view };
  }

  it('2人で最後まで進む。言葉は game_state の panels で配られ、comment_added は送られない', async () => {
    const env = await chainUntilLastWord();
    const last = await env.who();
    env.clock.advance(COMMENT_INTERVAL_MS);
    env.ports.clear();
    await env.say(last, 'ごりら');
    const final = await env.game();
    expect(final.phase).toBe('finished');
    expect(final.phase === 'finished' && final.result.words).toEqual(['りんご', 'ごりら']);
    const view = env.ports
      .messagesTo('c1')
      .flatMap((m) => (m.type === 'game_state' ? [m.view] : []))
      .at(-1);
    expect(view?.panels.map((p) => p.word)).toEqual(['りんご', 'ごりら']);
    expect(added(env.ports.sent.map((s) => s.message))).toEqual([]);
  });

  it('受け付けた言葉は、全員の game_state(panels[].word)に同じ内容で届く', async () => {
    const env = await chainUntilLastWord();
    for (const c of env.clients) {
      const view = env.ports
        .messagesTo(c.state.connectionId)
        .flatMap((m) => (m.type === 'game_state' ? [m.view] : []))
        .at(-1);
      expect(view?.panels.map((p) => p.word)).toEqual(['りんご', null]);
      expect(view?.hint).toBe('ご');
    }
  });
  it('ヒントと合わない言葉は invalid_word で、状態は変わらず、もう一度送れる', async () => {
    const env = await chainUntilLastWord();
    const last = await env.who();
    const before = await env.game();
    env.clock.advance(COMMENT_INTERVAL_MS);
    env.ports.clear();
    await env.say(last, 'ばなな');
    expect(errors(env.ports.messagesTo(last.state.connectionId))).toEqual(['invalid_word']);
    expect(await env.game()).toEqual(before);
    env.clock.advance(COMMENT_INTERVAL_MS);
    await env.say(last, 'ごりら');
    expect((await env.game()).phase).toBe('finished');
  });

  it('言葉にも、同じ長さ・連投・禁止語の制限が効く', async () => {
    const env = await chainUntilLastWord();
    const last = await env.who();
    env.clock.advance(COMMENT_INTERVAL_MS);
    env.ports.clear();
    await env.say(last, 'ご'.repeat(21));
    await env.say(last, `ご${BANNED_WORDS[0]}`);
    expect(errors(env.ports.messagesTo(last.state.connectionId))).toEqual([
      'invalid_field',
      'comment_blocked',
    ]);
    expect((await env.game()).phase).toBe('playing');
  });

  it('答える人でない人の言葉は wrong_phase', async () => {
    const env = await setup('picture_chain', 2);
    const g = (await env.game()) as Extract<GameData, { phase: 'playing'; mode: 'picture_chain' }>;
    expect(g.step).toBe('draw');
    env.ports.clear();
    await env.say(env.clients[0]!, 'りんご');
    expect(errors(env.ports.messagesTo('c1'))).toEqual(['wrong_phase']);
  });
});
