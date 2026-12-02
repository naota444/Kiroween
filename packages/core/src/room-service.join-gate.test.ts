import { describe, expect, it } from 'vitest';
import { createManualClock } from './clock.js';
import { GameService } from './game-service.js';
import type { GameData } from './game/types.js';
import { MemoryRoomStore } from './memory-room-store.js';
import type { ErrorCode, ServerMessage } from './messages.js';
import { RoomService } from './room-service.js';
import type { ConnectionState } from './room-types.js';
import {
  createFakePorts,
  createSequentialIds,
  simpleOrderRooms,
} from './testing/room-service-fixture.js';

// プレイテスト 3: ゲーム中(playing)は、新しい人は部屋に入れない(Property 30)
const START = 1_700_000_000_000;
const HERE = 'xn76cy';

function setup() {
  const store = new MemoryRoomStore();
  const ports = createFakePorts();
  const clock = createManualClock(START);
  const gameService = new GameService({
    store,
    ports,
    clock,
    random: () => 0,
    newId: createSequentialIds('drawing'),
    enabledModes: ['story'],
  });
  const service = new RoomService({
    store,
    ports,
    orderRooms: simpleOrderRooms,
    clock,
    random: () => 0,
    newId: createSequentialIds('room'),
    gameService,
  });
  return { store, ports, service };
}
type Env = ReturnType<typeof setup>;

const conn = (n: number): ConnectionState => ({
  connectionId: `c${n}`,
  geohash: null,
  roomId: null,
});
const errorsOf = (messages: ServerMessage[]): ErrorCode[] =>
  messages.flatMap((m) => (m.type === 'error' ? [m.code] : []));

/** 部屋を作り、人が humans 人入る。start なら Start する */
async function room(env: Env, humans: number, start: boolean) {
  const first = await env.service.handleMessage(conn(1), { type: 'create_room', geohash: HERE });
  const roomId = first.roomId ?? '';
  const code = (await env.store.getRoomById(roomId))?.roomCode ?? '';
  const states = [first];
  for (let n = 2; n <= humans; n += 1) {
    states.push(
      await env.service.handleMessage(conn(n), {
        type: 'join',
        roomId,
        geohash: HERE,
        roomCode: null,
      }),
    );
  }
  if (start) await env.service.handleMessage(first, { type: 'game_start', roomId });
  return { roomId, code, states };
}

const joinById = (env: Env, state: ConnectionState, roomId: string) =>
  env.service.handleMessage(state, { type: 'join', roomId, geohash: HERE, roomCode: null });
const joinByCode = (env: Env, state: ConnectionState, roomCode: string) =>
  env.service.handleMessage(state, { type: 'join_by_code', roomCode });

