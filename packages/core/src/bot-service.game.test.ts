import { describe, expect, it } from 'vitest';
import {
  createBotHarness,
  makePngBase64,
  sentToBots,
  type Harness,
  type TestClient,
} from './bot-test-support.js';
import { isBotConnectionId } from './bot-ports.js';
import { playerKey } from './game/types.js';
import type { ClientMessage, ErrorCode, ServerMessage } from './messages.js';

const png = makePngBase64(8, 8);
const drawing = (roomId: string): ClientMessage => ({
  type: 'drawing_submit',
  roomId,
  imageData: png,
  imageKey: null,
});
const errorsOf = (messages: ServerMessage[]): ErrorCode[] =>
  messages.flatMap((m) => (m.type === 'error' ? [m.code] : []));

async function createRoom(h: Harness, client: TestClient) {
  await client.send({ type: 'create_room', geohash: null });
  const created = client.received().find((m) => m.type === 'room_created');
  if (created?.type !== 'room_created') throw new Error('no room');
  return { roomId: created.roomId, roomCode: created.roomCode, h };
}

const botsOf = async (h: Harness, roomId: string) =>
  ((await h.store.getRoomById(roomId))?.participants ?? []).filter((p) =>
    isBotConnectionId(p.connectionId),
  );

describe('BotService: ボットはゲームに加わらない(Property 16)', () => {
  it('人が1人 + ボットの game_start は not_enough_players。ボットは増えず、ゲームは始まらない', async () => {
    const h = createBotHarness({ withGame: true });
    const a = h.client('a');
    const { roomId } = await createRoom(h, a);
    expect(await botsOf(h, roomId)).toHaveLength(1);
    const before = (await h.store.getRoomById(roomId))?.participants.length;
    await a.send({ type: 'game_start', roomId });
    expect(errorsOf(a.received())).toEqual(['not_enough_players']);
    const room = await h.store.getRoomById(roomId);
    expect(room?.game?.phase).toBe('lobby');
    expect(room?.participants).toHaveLength(before ?? -1);
    expect(await botsOf(h, roomId)).toHaveLength(1);
  });

  it('人2人 + ボットで始めると、ボットは増えず、順番にもコマにも入らない', async () => {
    const h = createBotHarness({ withGame: true });
    const a = h.client('a');
    const b = h.client('b');
    const { roomId, roomCode } = await createRoom(h, a);
    await b.send({ type: 'join_by_code', roomCode });
    await a.send({ type: 'game_start', roomId });
    const room = await h.store.getRoomById(roomId);
    expect(room?.game).toMatchObject({ phase: 'playing', mode: 'story' });
    expect(room?.participants).toHaveLength(3);
    expect(await botsOf(h, roomId)).toHaveLength(1);
    const bot = (await botsOf(h, roomId))[0];
    const game = room?.game;
    if (game?.phase !== 'playing' || game.mode !== 'story') throw new Error('not story');
    expect(game.order).toHaveLength(2);
    expect(game.order).not.toContain(playerKey(bot!.identity));
    expect(game.involved).not.toContain(playerKey(bot!.identity));
    expect(game.panels).toHaveLength(4); // 2人でも4コマ(A, B, A, B)
  });

  it('playing の間、人の絵のあとに、ボットは何も送らない(予約もしない)', async () => {
    const h = createBotHarness({ withGame: true });
    const a = h.client('a');
    const b = h.client('b');
    const { roomId, roomCode } = await createRoom(h, a);
    await b.send({ type: 'join_by_code', roomCode });
    await a.send({ type: 'game_start', roomId });
    h.scheduled.length = 0;
    h.clock.advance(60_000);
    const game = (await h.store.getRoomById(roomId))?.game;
    if (game?.phase !== 'playing' || game.mode !== 'story') throw new Error('not story');
    const room = await h.store.getRoomById(roomId);
    const p = room?.participants.find((x) => playerKey(x.identity) === game.order[0]);
    const drawer = p?.connectionId === 'a' ? a : b;
    await drawer.send(drawing(roomId));
    expect(h.scheduled).toHaveLength(0);
    await h.runScheduled();
    const drawings = await h.store.listDrawings(roomId);
    const bot = (await botsOf(h, roomId))[0];
    expect(drawings.every((d) => playerKey(d.sender) !== playerKey(bot!.identity))).toBe(true);
    expect(drawings).toHaveLength(1);
  });

  it('lobby で予約したボットの返信が、ゲーム開始のあとに動いても、描かない', async () => {
    const h = createBotHarness({ withGame: true });
    const a = h.client('a');
    const b = h.client('b');
    const { roomId, roomCode } = await createRoom(h, a);
    await b.send({ type: 'join_by_code', roomCode });
    await a.send(drawing(roomId));
    expect(h.scheduled.length).toBeGreaterThan(0);
    await b.send({ type: 'game_start', roomId });
    await h.runScheduled();
    const bot = (await botsOf(h, roomId))[0];
    const drawings = await h.store.listDrawings(roomId);
    expect(drawings.filter((d) => playerKey(d.sender) === playerKey(bot!.identity))).toEqual([]);
  });

  it('lobby では、今までどおり、ボットが人の絵に1枚返す', async () => {
    const h = createBotHarness({ withGame: true });
    const a = h.client('a');
    const { roomId } = await createRoom(h, a);
    await a.send(drawing(roomId));
    await h.runScheduled();
    expect(await h.store.listDrawings(roomId)).toHaveLength(2);
  });

  it('人が全員退出すると、ボットが退出し、ゲームは勝者なしで finished になる', async () => {
    const h = createBotHarness({ withGame: true });
    const a = h.client('a');
    const b = h.client('b');
    const { roomId, roomCode } = await createRoom(h, a);
    await b.send({ type: 'join_by_code', roomCode });
    await a.send({ type: 'game_start', roomId });
    await a.send({ type: 'leave', roomId });
    await b.send({ type: 'leave', roomId });
    const room = await h.store.getRoomById(roomId);
    expect(room?.participants).toEqual([]);
    expect(room?.game).toMatchObject({ phase: 'finished' });
  });

  it('ボットへは、何も送らない', async () => {
    const h = createBotHarness({ withGame: true });
    const a = h.client('a');
    const b = h.client('b');
    const { roomId, roomCode } = await createRoom(h, a);
    await b.send({ type: 'join_by_code', roomCode });
    await a.send({ type: 'game_start', roomId });
    await a.send({ type: 'game_skip', roomId });
    expect(sentToBots(h.ports)).toEqual([]);
  });
});
