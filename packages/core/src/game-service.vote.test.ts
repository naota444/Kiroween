import { describe, expect, it } from 'vitest';
import { createManualClock } from './clock.js';
import { GameService } from './game-service.js';
import { identityFromKey } from './game/types.js';
import { LOBBY, keys } from './game/test-support.js';
import { MemoryRoomStore } from './memory-room-store.js';
import type { ErrorCode, ServerMessage } from './messages.js';
import type { RoomMode } from './room-modes.js';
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

const conn = (n: number): ConnectionState => ({
  connectionId: `c${n}`,
  geohash: null,
  roomId: ROOM_ID,
});

/** 描いて投票(mode)を、人 humans 人で始め、全員が絵を出すところまで進める */
async function playedUntilVoting(humans: number, mode: RoomMode = 'theme_contest') {
  const store = new MemoryRoomStore();
  const ports = createFakePorts();
  const clock = createManualClock(START);
  const service = new GameService({
    store,
    ports,
    clock,
    random: () => 0,
    newId: createSequentialIds('drawing'),
    enabledModes: [mode],
  });
  await store.createRoom(makeRoom(humans), START);
  await service.handle(conn(1), { type: 'game_start', roomId: ROOM_ID });
  const ids: string[] = [];
  for (let n = 1; n <= humans; n += 1) {
    const gate = await service.gateDrawing(conn(n), ROOM_ID);
    if (!gate.ok || gate.drawingId === null) throw new Error('gate refused');
    ids.push(gate.drawingId);
    await gate.publish();
  }
  ports.clear();
  return { store, ports, service, ids };
}

const errors = (messages: ServerMessage[]): ErrorCode[] =>
  messages.flatMap((m) => (m.type === 'error' ? [m.code] : []));
const vote = (n: number, drawingId: string) => ({
  type: 'vote_submit' as const,
  roomId: ROOM_ID,
  drawingId,
});