describe('ゲーム中は新しい人が入れない(Property 30)', () => {
  it('部屋番号でも、一覧の roomId でも、game_in_progress で断る。部屋と、ほかの人への送信は変わらない', async () => {
    const env = setup();
    const { roomId, code } = await room(env, 2, true);
    expect((await env.store.getRoomById(roomId))?.game?.phase).toBe('playing');
    const before = await env.store.getRoomById(roomId);
    env.ports.clear();
    const byCode = await joinByCode(env, conn(3), code);
    const byId = await joinById(env, conn(4), roomId);
    expect(byCode.roomId).toBeNull();
    expect(byId.roomId).toBeNull();
    expect(errorsOf(env.ports.messagesTo('c3'))).toEqual(['game_in_progress']);
    expect(errorsOf(env.ports.messagesTo('c4'))).toEqual(['game_in_progress']);
    expect(env.ports.messagesTo('c3').map((m) => m.type)).toEqual(['error']);
    expect(env.ports.messagesTo('c1')).toEqual([]);
    expect(env.ports.messagesTo('c2')).toEqual([]);
    expect(env.ports.changed).toEqual([]);
    expect(await env.store.getRoomById(roomId)).toEqual(before);
  });

  it('断られたときの文言は「A game is in progress. You can join when it ends.」', async () => {
    const env = setup();
    const { roomId } = await room(env, 2, true);
    env.ports.clear();
    await joinById(env, conn(3), roomId);
    const error = env.ports.messagesTo('c3').find((m) => m.type === 'error');
    expect(error).toMatchObject({ message: 'A game is in progress. You can join when it ends.' });
  });

  it('別の部屋にいる接続が断られても、今の部屋から外れない', async () => {
    const env = setup();
    const playing = await room(env, 2, true);
    // c9 は、別の部屋(ロビー)にいる
    const other = await env.service.handleMessage(conn(9), { type: 'create_room', geohash: HERE });
    expect(other.roomId).not.toBeNull();
    env.ports.clear();
    const after = await joinById(env, other, playing.roomId);
    expect(after.roomId).toBe(other.roomId);
    expect(errorsOf(env.ports.messagesTo('c9'))).toEqual(['game_in_progress']);
    const stillThere = await env.store.getRoomById(other.roomId ?? '');
    expect(stillThere?.participants.map((p) => p.connectionId)).toEqual(['c9']);
  });

  it('すでにいる接続の join(再参加)は、人数を変えずに room_joined と game_state を再送する', async () => {
    const env = setup();
    const { roomId, states } = await room(env, 2, true);
    env.ports.clear();
    const again = await joinById(env, states[1] as ConnectionState, roomId);
    expect(again.roomId).toBe(roomId);
    const types = env.ports.messagesTo('c2').map((m) => m.type);
    expect(types).toContain('room_joined');
    expect(types).toContain('game_state');
    expect(errorsOf(env.ports.messagesTo('c2'))).toEqual([]);
    expect(env.ports.messagesTo('c1')).toEqual([]);
    expect((await env.store.getRoomById(roomId))?.participants).toHaveLength(2);
  });

  it('切断した人は部屋から外れるので、新しい接続は新しい人として断られる', async () => {
    const env = setup();
    const { roomId, states } = await room(env, 3, true);
    await env.service.handleDisconnect(states[2] as ConnectionState);
    env.ports.clear();
    await joinById(env, conn(10), roomId);
    expect(errorsOf(env.ports.messagesTo('c10'))).toEqual(['game_in_progress']);
  });

  it('lobby、finished、game がない古い部屋には、今までどおり入れる', async () => {
    const env = setup();
    const lobby = await room(env, 1, false);
    const finishedRoom = await room(env, 1, false);
    const finished: GameData = {
      phase: 'finished',
      version: 1,
      involved: ['red:cat'],
      mode: 'story',
      result: { winners: [], scores: null, tally: null, panels: null, words: null, links: null },
    };
    expect((await env.store.updateGame(finishedRoom.roomId, 0, finished)).ok).toBe(true);
    await env.store.createRoom(
      {
        roomId: 'old',
        roomCode: '4321',
        geohash: HERE,
        createdAt: START,
        expiresAt: START + 1_000_000,
        participants: [],
        game: null,
      },
      START,
    );
    env.ports.clear();
    expect((await joinById(env, conn(21), lobby.roomId)).roomId).toBe(lobby.roomId);
    expect((await joinById(env, conn(22), finishedRoom.roomId)).roomId).toBe(finishedRoom.roomId);
    expect((await joinById(env, conn(23), 'old')).roomId).toBe('old');
    for (const n of [21, 22, 23]) expect(errorsOf(env.ports.messagesTo(`c${n}`))).toEqual([]);
  });

  it('room_list の inGame は、playing のときだけ真', async () => {
    const env = setup();
    const lobby = await room(env, 1, false);
    const playing = await room(env, 2, true);
    const list = await env.service.buildRoomList(HERE);
    const byId = new Map(list.rooms.map((r) => [r.roomId, r.inGame]));
    expect(byId.get(lobby.roomId)).toBe(false);
    expect(byId.get(playing.roomId)).toBe(true);
  });
});
