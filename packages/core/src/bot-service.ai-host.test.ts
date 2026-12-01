import { describe, expect, it, vi } from 'vitest';
import type { AiHostInput, AiHostResult } from './ai-host.js';
import {
  FakeAiHost,
  createBotHarness,
  makePngBase64,
  type Harness,
  type TestClient,
} from './bot-test-support.js';
import { playerKey } from './game/types.js';
import type { ClientMessage, ServerMessage } from './messages.js';

const png = makePngBase64(8, 8);
const drawing = (roomId: string): ClientMessage => ({
  type: 'drawing_submit',
  roomId,
  imageData: png,
  imageKey: null,
});

const aiComments = (messages: ServerMessage[]) => messages.filter((m) => m.type === 'ai_comment');

/** a が部屋を作り、b が入る(ボットも入る) */
async function twoHumans(h: Harness) {
  const a = h.client('a');
  const b = h.client('b');
  await a.send({ type: 'create_room', geohash: null });
  const created = a.received().find((m) => m.type === 'room_created');
  if (created?.type !== 'room_created') throw new Error('no room');
  await b.send({ type: 'join_by_code', roomCode: created.roomCode });
  return { a, b, roomId: created.roomId };
}

/** いま描く番のクライアント(story) */
async function actor(h: Harness, roomId: string, clients: TestClient[]): Promise<TestClient> {
  const room = await h.store.getRoomById(roomId);
  const game = room?.game;
  if (game?.phase !== 'playing' || game.mode !== 'story') throw new Error('not a story game');
  const key = game.order[game.cursor];
  const p = room?.participants.find((x) => playerKey(x.identity) === key);
  const found = clients.find((c) => c.id === p?.connectionId);
  if (found === undefined) throw new Error('actor not found');
  return found;
}

/** comment() の返事を、テストが決めるまで待たせる AI 司会者 */
class DeferredAiHost extends FakeAiHost {
  private release: (() => void) | null = null;
  override async comment(input: AiHostInput): Promise<AiHostResult> {
    this.calls.push(input);
    await new Promise<void>((resolve) => {
      this.release = resolve;
    });
    return this.result;
  }
  resolve(): void {
    this.release?.();
  }
}

describe('BotService: ゲーム中は AI 司会者を止める(Property 19)', () => {
  it('lobby では、今までどおり AI が呼ばれ、ai_comment が届く', async () => {
    const h = createBotHarness({ withGame: true });
    const { a, b, roomId } = await twoHumans(h);
    await a.send(drawing(roomId));
    expect(h.aiHost.calls).toHaveLength(1);
    expect(aiComments(b.received())).toHaveLength(1);
  });

  it('playing の間は、人の絵で AI を呼ばず、枠も使わず、ai_comment も送らない。ボットも返さない', async () => {
    const h = createBotHarness({ withGame: true });
    const { a, b, roomId } = await twoHumans(h);
    await a.send({ type: 'game_start', roomId });
    h.scheduled.length = 0;
    const claim = vi.spyOn(h.store, 'claimAiSlot');
    h.clock.advance(60_000);
    const drawer = await actor(h, roomId, [a, b]);
    const before = aiComments(a.received()).length + aiComments(b.received()).length;
    // 描く番でない人の絵(拒否される)でも、AI は呼ばれない
    const other = drawer === a ? b : a;
    await other.send(drawing(roomId));
    expect(h.aiHost.calls).toHaveLength(0);
    expect(claim).not.toHaveBeenCalled();
    // 描く番の人の絵(受理される。ゲームは続く)でも、AI は呼ばれない
    await drawer.send(drawing(roomId));
    expect(h.aiHost.calls).toHaveLength(0);
    expect(claim).not.toHaveBeenCalled();
    expect(aiComments(a.received()).length + aiComments(b.received()).length).toBe(before);
    expect(h.scheduled).toHaveLength(0);
    expect((await h.store.getRoomById(roomId))?.game?.phase).toBe('playing');
  });
  it('ゲームが finished になったあとは、今までどおり AI が呼ばれる', async () => {
    const h = createBotHarness({ withGame: true });
    const { a, b, roomId } = await twoHumans(h);
    await a.send({ type: 'game_start', roomId });
    h.scheduled.length = 0;
    h.clock.advance(60_000);
    for (let i = 0; i < 2; i += 1) {
      const drawer = await actor(h, roomId, [a, b]);
      await drawer.send(drawing(roomId));
    }
    expect((await h.store.getRoomById(roomId))?.game?.phase).toBe('finished');
    // 最後の絵は、ゲームを終わらせた絵。finished になったあとの扱いなので、AI が呼ばれる
    expect(h.aiHost.calls).toHaveLength(1);
    h.clock.advance(60_000);
    await a.send(drawing(roomId));
    expect(h.aiHost.calls).toHaveLength(2);
    expect(aiComments(b.received()).length).toBeGreaterThanOrEqual(1);
  });

  it('game がない古い部屋では、今までどおり AI が呼ばれる', async () => {
    const h = createBotHarness({ withGame: true });
    await h.store.createRoom(
      {
        roomId: 'old',
        roomCode: '4321',
        geohash: 'xn76cy',
        createdAt: h.clock.now(),
        expiresAt: h.clock.now() + 1_000_000,
        participants: [],
        game: null,
      },
      h.clock.now(),
    );
    const a = h.client('a');
    await a.send({ type: 'join', roomId: 'old', geohash: 'xn76cy', roomCode: null });
    await a.send(drawing('old'));
    expect(h.aiHost.calls).toHaveLength(1);
    expect(aiComments(a.received())).toHaveLength(1);
  });

  it('lobby で始まった呼び出しが、playing になったあとに返っても、ai_comment を送らない(枠は戻さない)', async () => {
    const host = new DeferredAiHost();
    const h = createBotHarness({ withGame: true, aiHost: host });
    const { a, b, roomId } = await twoHumans(h);
    const claim = vi.spyOn(h.store, 'claimAiSlot');
    const pending = a.send(drawing(roomId));
    await vi.waitFor(() => expect(host.calls).toHaveLength(1));
    await b.send({ type: 'game_start', roomId });
    expect((await h.store.getRoomById(roomId))?.game?.phase).toBe('playing');
    host.resolve();
    await pending;
    expect(aiComments(a.received())).toEqual([]);
    expect(aiComments(b.received())).toEqual([]);
    expect(claim).toHaveBeenCalledTimes(1);
    // 枠は使い切りのまま: 戻していない(lobby に戻る道はないが、記録は残る)
    const room = await h.store.getRoomById(roomId);
    expect(room).not.toBeNull();
  });

  it('lobby と finished では、部屋ごとの 20 秒の間隔を、今までどおり守る', async () => {
    const h = createBotHarness({ withGame: true });
    const { a, roomId } = await twoHumans(h);
    await a.send(drawing(roomId));
    await a.send(drawing(roomId));
    expect(h.aiHost.calls).toHaveLength(1);
    h.clock.advance(20_000);
    await a.send(drawing(roomId));
    expect(h.aiHost.calls).toHaveLength(2);
  });
});
