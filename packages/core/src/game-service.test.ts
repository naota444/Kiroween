import { describe, expect, it } from 'vitest';
import { createManualClock } from './clock.js';
import { GameService } from './game-service.js';
import { identityFromKey } from './game/types.js';
import type { GameData } from './game/types.js';
import { LOBBY, keys } from './game/test-support.js';
import { MemoryRoomStore } from './memory-room-store.js';
import type { ErrorCode, ServerMessage } from './messages.js';
import { ROOM_MODES, SKIP_AFTER_MS } from './room-modes.js';
import type { RoomStore, UpdateGameResult } from './room-store.js';
import type { ConnectionState, Participant, Room } from './room-types.js';
import { createFakePorts, createSequentialIds } from './testing/room-service-fixture.js';

const START = 1_700_000_000_000;
const ROOM_ID = 'room1';

function participant(connectionId: string, key: string): Participant {
  const identity = identityFromKey(key);
  if (identity === null) throw new Error(`bad key ${key}`);
  return { connectionId, identity, joinedAt: START };
}

/** 人 humans 人(c1, c2, ...)と、ボット bots 体(bot:room1, bot:room1:2, ...)がいる lobby の部屋 */
function makeRoom(humans: number, bots = 0, game: GameData | null = LOBBY): Room {
  const all = keys(humans + bots);
  const participants = [
    ...keys(humans).map((k, i) => participant(`c${i + 1}`, k)),
    ...all
      .slice(humans)
      .map((k, i) => participant(i === 0 ? `bot:${ROOM_ID}` : `bot:${ROOM_ID}:${i + 1}`, k)),
  ];
  return {
    roomId: ROOM_ID,
    roomCode: '1234',
    geohash: null,
    createdAt: START,
    expiresAt: START + 10_800_000,
    participants,
    game,
  };
}

const conn = (n: number, inRoom = true): ConnectionState => ({
  connectionId: `c${n}`,
  geohash: null,
  roomId: inRoom ? ROOM_ID : null,
});

async function setup(options: {
  humans: number;
  bots?: number;
  game?: GameData | null;
  random?: () => number;
  enabledModes?: readonly (typeof ROOM_MODES)[number][];
  store?: RoomStore;
}) {
  const store = options.store ?? new MemoryRoomStore();
  const ports = createFakePorts();
  const clock = createManualClock(START);
  const service = new GameService({
    store,
    ports,
    clock,
    random: options.random ?? (() => 0.5),
    newId: createSequentialIds('drawing'),
    enabledModes: options.enabledModes ?? ['story'], // 既定は story の進行を前提にする
  });
  const room = makeRoom(
    options.humans,
    options.bots ?? 0,
    options.game === undefined ? LOBBY : options.game,
  );
  await store.createRoom(room, START);
  return { store, ports, clock, service, room };
}

const errors = (messages: ServerMessage[]): ErrorCode[] =>
  messages.flatMap((m) => (m.type === 'error' ? [m.code] : []));
const gameStates = (messages: ServerMessage[]) =>
  messages.flatMap((m) => (m.type === 'game_state' ? [m] : []));
const start = { type: 'game_start', roomId: ROOM_ID } as const;
const skip = { type: 'game_skip', roomId: ROOM_ID } as const;

