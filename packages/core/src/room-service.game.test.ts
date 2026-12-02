import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createManualClock } from './clock.js';
import { GameService } from './game-service.js';
import { identityFromKey, playerKey } from './game/types.js';
import { MemoryRoomStore } from './memory-room-store.js';
import type { ErrorCode, ParticipantIdentity, ServerMessage } from './messages.js';
import { RoomService } from './room-service.js';
import type { ConnectionState } from './room-types.js';
import {
  createFakePorts,
  createSequentialIds,
  simpleOrderRooms,
} from './testing/room-service-fixture.js';

const START = 1_700_000_000_000;

/** random が常に 0 なので、識別は、空いている最初のものになる(赤のねこ、…) */
function setup(withGame = true) {
  const store = new MemoryRoomStore();
  const ports = createFakePorts();
  const clock = createManualClock(START);
  const gameService = withGame
    ? new GameService({
        store,
        ports,
        clock,
        random: () => 0,
        newId: createSequentialIds('drawing'),
      })
    : undefined;
  const service = new RoomService({
    store,
    ports,
    orderRooms: simpleOrderRooms,
    clock,
    random: () => 0,
    newId: createSequentialIds('room'),
    ...(gameService === undefined ? {} : { gameService }),
  });
  return { store, ports, clock, service };
}

type Env = ReturnType<typeof setup>;

const conn = (n: number): ConnectionState => ({
  connectionId: `c${n}`,
  geohash: null,
  roomId: null,
});

async function createRoom(env: Env): Promise<{ roomId: string; a: ConnectionState }> {
  const a = await env.service.handleMessage(conn(1), { type: 'create_room', geohash: null });
  return { roomId: a.roomId ?? '', a };
}

const join = (env: Env, n: number, roomId: string): Promise<ConnectionState> =>
  env.service.handleMessage(conn(n), { type: 'join', roomId, geohash: 'xn76cy', roomCode: null });

const draw = (env: Env, state: ConnectionState, roomId: string): Promise<ConnectionState> =>
  env.service.handleMessage(state, {
    type: 'drawing_submit',
    roomId,
    imageData: 'AAAA',
    imageKey: null,
  });

const errorsOf = (messages: ServerMessage[]): ErrorCode[] =>
  messages.flatMap((m) => (m.type === 'error' ? [m.code] : []));

/** いま描く人の接続状態(story) */
async function actorOf(
  env: Env,
  roomId: string,
  states: ConnectionState[],
): Promise<ConnectionState> {
  const room = await env.store.getRoomById(roomId);
  const game = room?.game;
  if (game?.phase !== 'playing' || game.mode !== 'story') throw new Error('not a story game');
  const key = game.order[game.turn];
  const participant = room?.participants.find((p) => playerKey(p.identity) === key);
  const found = states.find((s) => s.connectionId === participant?.connectionId);
  if (found === undefined) throw new Error('actor not found');
  return found;
}

/** 人 n 人の部屋を作って、Start まで進める */
async function startedRoom(env: Env, humans: number) {
  const { roomId, a } = await createRoom(env);
  const states = [a];
  for (let n = 2; n <= humans; n += 1) states.push(await join(env, n, roomId));
  await env.service.handleMessage(a, { type: 'game_start', roomId });
  return { roomId, states };
}

describe('RoomService + GameService: game_start とゲームの進行', () => {
  it('2人で Start すると playing になり、全員に game_state が届く', async () => {
    const env = setup();
    const { roomId } = await startedRoom(env, 2);
    const room = await env.store.getRoomById(roomId);
    expect(room?.game).toMatchObject({ phase: 'playing', mode: 'story' });
    for (const id of ['c1', 'c2']) {
      const states = env.ports
        .messagesTo(id)
        .flatMap((m) => (m.type === 'game_state' ? [m.view] : []));
      expect(states.at(-1)).toMatchObject({ phase: 'playing', mode: 'story', humans: 2 });
    }
  });

  it('人が1人の Start は not_enough_players', async () => {
    const env = setup();
    const { roomId, a } = await createRoom(env);
    env.ports.clear();
    await env.service.handleMessage(a, { type: 'game_start', roomId });
    expect(errorsOf(env.ports.messagesTo('c1'))).toEqual(['not_enough_players']);
    expect((await env.store.getRoomById(roomId))?.game?.phase).toBe('lobby');
  });

  it('GameService を渡さない構成では、game_start は wrong_phase(今までどおり)', async () => {
    const env = setup(false);
    const { roomId, a } = await createRoom(env);
    env.ports.clear();
    await env.service.handleMessage(a, { type: 'game_start', roomId });
    expect(errorsOf(env.ports.messagesTo('c1'))).toEqual(['wrong_phase']);
  });

  it('story を2人で最後まで(4コマ)進めると finished になり、そのあとは自由に描ける', async () => {
    const env = setup();
    const { roomId, states } = await startedRoom(env, 2);
    for (let i = 0; i < 4; i += 1) {
      const actor = await actorOf(env, roomId, states);
      env.ports.clear();
      await draw(env, actor, roomId);
      expect(errorsOf(env.ports.messagesTo(actor.connectionId))).toEqual([]);
    }
    const room = await env.store.getRoomById(roomId);
    expect(room?.game).toMatchObject({ phase: 'finished', mode: 'story' });
    expect(await env.store.listDrawings(roomId)).toHaveLength(4);
    // finished では、だれでも自由に描ける(要件 2.7)
    env.ports.clear();
    await draw(env, states[0] as ConnectionState, roomId);
    expect(errorsOf(env.ports.messagesTo('c1'))).toEqual([]);
    expect(await env.store.listDrawings(roomId)).toHaveLength(5);
  });
});

