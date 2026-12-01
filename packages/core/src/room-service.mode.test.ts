import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createManualClock } from './clock.js';
import { MemoryRoomStore } from './memory-room-store.js';
import type { GameData } from './game/types.js';
import type { ServerMessage } from './messages.js';
import { RoomService } from './room-service.js';
import type { ConnectionState } from './room-types.js';
import {
  createFakePorts,
  createSeededRandom,
  createSequentialIds,
  simpleOrderRooms,
} from './testing/room-service-fixture.js';

const START = 1_700_000_000_000;

function setup(random: () => number = createSeededRandom(42)) {
  const store = new MemoryRoomStore();
  const ports = createFakePorts();
  const service = new RoomService({
    store,
    ports,
    orderRooms: simpleOrderRooms,
    clock: createManualClock(START),
    random,
    newId: createSequentialIds('room'),
  });
  return { store, ports, service };
}

const conn = (n: number): ConnectionState => ({
  connectionId: `c${n}`,
  geohash: null,
  roomId: null,
});

function find<T extends ServerMessage['type']>(
  messages: ServerMessage[],
  type: T,
): Extract<ServerMessage, { type: T }> | undefined {
  return messages.find((m): m is Extract<ServerMessage, { type: T }> => m.type === type);
}

describe('RoomService: モードは Start で決まる(作成時には決まらない)', () => {
  it('部屋を作ると、lobby の game を持つ。モードは決まらず、room_created と room_joined の mode は null', async () => {
    const { store, ports, service } = setup();
    for (let n = 1; n <= 10; n += 1) {
      await service.handleMessage(conn(n), { type: 'create_room', geohash: null });
      const created = find(ports.messagesTo(`c${n}`), 'room_created');
      const joined = find(ports.messagesTo(`c${n}`), 'room_joined');
      const room = await store.getRoomById(created?.roomId ?? '');
      expect(room?.game).toEqual({ phase: 'lobby', version: 0, involved: [] });
      expect(room).not.toHaveProperty('roomMode');
      expect(created?.mode).toBeNull();
      expect(joined?.mode).toBeNull();
    }
  });

  it('乱数がどんな値でも、作成時にモードは決まらない(乱数は使われない)', async () => {
    for (const value of [0, 0.3, 0.5, 0.99]) {
      const { ports, service } = setup(() => value);
      await service.handleMessage(conn(1), { type: 'create_room', geohash: null });
      expect(find(ports.messagesTo('c1'), 'room_created')?.mode).toBeNull();
      expect(find(ports.messagesTo('c1'), 'room_joined')?.mode).toBeNull();
    }
  });

  it('2人目の入室と再入室でも、lobby の間は mode が null', async () => {
    const { ports, service } = setup();
    const first = await service.handleMessage(conn(1), { type: 'create_room', geohash: null });
    const created = find(ports.messagesTo('c1'), 'room_created');
    const roomId = created?.roomId ?? '';
    const second = await service.handleMessage(conn(2), {
      type: 'join',
      roomId,
      geohash: 'xn76cy',
      roomCode: null,
    });
    expect(find(ports.messagesTo('c2'), 'room_joined')?.mode).toBeNull();
    ports.clear();
    await service.handleMessage(second, {
      type: 'join',
      roomId,
      geohash: 'xn76cy',
      roomCode: null,
    });
    expect(find(ports.messagesTo('c2'), 'room_joined')?.mode).toBeNull();
    expect(first.roomId).toBe(roomId);
  });

  it('入室した人だけに、mode が null の lobby の game_state が届く', async () => {
    const { ports, service } = setup();
    await service.handleMessage(conn(1), { type: 'create_room', geohash: null });
    const created = find(ports.messagesTo('c1'), 'room_created');
    const roomId = created?.roomId ?? '';
    const own = find(ports.messagesTo('c1'), 'game_state');
    expect(own?.view).toMatchObject({ mode: null, phase: 'lobby', version: 0 });
    ports.clear();
    await service.handleMessage(conn(2), {
      type: 'join',
      roomId,
      geohash: 'xn76cy',
      roomCode: null,
    });
    expect(find(ports.messagesTo('c2'), 'game_state')?.view).toMatchObject({
      mode: null,
      phase: 'lobby',
    });
    expect(find(ports.messagesTo('c1'), 'game_state')).toBeUndefined();
  });

  it('playing と finished の部屋に入ると、room_joined と game_state が、決まったモードを持つ', async () => {
    const { store, ports, service } = setup();
    await service.handleMessage(conn(1), { type: 'create_room', geohash: null });
    const roomId = find(ports.messagesTo('c1'), 'room_created')?.roomId ?? '';
    const playing: GameData = {
      phase: 'playing',
      version: 1,
      involved: ['red:cat'],
      stepStartedAt: START,
      order: ['red:cat'],
      mode: 'story',
      cursor: 0,
      panels: [null],
    };
    expect((await store.updateGame(roomId, 0, playing)).ok).toBe(true);
    ports.clear();
    await service.handleMessage(conn(2), {
      type: 'join',
      roomId,
      geohash: 'xn76cy',
      roomCode: null,
    });
    expect(find(ports.messagesTo('c2'), 'room_joined')?.mode).toBe('story');
    expect(find(ports.messagesTo('c2'), 'game_state')?.view).toMatchObject({
      mode: 'story',
      phase: 'playing',
    });

    const finished: GameData = {
      phase: 'finished',
      version: 2,
      involved: ['red:cat'],
      mode: 'whats_this',
      result: { winners: [], scores: null, tally: null, panels: null, words: null },
    };
    expect((await store.updateGame(roomId, 1, finished)).ok).toBe(true);
    ports.clear();
    await service.handleMessage(conn(3), {
      type: 'join',
      roomId,
      geohash: 'xn76cy',
      roomCode: null,
    });
    expect(find(ports.messagesTo('c3'), 'room_joined')?.mode).toBe('whats_this');
    expect(find(ports.messagesTo('c3'), 'game_state')?.view).toMatchObject({
      mode: 'whats_this',
      phase: 'finished',
    });
  });

  it('game_state は、room_joined と絵のあとに届く', async () => {
    const { ports, service } = setup();
    const state = await service.handleMessage(conn(1), { type: 'create_room', geohash: null });
    await service.handleMessage(state, {
      type: 'drawing_submit',
      roomId: state.roomId ?? '',
      imageData: 'AAAA',
      imageKey: null,
    });
    ports.clear();
    await service.handleMessage(conn(2), {
      type: 'join',
      roomId: state.roomId,
      geohash: 'xn76cy',
      roomCode: null,
    });
    const types = ports.messagesTo('c2').map((m) => m.type);
    expect(types.indexOf('room_joined')).toBeLessThan(types.indexOf('drawing_added'));
    expect(types.indexOf('drawing_added')).toBeLessThan(types.indexOf('game_state'));
  });
});
describe('RoomService: 古い部屋(game がない)', () => {
  async function legacyRoom() {
    const { store, ports, service } = setup();
    await store.createRoom(
      {
        roomId: 'old',
        roomCode: '4321',
        geohash: 'xn76cy',
        createdAt: START,
        expiresAt: START + 1_000_000,
        participants: [],
        game: null,
      },
      START,
    );
    return { store, ports, service };
  }

  // Feature: room-modes, Property 18: 古い部屋は今までどおり
  it('mode: null を送り、game_state は送らない。参加と絵と退出は今までどおり', async () => {
    const { store, ports, service } = await legacyRoom();
    const a = await service.handleMessage(conn(1), {
      type: 'join',
      roomId: 'old',
      geohash: 'xn76cy',
      roomCode: null,
    });
    expect(find(ports.messagesTo('c1'), 'room_joined')?.mode).toBeNull();
    expect(find(ports.messagesTo('c1'), 'game_state')).toBeUndefined();
    const b = await service.handleMessage(conn(2), {
      type: 'join',
      roomId: 'old',
      geohash: 'xn76cy',
      roomCode: null,
    });
    await service.handleMessage(a, {
      type: 'drawing_submit',
      roomId: 'old',
      imageData: 'AAAA',
      imageKey: null,
    });
    expect(find(ports.messagesTo('c2'), 'drawing_added')).toBeDefined();
    await service.handleMessage(b, { type: 'leave', roomId: 'old' });
    const room = await store.getRoomById('old');
    expect(room?.participants).toHaveLength(1);
    expect(room?.game).toBeNull();
  });
});