describe('GameService: game_start', () => {
  it('人2人 + ボット1体で始まる。決めたモードが game に書かれ、人だけに game_state が届く', async () => {
    const { store, ports, service } = await setup({ humans: 2, bots: 1 });
    await service.handle(conn(1), start);
    const room = await store.getRoomById(ROOM_ID);
    expect(room?.game).toMatchObject({ phase: 'playing', version: 1, mode: 'story' });
    for (const id of ['c1', 'c2']) {
      const [state] = gameStates(ports.messagesTo(id));
      expect(state?.view).toMatchObject({ phase: 'playing', mode: 'story', humans: 2 });
      // 順番は人だけ。ボットの識別(3番目のキー)は入らない
      expect(state?.view.order).toHaveLength(2);
      expect(state?.view.order).not.toContainEqual(identityFromKey(keys(3)[2] as string));
    }
    expect(ports.messagesTo(`bot:${ROOM_ID}`)).toEqual([]);
  });

  it('人が1人のとき not_enough_players。ボットが 0、1、3 体いても同じで、状態も送信も変わらない', async () => {
    for (const bots of [0, 1, 3]) {
      const { store, ports, service } = await setup({ humans: 1, bots });
      await service.handle(conn(1), start);
      expect(errors(ports.messagesTo('c1'))).toEqual(['not_enough_players']);
      expect(gameStates(ports.messagesTo('c1'))).toEqual([]);
      expect((await store.getRoomById(ROOM_ID))?.game).toEqual(LOBBY);
    }
  });

  it('モードの決定: 乱数を動かすと5つのモードが選ばれ、決めたあとは変わらない(3人。whats_this は3人以上)', async () => {
    const seen: string[] = [];
    for (const [i, mode] of ROOM_MODES.entries()) {
      const { store, service } = await setup({
        humans: 3,
        random: () => (i + 0.5) / ROOM_MODES.length,
        enabledModes: ROOM_MODES,
      });
      await service.handle(conn(1), start);
      const game = (await store.getRoomById(ROOM_ID))?.game;
      expect(game?.phase === 'playing' && game.mode).toBe(mode);
      seen.push(mode);
      // どんなメッセージのあとも、モードは変わらない
      await service.handle(conn(2), start);
      await service.handle(conn(1), skip);
      await service.handle(conn(2), skip);
      const after = (await store.getRoomById(ROOM_ID))?.game;
      expect(after?.phase === 'playing' && after.mode).toBe(mode);
    }
    expect(new Set(seen).size).toBe(5);
  });

  it('enabledModes が story だけなら、乱数がどんな値でも story が選ばれる', async () => {
    const { store, service } = await setup({ humans: 2, random: () => 0.99 });
    await service.handle(conn(1), start);
    const game = (await store.getRoomById(ROOM_ID))?.game;
    expect(game?.phase === 'playing' && game.mode).toBe('story');
  });

  it('wrong_phase: lobby でないとき。状態は変わらない', async () => {
    const { store, ports, service } = await setup({ humans: 2 });
    await service.handle(conn(1), start);
    ports.clear();
    const before = (await store.getRoomById(ROOM_ID))?.game;
    await service.handle(conn(2), start);
    expect(errors(ports.messagesTo('c2'))).toEqual(['wrong_phase']);
    expect((await store.getRoomById(ROOM_ID))?.game).toEqual(before);
    expect(gameStates(ports.messagesTo('c1'))).toEqual([]);
  });

  it('invalid_field: 参加者でない接続、別の部屋の接続状態', async () => {
    const { store, ports, service } = await setup({ humans: 2 });
    await service.handle({ connectionId: 'stranger', geohash: null, roomId: ROOM_ID }, start);
    expect(errors(ports.messagesTo('stranger'))).toEqual(['invalid_field']);
    await service.handle(conn(1, false), start);
    expect(errors(ports.messagesTo('c1'))).toEqual(['invalid_field']);
    expect((await store.getRoomById(ROOM_ID))?.game).toEqual(LOBBY);
  });

  it('room_not_found: 部屋がない、期限切れ', async () => {
    const { ports, clock, service } = await setup({ humans: 2 });
    await service.handle(
      { connectionId: 'c1', geohash: null, roomId: 'nope' },
      { type: 'game_start', roomId: 'nope' },
    );
    expect(errors(ports.messagesTo('c1'))).toEqual(['room_not_found']);
    ports.clear();
    clock.advance(10_800_001);
    await service.handle(conn(1), start);
    expect(errors(ports.messagesTo('c1'))).toEqual(['room_not_found']);
  });

  it('comment_submit と vote_submit は、段階3〜4までは wrong_phase', async () => {
    const { ports, service } = await setup({ humans: 2 });
    await service.handle(conn(1), { type: 'comment_submit', roomId: ROOM_ID, text: 'a' });
    await service.handle(conn(1), { type: 'vote_submit', roomId: ROOM_ID, drawingId: 'd' });
    expect(errors(ports.messagesTo('c1'))).toEqual(['wrong_phase', 'wrong_phase']);
  });
});

describe('GameService: game_skip', () => {
  it('45秒より前は何も返さず(エラーも送らない)、そのあとは成功して全員に game_state が届く', async () => {
    const { store, ports, clock, service } = await setup({ humans: 3 });
    await service.handle(conn(1), start);
    ports.clear();
    clock.advance(SKIP_AFTER_MS - 1);
    await service.handle(conn(2), skip);
    expect(ports.messagesTo('c2')).toEqual([]); // 静かに捨てる(要件 16.3)
    expect((await store.getRoomById(ROOM_ID))?.game).toMatchObject({ version: 1 });
    clock.advance(1);
    ports.clear();
    await service.handle(conn(2), skip);
    const game = (await store.getRoomById(ROOM_ID))?.game;
    expect(game).toMatchObject({ phase: 'playing', version: 2, cursor: 1 });
    for (const id of ['c1', 'c2', 'c3']) expect(gameStates(ports.messagesTo(id))).toHaveLength(1);
  });
});

