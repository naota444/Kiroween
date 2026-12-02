import { describe, expect, it } from 'vitest';
import { MockAiWordReader } from './ai-word-reader.js';
import { createManualClock } from './clock.js';
import { GameService } from './game-service.js';
import { LOBBY, keys } from './game/test-support.js';
import { identityFromKey } from './game/types.js';
import type { GameData } from './game/types.js';
import { MemoryRoomStore } from './memory-room-store.js';
import type { ErrorCode, ServerMessage } from './messages.js';
import { SKIP_AFTER_MS, type RoomMode } from './room-modes.js';
import type { ConnectionState, DrawingImage, Room } from './room-types.js';
import { createFakePorts, createSequentialIds } from './testing/room-service-fixture.js';

// プレイテスト 3: 自動スキップのサーバー側(Property 29)と、もう1回(Stay。Property 31)
const START = 1_700_000_000_000;
const ROOM_ID = 'room1';
const GEOHASH = 'xn76cy';
const EXPIRES = START + 10_800_000;
const IMAGE: DrawingImage = { imageData: 'AAAA', imageKey: null };

function makeRoom(humans: number): Room {
  return {
    roomId: ROOM_ID,
    roomCode: '1234',
    geohash: GEOHASH,
    createdAt: START,
    expiresAt: EXPIRES,
    participants: keys(humans).map((k, i) => ({
      connectionId: `c${i + 1}`,
      identity: identityFromKey(k)!,
      joinedAt: START,
    })),
    game: LOBBY,
  };
}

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
    aiWordReader: new MockAiWordReader(),
  });
  await store.createRoom(makeRoom(humans), START);
  const conn = (n: number): ConnectionState => ({
    connectionId: `c${n}`,
    geohash: GEOHASH,
    roomId: ROOM_ID,
  });
  const skip = (n: number) => service.handle(conn(n), { type: 'game_skip', roomId: ROOM_ID });
  const stay = (n: number) => service.handle(conn(n), { type: 'game_stay', roomId: ROOM_ID });
  const start = () => service.handle(conn(1), { type: 'game_start', roomId: ROOM_ID });
  const game = async () => (await store.getRoomById(ROOM_ID))?.game as GameData;
  const room = async () => (await store.getRoomById(ROOM_ID)) as Room;
  const errorsOf = (): ErrorCode[] =>
    ports.sent.flatMap((s) => (s.message.type === 'error' ? [s.message.code] : []));
  return { store, ports, clock, service, conn, skip, stay, start, game, room, errorsOf };
}
type Env = Awaited<ReturnType<typeof setup>>;

/** story を始め、45 秒ずつ待って、4コマを全部スキップして finished にする */
async function finishStory(env: Env) {
  await env.start();
  for (let i = 0; i < 4; i += 1) {
    env.clock.advance(SKIP_AFTER_MS);
    await env.skip(1);
  }
  expect(await env.game()).toMatchObject({ phase: 'finished' });
}

const gameStates = (messages: ServerMessage[]) =>
  messages.flatMap((m) => (m.type === 'game_state' ? [m.view] : []));