describe('RoomService: lobby の間、game は変わらない', () => {
  // Feature: room-modes, Property 1(lobby の間はモードがない)
  it('参加、絵の送信、退出をどう並べても game は変わらず、モードは決まらない', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(
          fc.record({
            who: fc.integer({ min: 1, max: 4 }),
            op: fc.constantFrom('join', 'draw', 'leave'),
          }),
          { maxLength: 25 },
        ),
        async (ops) => {
          const { store, ports, service } = setup();
          const states = new Map<number, ConnectionState>();
          states.set(
            1,
            await service.handleMessage(conn(1), { type: 'create_room', geohash: null }),
          );
          const created = find(ports.messagesTo('c1'), 'room_created');
          const roomId = created?.roomId ?? '';
          const before = await store.getRoomById(roomId);
          for (const { who, op } of ops) {
            const state = states.get(who) ?? conn(who);
            if (op === 'join') {
              states.set(
                who,
                await service.handleMessage(state, {
                  type: 'join',
                  roomId,
                  geohash: 'xn76cy',
                  roomCode: null,
                }),
              );
            } else if (op === 'draw') {
              states.set(
                who,
                await service.handleMessage(state, {
                  type: 'drawing_submit',
                  roomId,
                  imageData: 'AAAA',
                  imageKey: null,
                }),
              );
            } else {
              states.set(who, await service.handleMessage(state, { type: 'leave', roomId }));
            }
          }
          const after = await store.getRoomById(roomId);
          expect(after?.game).toEqual(before?.game);
        },
      ),
      { numRuns: 30 },
    );
  });
});