describe('GameService: vote_submit', () => {
  it('全員が絵を出すと、投票の場面になり、votes は cast と needed だけを持つ', async () => {
    const { store, service, ids, ports } = await playedUntilVoting(3);
    const game = (await store.getRoomById(ROOM_ID))?.game;
    expect(game).toMatchObject({ phase: 'playing', mode: 'theme_contest', step: 'voting' });
    await service.handle(conn(1), vote(1, ids[1] as string));
    const view = ports
      .messagesTo('c2')
      .flatMap((m) => (m.type === 'game_state' ? [m.view] : []))
      .at(-1);
    expect(view?.votes).toEqual({ cast: 1, needed: 3 });
    expect(Object.keys(view?.votes ?? {}).sort()).toEqual(['cast', 'needed']);
  });

  it('2人は互いに相手へ投票すると、1票ずつの同点で、審査の場面(judging)を通る。審査員がなければ、同点のまま両方が勝者で finished', async () => {
    const { store, service, ids, ports } = await playedUntilVoting(2);
    await service.handle(conn(1), vote(1, ids[1] as string));
    await service.handle(conn(2), vote(2, ids[0] as string));
    const game = (await store.getRoomById(ROOM_ID))?.game;
    expect(game).toMatchObject({ phase: 'finished', mode: 'theme_contest' });
    if (game?.phase !== 'finished') return;
    expect(game.result.winners).toHaveLength(2);
    expect(game.result.judge ?? null).toBeNull();
    expect(Object.values(game.result.tally ?? {})).toEqual([1, 1]);
    const steps = ports
      .messagesTo('c1')
      .flatMap((m) => (m.type === 'game_state' ? [`${m.view.phase}:${m.view.step}`] : []));
    expect(steps.slice(-2)).toEqual(['playing:judging', 'finished:null']);
  });
  it('3人の投票が完了して finished になり、最多得票の人が勝者になる', async () => {
    const { store, service, ids } = await playedUntilVoting(3);
    await service.handle(conn(1), vote(1, ids[2] as string));
    await service.handle(conn(2), vote(2, ids[2] as string));
    await service.handle(conn(3), vote(3, ids[0] as string));
    const game = (await store.getRoomById(ROOM_ID))?.game;
    expect(game?.phase).toBe('finished');
    if (game?.phase !== 'finished') return;
    expect(game.result.winners).toHaveLength(1);
    expect(game.result.tally?.[ids[2] as string]).toBe(2);
  });

  it('find_the_one も同じ仕組みで投票できる', async () => {
    const { store, service, ids } = await playedUntilVoting(2, 'find_the_one');
    await service.handle(conn(1), vote(1, ids[1] as string));
    await service.handle(conn(2), vote(2, ids[0] as string));
    expect((await store.getRoomById(ROOM_ID))?.game).toMatchObject({
      phase: 'finished',
      mode: 'find_the_one',
    });
  });

  it('ゲームにない絵への投票は invalid_field で、状態は変わらない', async () => {
    const { store, service, ports } = await playedUntilVoting(3);
    const before = (await store.getRoomById(ROOM_ID))?.game;
    await service.handle(conn(1), vote(1, 'nope'));
    expect(errors(ports.messagesTo('c1'))).toEqual(['invalid_field']);
    expect((await store.getRoomById(ROOM_ID))?.game).toEqual(before);
  });
  it('自分の絵への投票も受け付ける(プレイテスト 2)', async () => {
    const { store, service, ids, ports } = await playedUntilVoting(3);
    await service.handle(conn(1), vote(1, ids[0] as string));
    expect(errors(ports.messagesTo('c1'))).toEqual([]);
    const game = (await store.getRoomById(ROOM_ID))?.game;
    expect(
      game?.phase === 'playing' && game.mode === 'theme_contest' && Object.keys(game.votes),
    ).toHaveLength(1);
  });

  it('2票目は wrong_phase で、票は増えない', async () => {
    const { store, service, ids, ports } = await playedUntilVoting(3);
    await service.handle(conn(1), vote(1, ids[1] as string));
    ports.clear();
    const before = (await store.getRoomById(ROOM_ID))?.game;
    await service.handle(conn(1), vote(1, ids[2] as string));
    expect(errors(ports.messagesTo('c1'))).toEqual(['wrong_phase']);
    expect((await store.getRoomById(ROOM_ID))?.game).toEqual(before);
  });

  it('投票の場面の前(lobby、絵を出している間)と、別のモード(story)では wrong_phase', async () => {
    // lobby
    const store = new MemoryRoomStore();
    const ports = createFakePorts();
    const service = new GameService({ store, ports, clock: createManualClock(START) });
    await store.createRoom(makeRoom(2), START);
    await service.handle(conn(1), vote(1, 'x'));
    expect(errors(ports.messagesTo('c1'))).toEqual(['wrong_phase']);
    // 絵を出している間
    await service.handle(conn(1), { type: 'game_start', roomId: ROOM_ID });
    const drawing = await playedUntilVoting(2);
    expect(drawing.ids).toHaveLength(2);
    // story(既定の enabledModes)
    ports.clear();
    await service.handle(conn(1), vote(1, 'x'));
    expect(errors(ports.messagesTo('c1'))).toEqual(['wrong_phase']);
  });

  it('参加者でない接続、別の部屋の接続状態は invalid_field', async () => {
    const { service, ids, ports } = await playedUntilVoting(2);
    await service.handle(
      { connectionId: 'stranger', geohash: null, roomId: ROOM_ID },
      vote(0, ids[0] as string),
    );
    await service.handle(
      { connectionId: 'c1', geohash: null, roomId: null },
      vote(1, ids[1] as string),
    );
    expect(errors(ports.messagesTo('stranger'))).toEqual(['invalid_field']);
    expect(errors(ports.messagesTo('c1'))).toEqual(['invalid_field']);
  });

  it('投票の中身(誰が誰に)は、finished になるまで game_state のどこにも出ない', async () => {
    const { service, ids, ports } = await playedUntilVoting(3);
    await service.handle(conn(1), vote(1, ids[1] as string));
    const views = ports.sent.flatMap((s) =>
      s.message.type === 'game_state' ? [s.message.view] : [],
    );
    expect(views.length).toBeGreaterThan(0);
    for (const view of views) {
      expect(Object.keys(view.votes ?? {}).sort()).toEqual(['cast', 'needed']);
      expect(view.result).toBeNull();
    }
    const json = JSON.stringify(ports.sent);
    expect(json).not.toContain('tally');
  });
});