/** updateGame を、先に別の更新(version だけ進める)を割り込ませて、衝突させる店 */
function racingStore(inner: MemoryRoomStore, conflicts: number): RoomStore {
  let remaining = conflicts;
  return new Proxy(inner, {
    get(target, prop, receiver) {
      if (prop !== 'updateGame') return Reflect.get(target, prop, receiver);
      return async (
        roomId: string,
        expected: number,
        next: GameData,
      ): Promise<UpdateGameResult> => {
        if (remaining > 0) {
          remaining -= 1;
          const room = await target.getRoomById(roomId);
          if (room?.game)
            await target.updateGame(roomId, room.game.version, {
              ...room.game,
              version: room.game.version + 1,
            });
        }
        return target.updateGame(roomId, expected, next);
      };
    },
  }) as RoomStore;
}

describe('GameService: CAS の衝突', () => {
  it('1回衝突しても、読み直して成功する', async () => {
    const inner = new MemoryRoomStore();
    const { store, ports, service } = await setup({ humans: 2, store: racingStore(inner, 1) });
    await service.handle(conn(1), start);
    expect(errors(ports.messagesTo('c1'))).toEqual([]);
    expect((await store.getRoomById(ROOM_ID))?.game).toMatchObject({
      phase: 'playing',
      version: 2,
    });
  });

  it('3回続けて衝突したら internal_error で、game_state は送らない', async () => {
    const inner = new MemoryRoomStore();
    const { ports, service } = await setup({ humans: 2, store: racingStore(inner, 3) });
    await service.handle(conn(1), start);
    expect(errors(ports.messagesTo('c1'))).toEqual(['internal_error']);
    expect(gameStates(ports.messagesTo('c1'))).toEqual([]);
    expect(gameStates(ports.messagesTo('c2'))).toEqual([]);
  });

  it('同時の game_start は、片方だけが成功し、もう片方は wrong_phase', async () => {
    const { store, ports, service } = await setup({ humans: 2 });
    await Promise.all([service.handle(conn(1), start), service.handle(conn(2), start)]);
    const all = [...errors(ports.messagesTo('c1')), ...errors(ports.messagesTo('c2'))];
    expect(all).toEqual(['wrong_phase']);
    expect((await store.getRoomById(ROOM_ID))?.game).toMatchObject({
      phase: 'playing',
      version: 1,
    });
  });
});

describe('GameService: gateDrawing', () => {
  it('ゲームがない部屋、lobby、finished では drawingId が null で、状態を変えない', async () => {
    const finished: GameData = {
      phase: 'finished',
      mode: 'story',
      version: 5,
      involved: keys(2),
      result: { winners: [], scores: null, tally: null, panels: [], words: null, links: null },
    };
    for (const game of [null, LOBBY, finished]) {
      const { store, ports, service } = await setup({ humans: 2, game });
      const gate = await service.gateDrawing(conn(1), ROOM_ID);
      expect(gate.ok && gate.drawingId).toBeNull();
      expect((await store.getRoomById(ROOM_ID))?.game).toEqual(game);
      expect(ports.messagesTo('c1')).toEqual([]);
    }
  });

  it('playing: 今のコマの人だけが描ける。drawingId が決まり、publish で game_state が届く', async () => {
    const { store, ports, service } = await setup({ humans: 3 });
    await service.handle(conn(1), start);
    const game = (await store.getRoomById(ROOM_ID))?.game;
    if (game?.phase !== 'playing' || game.mode !== 'story') throw new Error('not story');
    const actorKey = game.order[0] as string;
    const actor = (await store.getRoomById(ROOM_ID))?.participants.find(
      (p) => `${p.identity.color}:${p.identity.icon}` === actorKey,
    );
    const other = (await store.getRoomById(ROOM_ID))?.participants.find(
      (p) => `${p.identity.color}:${p.identity.icon}` !== actorKey,
    );
    ports.clear();

    const refused = await service.gateDrawing(
      { connectionId: other?.connectionId ?? '', geohash: null, roomId: ROOM_ID },
      ROOM_ID,
    );
    expect(refused).toEqual({ ok: false, error: 'wrong_phase' });
    expect((await store.getRoomById(ROOM_ID))?.game).toEqual(game);
    expect(ports.messagesTo('c1')).toEqual([]);

    const gate = await service.gateDrawing(
      { connectionId: actor?.connectionId ?? '', geohash: null, roomId: ROOM_ID },
      ROOM_ID,
    );
    expect(gate.ok && gate.drawingId).toBe('drawing-2');
    expect((await store.getRoomById(ROOM_ID))?.game).toMatchObject({ cursor: 1, version: 2 });
    expect(ports.messagesTo('c1')).toEqual([]); // publish の前は、何も送らない
    if (gate.ok) await gate.publish();
    for (const id of ['c1', 'c2', 'c3']) expect(gameStates(ports.messagesTo(id))).toHaveLength(1);
  });

  it('参加者でない接続は invalid_field、部屋がなければ room_not_found', async () => {
    const { service } = await setup({ humans: 2 });
    const stranger = { connectionId: 'stranger', geohash: null, roomId: ROOM_ID };
    await service.handle(conn(1), start);
    expect(await service.gateDrawing(stranger, ROOM_ID)).toEqual({
      ok: false,
      error: 'invalid_field',
    });
    expect(await service.gateDrawing(conn(1), 'nope')).toEqual({
      ok: false,
      error: 'room_not_found',
    });
  });

  it('ボットの絵は、順番に入っていないので wrong_phase', async () => {
    const { store, service } = await setup({ humans: 2, bots: 1 });
    await service.handle(conn(1), start);
    const before = (await store.getRoomById(ROOM_ID))?.game;
    const botState = { connectionId: `bot:${ROOM_ID}`, geohash: null, roomId: ROOM_ID };
    expect(await service.gateDrawing(botState, ROOM_ID)).toEqual({
      ok: false,
      error: 'wrong_phase',
    });
    expect((await store.getRoomById(ROOM_ID))?.game).toEqual(before);
  });
});