describe('RoomService + GameService: 絵の門番(要件 3.2)', () => {
  it('lobby の絵は、今までどおり、だれでも送れる', async () => {
    const env = setup();
    const { roomId, a } = await createRoom(env);
    const b = await join(env, 2, roomId);
    env.ports.clear();
    await draw(env, b, roomId);
    await draw(env, a, roomId);
    expect(errorsOf(env.ports.messagesTo('c1'))).toEqual([]);
    expect(await env.store.listDrawings(roomId)).toHaveLength(2);
  });

  it('playing: 描く番でない人の絵は wrong_phase で、保存も配信もされない', async () => {
    const env = setup();
    const { roomId, states } = await startedRoom(env, 3);
    const actor = await actorOf(env, roomId, states);
    const other = states.find((s) => s.connectionId !== actor.connectionId) as ConnectionState;
    env.ports.clear();
    await draw(env, other, roomId);
    expect(errorsOf(env.ports.messagesTo(other.connectionId))).toEqual(['wrong_phase']);
    expect(await env.store.listDrawings(roomId)).toEqual([]);
    for (const id of ['c1', 'c2', 'c3']) {
      expect(env.ports.messagesTo(id).filter((m) => m.type === 'drawing_added')).toEqual([]);
    }
    expect((await env.store.getRoomById(roomId))?.game).toMatchObject({ cursor: 0 });
  });

  it('playing: 描く番の人の絵は保存され、drawing_added のあとに game_state が届く。drawingId は同じ', async () => {
    const env = setup();
    const { roomId, states } = await startedRoom(env, 3);
    const actor = await actorOf(env, roomId, states);
    env.ports.clear();
    await draw(env, actor, roomId);
    const messages = env.ports.messagesTo('c2');
    const types = messages.map((m) => m.type);
    expect(types.indexOf('drawing_added')).toBeGreaterThanOrEqual(0);
    expect(types.indexOf('drawing_added')).toBeLessThan(types.indexOf('game_state'));
    const added = messages.find((m) => m.type === 'drawing_added');
    const state = messages.find((m) => m.type === 'game_state');
    const drawingId = added?.type === 'drawing_added' ? added.drawingId : '';
    expect(state?.type === 'game_state' && state.view.panels.map((p) => p.drawingId)).toContain(
      drawingId,
    );
    expect((await env.store.listDrawings(roomId)).map((d) => d.drawingId)).toEqual([drawingId]);
  });

  it('途中参加の人は Spectator: 入室時に game_state が届き、絵は wrong_phase', async () => {
    const env = setup();
    const { roomId } = await startedRoom(env, 2);
    env.ports.clear();
    const c = await join(env, 3, roomId);
    const types = env.ports.messagesTo('c3').map((m) => m.type);
    expect(types.indexOf('room_joined')).toBeLessThan(types.indexOf('game_state'));
    const view = env.ports.messagesTo('c3').find((m) => m.type === 'game_state');
    expect(view?.type === 'game_state' && view.view).toMatchObject({ phase: 'playing' });
    env.ports.clear();
    await draw(env, c, roomId);
    expect(errorsOf(env.ports.messagesTo('c3'))).toEqual(['wrong_phase']);
  });

  it('古い部屋(game がない)の絵は、GameService があっても今までどおり', async () => {
    const env = setup();
    await env.store.createRoom(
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
    const a = await join(env, 1, 'old');
    env.ports.clear();
    await draw(env, a, 'old');
    expect(errorsOf(env.ports.messagesTo('c1'))).toEqual([]);
    expect(await env.store.listDrawings('old')).toHaveLength(1);
  });
});

describe('RoomService + GameService: 退出(要件 3.3、3.4)', () => {
  it('描く番の人が退出すると、45秒を待たずに次の人へ進む', async () => {
    const env = setup();
    const { roomId, states } = await startedRoom(env, 3);
    const actor = await actorOf(env, roomId, states);
    await env.service.handleMessage(actor, { type: 'leave', roomId });
    expect((await env.store.getRoomById(roomId))?.game).toMatchObject({ cursor: 1 });
  });

  it('切断でも、同じように進む', async () => {
    const env = setup();
    const { roomId, states } = await startedRoom(env, 3);
    const actor = await actorOf(env, roomId, states);
    await env.service.handleDisconnect(actor);
    expect((await env.store.getRoomById(roomId))?.game).toMatchObject({ cursor: 1 });
  });

  it('人が全員退出すると、勝者なしで finished になる', async () => {
    const env = setup();
    const { roomId, states } = await startedRoom(env, 2);
    for (const s of states) await env.service.handleMessage(s, { type: 'leave', roomId });
    const game = (await env.store.getRoomById(roomId))?.game;
    expect(game).toMatchObject({ phase: 'finished' });
    expect(game?.phase === 'finished' && game.result.winners).toEqual([]);
  });
});

describe('RoomService + GameService: 識別の再利用(要件 3.7、Property 15)', () => {
  const sameIdentity = (a: ParticipantIdentity, b: ParticipantIdentity) =>
    a.color === b.color && a.icon === b.icon;

  it('lobby では、退出した人の識別が、次に入る人に割り当たる(今までどおり)', async () => {
    const env = setup();
    const { roomId, a } = await createRoom(env);
    const first = env.ports.messagesTo('c1').find((m) => m.type === 'room_joined');
    await env.service.handleMessage(a, { type: 'leave', roomId });
    await join(env, 2, roomId);
    const second = env.ports.messagesTo('c2').find((m) => m.type === 'room_joined');
    expect(first?.type === 'room_joined' && second?.type === 'room_joined').toBe(true);
    if (first?.type === 'room_joined' && second?.type === 'room_joined') {
      expect(sameIdentity(first.you, second.you)).toBe(true);
    }
  });

  it('playing では、参加した人が退出しても、その識別は新しい人に割り当たらない', async () => {
    const env = setup();
    const { roomId, states } = await startedRoom(env, 2);
    const first = env.ports.messagesTo('c1').find((m) => m.type === 'room_joined');
    await env.service.handleMessage(states[0] as ConnectionState, { type: 'leave', roomId });
    await join(env, 3, roomId);
    const third = env.ports.messagesTo('c3').find((m) => m.type === 'room_joined');
    if (first?.type !== 'room_joined' || third?.type !== 'room_joined') throw new Error('no join');
    expect(sameIdentity(first.you, third.you)).toBe(false);
  });

  // Feature: room-modes, Property 15: 識別は、ゲームの間、使い回されない
  it('Property 15: 入退室をどう並べても、playing の間に入った人は、参加した人の識別を持たない', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(
          fc.record({ who: fc.integer({ min: 3, max: 6 }), op: fc.constantFrom('join', 'leave') }),
          {
            maxLength: 20,
          },
        ),
        async (ops) => {
          const env = setup();
          const { roomId, states } = await startedRoom(env, 2);
          const involved = new Set(
            ((await env.store.getRoomById(roomId))?.game?.involved ?? []).map((k) => k),
          );
          const live = new Map<number, ConnectionState>();
          for (const { who, op } of ops) {
            if (op === 'join' && !live.has(who)) {
              env.ports.clear();
              live.set(who, await join(env, who, roomId));
              const joined = env.ports.messagesTo(`c${who}`).find((m) => m.type === 'room_joined');
              if (joined?.type === 'room_joined') {
                expect(involved.has(playerKey(joined.you))).toBe(false);
              }
            } else if (op === 'leave' && live.has(who)) {
              await env.service.handleMessage(live.get(who) as ConnectionState, {
                type: 'leave',
                roomId,
              });
              live.delete(who);
            }
          }
          expect(states).toHaveLength(2);
          expect(identityFromKey([...involved][0] ?? '')).not.toBeNull();
        },
      ),
      { numRuns: 25 },
    );
  });
});