describe('自動スキップ: サーバー側(Property 29)', () => {
  it('45 秒たつ前の game_skip は、状態を変えず、エラーも送らない', async () => {
    const env = await setup('story', 3);
    await env.start();
    env.ports.clear();
    env.clock.advance(SKIP_AFTER_MS - 1);
    await env.skip(2);
    expect(env.ports.sent).toEqual([]);
    expect(await env.game()).toMatchObject({ version: 1, cursor: 0 });
  });

  it('同じ場面への2通は、場面を1回だけ進める(同時でも、あとからでも)。エラーは出ない', async () => {
    const env = await setup('story', 3);
    await env.start();
    env.clock.advance(SKIP_AFTER_MS);
    env.ports.clear();
    await Promise.all([env.skip(1), env.skip(2), env.skip(3)]);
    expect(await env.game()).toMatchObject({ version: 2, cursor: 1 });
    await env.skip(2); // 新しい場面は、まだ 45 秒たっていない
    expect(await env.game()).toMatchObject({ version: 2, cursor: 1 });
    expect(env.errorsOf()).toEqual([]);
    // 全員に、場面が進んだ game_state が1回ずつ届く
    for (const id of ['c1', 'c2', 'c3']) {
      expect(gameStates(env.ports.messagesTo(id))).toHaveLength(1);
    }
  });

  it('参加者でない接続の game_skip は、今までどおり invalid_field', async () => {
    const env = await setup('story', 2);
    await env.start();
    env.clock.advance(SKIP_AFTER_MS);
    env.ports.clear();
    await env.service.handle(
      { connectionId: 'stranger', geohash: null, roomId: ROOM_ID },
      { type: 'game_skip', roomId: ROOM_ID },
    );
    expect(env.errorsOf()).toEqual(['invalid_field']);
  });

  it('lobby と finished での game_skip は、何も返さない', async () => {
    const env = await setup('story', 2);
    env.ports.clear();
    await env.skip(1);
    expect(env.ports.sent).toEqual([]);
    await finishStory(env);
    env.ports.clear();
    env.clock.advance(SKIP_AFTER_MS);
    await env.skip(2);
    expect(env.ports.sent).toEqual([]);
  });

  it('picture_chain の naming でも、45 秒後の game_skip で次の Intent に進み、2通めは捨てられる', async () => {
    const env = await setup('picture_chain', 2);
    await env.start();
    for (let i = 0; i < 6; i += 1) {
      const g = (await env.game()) as Extract<
        GameData,
        { phase: 'playing'; mode: 'picture_chain' }
      >;
      const actor = g.order[g.cursor % g.order.length]!;
      const n = keys(2).indexOf(actor) + 1;
      const gate = await env.service.gateDrawing(env.conn(n), ROOM_ID);
      expect(gate.ok).toBe(true);
      if (gate.ok) await gate.publish(IMAGE);
    }
    expect(await env.game()).toMatchObject({ step: 'naming', cursor: 0 });
    env.clock.advance(SKIP_AFTER_MS);
    env.ports.clear();
    await Promise.all([env.skip(1), env.skip(2)]);
    expect(await env.game()).toMatchObject({ step: 'naming', cursor: 1 });
    expect(env.errorsOf()).toEqual([]);
  });
});