describe('GameService: onLeft と sendViewTo', () => {
  it('今のコマの人が抜けると、45秒を待たずに進み、残りの人に game_state が届く', async () => {
    const { store, ports, service } = await setup({ humans: 3 });
    await service.handle(conn(1), start);
    const game = (await store.getRoomById(ROOM_ID))?.game;
    if (game?.phase !== 'playing') throw new Error('not playing');
    const room = await store.getRoomById(ROOM_ID);
    const leaver = room?.participants.find(
      (p) => `${p.identity.color}:${p.identity.icon}` === game.order[0],
    );
    if (!leaver) throw new Error('no leaver');
    await store.removeParticipant(ROOM_ID, leaver.connectionId);
    ports.clear();
    await service.onLeft(ROOM_ID, leaver.identity);
    expect((await store.getRoomById(ROOM_ID))?.game).toMatchObject({ cursor: 1 });
    const stayed = room?.participants.filter((p) => p.connectionId !== leaver.connectionId) ?? [];
    for (const p of stayed) expect(gameStates(ports.messagesTo(p.connectionId))).toHaveLength(1);
  });

  it('人が全員いなくなると、勝者なしで finished になる(ボットは数えない)', async () => {
    const { store, service } = await setup({ humans: 2, bots: 1 });
    await service.handle(conn(1), start);
    await store.removeParticipant(ROOM_ID, 'c1');
    await store.removeParticipant(ROOM_ID, 'c2');
    await service.onLeft(ROOM_ID, identityFromKey(keys(2)[1] as string)!);
    const game = (await store.getRoomById(ROOM_ID))?.game;
    expect(game).toMatchObject({ phase: 'finished', mode: 'story' });
    expect(game?.phase === 'finished' && game.result.winners).toEqual([]);
  });

  it('lobby と、ゲームのない部屋では、何も変えず、何も送らない', async () => {
    for (const game of [LOBBY, null]) {
      const { store, ports, service } = await setup({ humans: 2, game });
      await service.onLeft(ROOM_ID, identityFromKey(keys(1)[0] as string)!);
      expect((await store.getRoomById(ROOM_ID))?.game).toEqual(game);
      expect(ports.messagesTo('c1')).toEqual([]);
    }
  });

  it('sendViewTo: 見せる形を送る。ゲームがない古い部屋には送らない', async () => {
    const { ports, service, room } = await setup({ humans: 2, bots: 1 });
    await service.sendViewTo('c2', room);
    expect(gameStates(ports.messagesTo('c2'))[0]?.view).toMatchObject({
      phase: 'lobby',
      mode: null,
      humans: 2,
    });
    ports.clear();
    await service.sendViewTo('c2', { ...room, game: null });
    expect(ports.messagesTo('c2')).toEqual([]);
  });
});
