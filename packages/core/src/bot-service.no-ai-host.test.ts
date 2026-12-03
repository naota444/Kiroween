import { describe, expect, it, vi } from 'vitest';
import {
  FakeAiHost,
  createBotHarness,
  makeAssets,
  makePngBase64,
  START,
} from './bot-test-support.js';
import type { Harness, TestClient } from './bot-test-support.js';
import { createBotRoomServices } from './bot-services.js';
import { createManualClock } from './clock.js';
import { playerKey } from './game/types.js';
import { MemoryRoomStore } from './memory-room-store.js';
import type { ClientMessage, ServerMessage } from './messages.js';
import { SKIP_AFTER_MS } from './room-modes.js';
import {
  createFakePorts,
  createSequentialIds,
  simpleOrderRooms,
} from './testing/room-service-fixture.js';

// プレイテスト 4: AI 司会者は、渡さなければ、どの場面でも呼ばれない(要件 19、Property 33)
const png = makePngBase64(8, 8);
const drawing = (roomId: string): ClientMessage => ({
  type: 'drawing_submit',
  roomId,
  imageData: png,
  imageKey: null,
});
const aiComments = (messages: ServerMessage[]) => messages.filter((m) => m.type === 'ai_comment');

async function twoHumans(h: Harness) {
  const a = h.client('a');
  const b = h.client('b');
  await a.send({ type: 'create_room', geohash: null });
  const created = a.received().find((m) => m.type === 'room_created');
  if (created?.type !== 'room_created') throw new Error('no room');
  await b.send({ type: 'join_by_code', roomCode: created.roomCode });
  return { a, b, roomId: created.roomId };
}

async function storyActor(h: Harness, roomId: string, clients: TestClient[]): Promise<TestClient> {
  const room = await h.store.getRoomById(roomId);
  const game = room?.game;
  if (game?.phase !== 'playing' || game.mode !== 'story') throw new Error('not a story game');
  const key = game.order[game.turn];
  const p = room?.participants.find((x) => playerKey(x.identity) === key);
  const found = clients.find((c) => c.id === p?.connectionId);
  if (found === undefined) throw new Error('actor not found');
  return found;
}

describe('AI 司会者を渡さないとき(Property 33)', () => {
  it('lobby、playing、finished のどこで人が描いても、AI 司会者も claimAiSlot も呼ばれず、ai_comment もない', async () => {
    const h = createBotHarness({ noAiHost: true, withGame: true, botJoinsRooms: false });
    const claim = vi.spyOn(h.store, 'claimAiSlot');
    const { a, b, roomId } = await twoHumans(h);
    // lobby
    await a.send(drawing(roomId));
    // playing(story を最後まで。4コマ)
    await a.send({ type: 'game_start', roomId });
    for (let i = 0; i < 4; i += 1) {
      const mover = await storyActor(h, roomId, [a, b]);
      await mover.send(drawing(roomId));
    }
    expect((await h.store.getRoomById(roomId))?.game?.phase).toBe('finished');
    // finished
    h.clock.advance(SKIP_AFTER_MS);
    await b.send(drawing(roomId));
    await h.runScheduled();
    expect(h.aiHost.calls).toHaveLength(0);
    expect(claim).not.toHaveBeenCalled();
    expect(aiComments(h.ports.sent.map((s) => s.message))).toEqual([]);
  });

  it('ゲームのない古い部屋でも、ボットがいても、呼ばれない', async () => {
    const h = createBotHarness({ noAiHost: true, botJoinsRooms: true });
    const claim = vi.spyOn(h.store, 'claimAiSlot');
    await h.store.createRoom(
      {
        roomId: 'old',
        roomCode: '4321',
        geohash: null,
        createdAt: START,
        expiresAt: START + 1_000_000,
        participants: [],
        game: null,
      },
      START,
    );
    const a = h.client('a');
    await a.send({ type: 'join', roomId: 'old', geohash: 'xn76cy', roomCode: null });
    await a.send(drawing('old'));
    await h.runScheduled(); // ボットの返し絵(あれば)も
    expect(h.aiHost.calls).toHaveLength(0);
    expect(claim).not.toHaveBeenCalled();
    expect(aiComments(a.received())).toEqual([]);
  });

  it('わざわざ AI 司会者を渡したときだけ、lobby で呼ばれる(戻せることの確認)', async () => {
    const h = createBotHarness({ botJoinsRooms: false });
    const { a, roomId } = await twoHumans(h);
    await a.send(drawing(roomId));
    expect(h.aiHost.calls).toHaveLength(1);
  });

  it('createBotRoomServices は、aiHost を省略できる。省略したら、人の絵に何も返さない', async () => {
    const store = new MemoryRoomStore();
    const ports = createFakePorts();
    const claim = vi.spyOn(store, 'claimAiSlot');
    const spy = new FakeAiHost(); // 渡さない。呼ばれないことだけを見る
    const { botService } = createBotRoomServices({
      store,
      ports,
      orderRooms: simpleOrderRooms,
      clock: createManualClock(START),
      random: () => 0,
      newId: createSequentialIds('room'),
      preparedDrawings: makeAssets(['cat', 'house', 'sun']),
      scheduleDelay: () => undefined,
    });
    let state = await botService.handleMessageWithBot(
      { connectionId: 'a', geohash: null, roomId: null },
      { type: 'create_room', geohash: null },
    );
    state = await botService.handleMessageWithBot(state, drawing(state.roomId ?? ''));
    expect(state.roomId).not.toBeNull();
    expect(spy.calls).toHaveLength(0);
    expect(claim).not.toHaveBeenCalled();
    expect(aiComments(ports.sent.map((s) => s.message))).toEqual([]);
    expect(ports.sent.some((s) => s.message.type === 'drawing_added')).toBe(true);
  });
});