describe('もう1回(Stay): GameService(Property 31)', () => {
  it('1人目の Stay は finished のまま。View に Stay した人が入る。同じ人の2回目は何も送らない', async () => {
    const env = await setup('story', 3);
    await finishStory(env);
    env.ports.clear();
    await env.stay(1);
    expect(await env.game()).toMatchObject({ phase: 'finished' });
    for (const id of ['c1', 'c2', 'c3']) {
      const views = gameStates(env.ports.messagesTo(id));
      expect(views).toHaveLength(1);
      expect(views[0]?.stay).toEqual([identityFromKey(keys(3)[0] as string)]);
    }
    env.ports.clear();
    await env.stay(1);
    expect(env.ports.sent).toEqual([]);
  });

  it('2人目の Stay で lobby に戻る。モード、結果、Stay はなく、絵は消え、期限は同じ', async () => {
    const env = await setup('story', 3);
    await env.start();
    await env.store.appendDrawing(
      ROOM_ID,
      {
        drawingId: 'd1',
        sender: identityFromKey(keys(3)[0] as string)!,
        image: IMAGE,
        createdAt: START,
      },
      50,
    );
    for (let i = 0; i < 4; i += 1) {
      env.clock.advance(SKIP_AFTER_MS);
      await env.skip(1);
    }
    expect(await env.store.listDrawings(ROOM_ID)).toHaveLength(1);
    await env.stay(1);
    env.ports.clear();
    await env.stay(3);
    const after = await env.room();
    expect(after.game).toMatchObject({ phase: 'lobby', involved: [] });
    expect(after.game).not.toHaveProperty('result');
    expect(after.expiresAt).toBe(EXPIRES);
    expect(after.participants).toHaveLength(3); // 選んでいない人も、部屋に残る
    expect(await env.store.listDrawings(ROOM_ID)).toEqual([]);
    for (const id of ['c1', 'c2', 'c3']) {
      expect(gameStates(env.ports.messagesTo(id)).at(-1)).toMatchObject({
        phase: 'lobby',
        mode: null,
        stay: [],
        humans: 3,
      });
    }
  });

  it('lobby に戻ったあと、もう一度 Start でき、2回目のゲームも最後まで進む', async () => {
    const env = await setup('story', 2);
    await finishStory(env);
    await env.stay(1);
    await env.stay(2);
    expect(await env.game()).toMatchObject({ phase: 'lobby' });
    await env.start();
    expect(await env.game()).toMatchObject({ phase: 'playing', mode: 'story' });
    for (let i = 0; i < 4; i += 1) {
      env.clock.advance(SKIP_AFTER_MS);
      await env.skip(2);
    }
    expect(await env.game()).toMatchObject({ phase: 'finished' });
    expect((await env.room()).expiresAt).toBe(EXPIRES);
  });

  it('1人だけ Stay して、ほかの人が全員抜けたら lobby に戻る', async () => {
    const env = await setup('story', 2);
    await finishStory(env);
    await env.stay(1);
    expect(await env.game()).toMatchObject({ phase: 'finished' });
    await env.store.removeParticipant(ROOM_ID, 'c2');
    await env.service.onLeft(ROOM_ID, identityFromKey(keys(2)[1] as string)!);
    expect(await env.game()).toMatchObject({ phase: 'lobby' });
  });

  it('lobby と playing の game_stay は、何も返さず、状態を変えない。参加者でなければ invalid_field', async () => {
    const env = await setup('story', 2);
    env.ports.clear();
    await env.stay(1);
    expect(env.ports.sent).toEqual([]);
    await env.start();
    env.ports.clear();
    await env.stay(1);
    expect(env.ports.sent).toEqual([]);
    expect(await env.game()).toMatchObject({ phase: 'playing', version: 1 });
    await env.service.handle(
      { connectionId: 'stranger', geohash: null, roomId: ROOM_ID },
      { type: 'game_stay', roomId: ROOM_ID },
    );
    expect(env.errorsOf()).toEqual(['invalid_field']);
  });

  it('同時の2つの Stay は、1つの lobby になる(CAS で、片方は読み直す)', async () => {
    const env = await setup('story', 3);
    await finishStory(env);
    await Promise.all([env.stay(1), env.stay(2)]);
    expect(await env.game()).toMatchObject({ phase: 'lobby' });
    expect(env.errorsOf()).toEqual([]);
  });
});

describe('部屋の一覧の更新(Property 30)', () => {
  it('ゲームが始まったとき、playing でなくなったときに、roomsChanged を頼む。それ以外では頼まない', async () => {
    const env = await setup('story', 2);
    expect(env.ports.changed).toEqual([]);
    await env.start();
    expect(env.ports.changed).toEqual([GEOHASH]);
    for (let i = 0; i < 3; i += 1) {
      env.clock.advance(SKIP_AFTER_MS);
      await env.skip(1);
    }
    expect(env.ports.changed).toEqual([GEOHASH]); // playing のまま
    env.clock.advance(SKIP_AFTER_MS);
    await env.skip(1);
    expect(env.ports.changed).toEqual([GEOHASH, GEOHASH]); // finished
    await env.stay(1);
    await env.stay(2); // lobby
    expect(env.ports.changed).toEqual([GEOHASH, GEOHASH]);
  });
});
