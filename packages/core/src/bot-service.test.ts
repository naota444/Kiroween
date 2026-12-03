import { describe, expect, it, vi } from 'vitest';
import {
  FakeAiHost,
  createBotHarness,
  makeAssets,
  makePngBase64,
  sentToBots,
  type Harness,
  type TestClient,
} from './bot-test-support.js';
import { botConnectionId, isBotConnectionId } from './bot-ports.js';
import { MAX_PARTICIPANTS, type ServerMessage } from './messages.js';
import type { ConnectionState } from './room-types.js';

/** 位置なしの部屋を作り、作った人を参加させる。部屋番号と roomId を返す */
async function createRoom(client: TestClient): Promise<{ roomId: string; roomCode: string }> {
  await client.send({ type: 'create_room', geohash: null });
  const created = client
    .received()
    .find((m): m is Extract<ServerMessage, { type: 'room_created' }> => m.type === 'room_created');
  if (created === undefined) throw new Error('room_created not received');
  return { roomId: created.roomId, roomCode: created.roomCode };
}

async function participantsOf(h: Harness, roomId: string) {
  return (await h.store.getRoomById(roomId))?.participants ?? [];
}

const botsIn = async (h: Harness, roomId: string) =>
  (await participantsOf(h, roomId)).filter((p) => isBotConnectionId(p.connectionId));

describe('BotService: bot join and leave', () => {
  it('adds one bot when the first human joins a room', async () => {
    const h = createBotHarness();
    const a = h.client('a');
    const { roomId } = await createRoom(a);
    const participants = await participantsOf(h, roomId);
    expect(participants).toHaveLength(2);
    expect(participants.filter((p) => isBotConnectionId(p.connectionId))).toHaveLength(1);
    expect(participants.some((p) => p.connectionId === botConnectionId(roomId))).toBe(true);
  });

  it('does not add a second bot when another human joins', async () => {
    const h = createBotHarness();
    const a = h.client('a');
    const b = h.client('b');
    const { roomId, roomCode } = await createRoom(a);
    await b.send({ type: 'join_by_code', roomCode });
    const participants = await participantsOf(h, roomId);
    expect(participants).toHaveLength(3);
    expect(await botsIn(h, roomId)).toHaveLength(1);
  });

  it('does not add a bot to a room that is already full of humans', async () => {
    const h = createBotHarness();
    // ボットを経由せず、RoomService だけで人が MAX_PARTICIPANTS 人の部屋を作る
    const creator: ConnectionState = { connectionId: 'p0', geohash: null, roomId: null };
    const creatorState = await h.roomService.handleMessage(creator, {
      type: 'create_room',
      geohash: null,
    });
    const created = h.ports.messagesTo('p0').find((m) => m.type === 'room_created');
    if (created?.type !== 'room_created') throw new Error('room_created not received');
    for (let i = 1; i < MAX_PARTICIPANTS; i += 1) {
      const state: ConnectionState = { connectionId: `p${i}`, geohash: null, roomId: null };
      await h.roomService.handleMessage(state, {
        type: 'join_by_code',
        roomCode: created.roomCode,
      });
    }
    expect(await participantsOf(h, created.roomId)).toHaveLength(MAX_PARTICIPANTS);
    // 人の1人がボット付きの経路で参加し直しても、ボットは入れない
    const p0 = h.client('p0');
    p0.state = creatorState;
    await p0.send({ type: 'join_by_code', roomCode: created.roomCode });
    expect(await participantsOf(h, created.roomId)).toHaveLength(MAX_PARTICIPANTS);
    expect(await botsIn(h, created.roomId)).toHaveLength(0);
  });
  it('counts the bot toward the participant limit', async () => {
    const h = createBotHarness();
    const a = h.client('a');
    const { roomId, roomCode } = await createRoom(a); // 人1 + ボット1
    // 人があと MAX_PARTICIPANTS - 2 人入ると満員になる
    for (let i = 0; i < MAX_PARTICIPANTS - 2; i += 1) {
      await h.client(`h${i}`).send({ type: 'join_by_code', roomCode });
    }
    expect(await participantsOf(h, roomId)).toHaveLength(MAX_PARTICIPANTS);
    const late = h.client('late');
    await late.send({ type: 'join_by_code', roomCode });
    expect(late.received().some((m) => m.type === 'error' && m.code === 'room_full')).toBe(true);
    expect(await participantsOf(h, roomId)).toHaveLength(MAX_PARTICIPANTS);
  });

  it('gives the bot an identity that differs from every other participant', async () => {
    const h = createBotHarness();
    const a = h.client('a');
    const { roomId, roomCode } = await createRoom(a);
    for (let i = 0; i < 4; i += 1) await h.client(`h${i}`).send({ type: 'join_by_code', roomCode });
    const identities = (await participantsOf(h, roomId)).map(
      (p) => `${p.identity.color}:${p.identity.icon}`,
    );
    expect(new Set(identities).size).toBe(identities.length);
  });

  it('tells the other participants about the bot with a normal participant_joined', async () => {
    const h = createBotHarness();
    const a = h.client('a');
    const { roomId } = await createRoom(a);
    const bot = (await botsIn(h, roomId))[0];
    const joined = a.received().find((m) => m.type === 'participant_joined');
    expect(joined).toBeDefined();
    if (joined?.type !== 'participant_joined') throw new Error('unreachable');
    expect(joined.participant).toEqual(bot?.identity);
    // ワイヤー上で、ボットだと分かる項目がない
    expect(Object.keys(joined.participant).sort()).toEqual(['color', 'icon']);
    expect(JSON.stringify(joined)).not.toMatch(/bot/i);
  });

  it('removes the bot when the last human leaves', async () => {
    const h = createBotHarness();
    const a = h.client('a');
    const b = h.client('b');
    const { roomId, roomCode } = await createRoom(a);
    await b.send({ type: 'join_by_code', roomCode });
    await a.send({ type: 'leave', roomId });
    expect(await botsIn(h, roomId)).toHaveLength(1); // まだ b がいる
    await b.send({ type: 'leave', roomId });
    expect(await participantsOf(h, roomId)).toHaveLength(0);
  });

  it('removes the bot when the last human disconnects', async () => {
    const h = createBotHarness();
    const a = h.client('a');
    const { roomId } = await createRoom(a);
    await a.disconnect();
    expect(await participantsOf(h, roomId)).toHaveLength(0);
  });

  it('removes the bot from the old room when the human moves to another room', async () => {
    const h = createBotHarness();
    const a = h.client('a');
    const b = h.client('b');
    const first = await createRoom(a);
    const second = await createRoom(b);
    await a.send({ type: 'join_by_code', roomCode: second.roomCode });
    expect(await participantsOf(h, first.roomId)).toHaveLength(0);
    expect(await botsIn(h, second.roomId)).toHaveLength(1);
  });

  it('deletes the room when the last human leaves and the bot leaves, so a later join fails (decision 47)', async () => {
    const h = createBotHarness();
    const a = h.client('a');
    const { roomId, roomCode } = await createRoom(a);
    await a.send({ type: 'leave', roomId });
    expect(await h.store.getRoomById(roomId)).toBeNull();
    const b = h.client('b');
    await b.send({ type: 'join_by_code', roomCode });
    expect(b.received().some((m) => m.type === 'error' && m.code === 'room_not_found')).toBe(true);
    expect(h.ports.sent.every((s) => !isBotConnectionId(s.to))).toBe(true);
  });

  it('does not add a bot for a join that fails, or for a list subscription', async () => {
    const h = createBotHarness();
    const a = h.client('a');
    await a.send({ type: 'join_by_code', roomCode: '9999' }); // 存在しない
    expect(a.received().some((m) => m.type === 'error')).toBe(true);
    await a.send({ type: 'join', geohash: 'xn76cy', roomId: null, roomCode: null });
    expect(a.state.roomId).toBeNull();
    expect(h.ports.sent.every((s) => !isBotConnectionId(s.to))).toBe(true);
  });

  it('never sends a message to a bot connection', async () => {
    const h = createBotHarness();
    const a = h.client('a');
    const { roomId, roomCode } = await createRoom(a);
    await h.client('b').send({ type: 'join_by_code', roomCode });
    await a.send({ type: 'leave', roomId });
    expect(sentToBots(h.ports)).toEqual([]);
  });

  it('does not start anything by itself (no timers, no work without a human message)', async () => {
    const h = createBotHarness();
    const a = h.client('a');
    await createRoom(a);
    expect(h.scheduled).toHaveLength(0);
    expect(h.aiHost.calls).toHaveLength(0);
  });
});

// ---- 絵の受理のあと(AI のコメントとボットの返信)----

const PNG = makePngBase64(16, 16);

async function drawing(client: TestClient, roomId: string, imageData: string = PNG): Promise<void> {
  await client.send({ type: 'drawing_submit', roomId, imageData, imageKey: null });
}

const drawingsTo = (client: TestClient) =>
  client.received().filter((m) => m.type === 'drawing_added');
const commentsTo = (client: TestClient) => client.received().filter((m) => m.type === 'ai_comment');

describe('BotService: bot drawing and AI host', () => {
  it('asks the AI host once, sends ai_comment, and schedules exactly one bot drawing', async () => {
    const h = createBotHarness();
    const a = h.client('a');
    const { roomId } = await createRoom(a);
    await drawing(a, roomId);
    expect(h.aiHost.calls).toHaveLength(1);
    expect(h.aiHost.calls[0]).toEqual({ roomId, imageData: PNG });
    expect(commentsTo(a)).toEqual([{ type: 'ai_comment', roomId, text: 'Nice cat!' }]);
    expect(h.scheduled).toHaveLength(1);
    expect(h.scheduled[0]?.ms).toBeGreaterThanOrEqual(1000);
    expect(h.scheduled[0]?.ms).toBeLessThanOrEqual(5000);
    expect(drawingsTo(a)).toHaveLength(1); // 人の絵だけ。ボットの絵はまだ
    await h.runScheduled();
    expect(drawingsTo(a)).toHaveLength(2);
    expect(h.scheduled).toHaveLength(0); // ボットの絵は、さらにボットの絵を呼ばない
    expect(sentToBots(h.ports)).toEqual([]);
  });

  it('draws one prepared picture as the bot, using the same path as a human drawing', async () => {
    const assets = makeAssets(['cat', 'house', 'sun']);
    const h = createBotHarness({ preparedDrawings: assets });
    const a = h.client('a');
    const { roomId } = await createRoom(a);
    await drawing(a, roomId);
    await h.runScheduled();
    const added = drawingsTo(a);
    const botDrawing = added[1];
    if (botDrawing?.type !== 'drawing_added') throw new Error('bot drawing missing');
    expect(assets.map((x) => x.imageData)).toContain(botDrawing.imageData);
    expect(botDrawing.seq).toBe(2);
    const bot = (await botsIn(h, roomId))[0];
    expect(botDrawing.sender).toEqual(bot?.identity);
    expect(await h.store.listDrawings(roomId)).toHaveLength(2);
  });

  it('picks the bot drawing whose subject matches what the AI host recognized', async () => {
    const assets = makeAssets(['cat', 'house', 'sun']);
    const aiHost = new FakeAiHost({
      ok: true,
      unsafe: false,
      comment: 'A house!',
      subject: 'house',
    });
    const h = createBotHarness({ preparedDrawings: assets, aiHost });
    const a = h.client('a');
    const { roomId } = await createRoom(a);
    await drawing(a, roomId);
    await h.runScheduled();
    const botDrawing = drawingsTo(a)[1];
    if (botDrawing?.type !== 'drawing_added') throw new Error('bot drawing missing');
    expect(botDrawing.imageData).toBe(assets[1]?.imageData);
  });

  it('schedules one bot drawing per human drawing, and none in a room without a bot', async () => {
    const h = createBotHarness();
    const a = h.client('a');
    const { roomId } = await createRoom(a);
    for (let i = 0; i < 3; i += 1) await drawing(a, roomId);
    expect(h.scheduled).toHaveLength(3);
    // ボットのいない部屋(ボットを経由せずに作った部屋)
    const solo: ConnectionState = { connectionId: 'solo', geohash: null, roomId: null };
    const soloState = await h.roomService.handleMessage(solo, {
      type: 'create_room',
      geohash: null,
    });
    h.scheduled.length = 0;
    const s = h.client('solo');
    s.state = soloState;
    await drawing(s, soloState.roomId ?? '');
    expect(h.scheduled).toHaveLength(0);
  });

  it('claims at most one AI slot per 20 seconds in a room, and still delivers every drawing', async () => {
    const h = createBotHarness();
    const a = h.client('a');
    const { roomId } = await createRoom(a);
    await drawing(a, roomId);
    await h.runScheduled(); // ボットの絵の枠も、20秒以内なので拒否される
    await drawing(a, roomId);
    expect(h.aiHost.calls).toHaveLength(1);
    expect(drawingsTo(a)).toHaveLength(3); // 人2枚 + ボット1枚
    h.clock.advance(20_000);
    await drawing(a, roomId);
    expect(h.aiHost.calls).toHaveLength(2);
  });

  it('does not call the AI host when the daily cap is reached, but the bot still draws', async () => {
    const h = createBotHarness({ aiLimits: { windowMs: 20_000, dailyCap: 0 } });
    const a = h.client('a');
    const { roomId } = await createRoom(a);
    await drawing(a, roomId);
    expect(h.aiHost.calls).toHaveLength(0);
    expect(commentsTo(a)).toHaveLength(0);
    expect(h.logs).toEqual(['{"type":"ai_daily_cap_reached","cap":0}']);
    expect(h.logs[0]).not.toContain(roomId);
    await h.runScheduled();
    expect(drawingsTo(a)).toHaveLength(2); // ランダムな事前の絵で返す
  });

  it.each([
    ['not a PNG', 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'],
    ['wider than 512 px', makePngBase64(513, 8)],
    ['taller than 512 px', makePngBase64(8, 513)],
  ])('does not claim a slot or call the AI host for an image that is %s', async (_name, image) => {
    const h = createBotHarness();
    const claim = vi.spyOn(h.store, 'claimAiSlot');
    const a = h.client('a');
    const { roomId } = await createRoom(a);
    await drawing(a, roomId, image);
    expect(claim).not.toHaveBeenCalled();
    expect(h.aiHost.calls).toHaveLength(0);
    expect(drawingsTo(a)).toHaveLength(1); // 絵は配られる
    expect(h.scheduled).toHaveLength(1); // ボットは返す
  });

  it('keeps delivering when the AI host fails, and sends no comment', async () => {
    const aiHost = new FakeAiHost({ ok: false });
    const h = createBotHarness({ aiHost });
    const a = h.client('a');
    const { roomId } = await createRoom(a);
    await drawing(a, roomId);
    expect(drawingsTo(a)).toHaveLength(1);
    expect(commentsTo(a)).toHaveLength(0);
    await h.runScheduled();
    expect(drawingsTo(a)).toHaveLength(2);
    expect(a.received().some((m) => m.type === 'error')).toBe(false);
  });

  it('treats a throwing claimAiSlot as a refusal', async () => {
    const h = createBotHarness();
    vi.spyOn(h.store, 'claimAiSlot').mockRejectedValue(new Error('store down'));
    const a = h.client('a');
    const { roomId } = await createRoom(a);
    await drawing(a, roomId);
    expect(h.aiHost.calls).toHaveLength(0);
    expect(drawingsTo(a)).toHaveLength(1);
    expect(h.scheduled).toHaveLength(1);
  });

  it('sends no comment about an unsafe drawing when the host gives none, and changes the subject when it does', async () => {
    const silent = new FakeAiHost({ ok: true, unsafe: true, comment: null, subject: null });
    const h1 = createBotHarness({ aiHost: silent });
    const a1 = h1.client('a');
    const r1 = await createRoom(a1);
    await drawing(a1, r1.roomId);
    expect(commentsTo(a1)).toHaveLength(0);
    expect(h1.scheduled).toHaveLength(1);

    const redirect = new FakeAiHost({
      ok: true,
      unsafe: true,
      comment: "Let's try drawing something else!",
      subject: null,
    });
    const h2 = createBotHarness({ aiHost: redirect });
    const a2 = h2.client('a');
    const r2 = await createRoom(a2);
    await drawing(a2, r2.roomId);
    expect(commentsTo(a2)).toEqual([
      { type: 'ai_comment', roomId: r2.roomId, text: "Let's try drawing something else!" },
    ]);
  });

  it('subtracts the time the AI call took from the bot delay', async () => {
    const aiHost = new FakeAiHost();
    const h = createBotHarness({ aiHost });
    const original = aiHost.comment.bind(aiHost);
    aiHost.comment = async (input) => {
      h.clock.advance(3000); // AI の呼び出しに 3 秒かかった
      return original(input);
    };
    const a = h.client('a');
    const { roomId } = await createRoom(a);
    await drawing(a, roomId);
    expect(h.scheduled[0]?.ms).toBeLessThanOrEqual(2000);
    expect(h.scheduled[0]?.ms).toBeGreaterThanOrEqual(0);
  });

  it('does not draw after the last human has left', async () => {
    const h = createBotHarness();
    const a = h.client('a');
    const { roomId } = await createRoom(a);
    await drawing(a, roomId);
    await a.send({ type: 'leave', roomId });
    await h.runScheduled();
    // 部屋は消えた(判断 47)。ボットの絵は書かれない
    expect(await h.store.getRoomById(roomId)).toBeNull();
    expect(await h.store.listDrawings(roomId)).toEqual([]);
  });

  it('dispose() cancels the pending bot drawing', async () => {
    const h = createBotHarness({ defaultScheduler: true, botDelayMs: { min: 50, max: 50 } });
    vi.useFakeTimers();
    try {
      const a = h.client('a');
      const { roomId } = await createRoom(a);
      await drawing(a, roomId);
      h.botService.dispose();
      await vi.advanceTimersByTimeAsync(1000);
      expect(drawingsTo(a)).toHaveLength(1); // ボットの絵は出ない
    } finally {
      vi.useRealTimers();
    }
  });

  it('runs the default timer only because of a human drawing', async () => {
    const h = createBotHarness({ defaultScheduler: true, botDelayMs: { min: 50, max: 50 } });
    vi.useFakeTimers();
    try {
      const a = h.client('a');
      const { roomId } = await createRoom(a);
      expect(vi.getTimerCount()).toBe(0); // 参加だけでは、タイマーは動かない
      await drawing(a, roomId);
      expect(vi.getTimerCount()).toBe(1);
      await vi.advanceTimersByTimeAsync(100);
      expect(drawingsTo(a)).toHaveLength(2);
      expect(vi.getTimerCount()).toBe(0);
      h.botService.dispose();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('BotService: ensureBotsAtLeast (複数のボット)', () => {
  const idsOf = async (h: Harness, roomId: string) =>
    (await botsIn(h, roomId)).map((p) => p.connectionId).sort();

  it('1 人(人 1 + ボット 1)の部屋を 4 人にすると、ボットが 2 体増える', async () => {
    const h = createBotHarness();
    const a = h.client('a');
    const { roomId } = await createRoom(a);
    expect(await h.botService.ensureBotsAtLeast(roomId, 4)).toBe(2);
    expect(await participantsOf(h, roomId)).toHaveLength(4);
    expect(await idsOf(h, roomId)).toEqual(
      [botConnectionId(roomId), botConnectionId(roomId, 2), botConnectionId(roomId, 3)].sort(),
    );
  });

  it('既存の bot:<roomId> が 1 体目のままで、ID は重複しない', async () => {
    const h = createBotHarness();
    const a = h.client('a');
    const { roomId } = await createRoom(a);
    await h.botService.ensureBotsAtLeast(roomId, 6);
    const ids = (await participantsOf(h, roomId)).map((p) => p.connectionId);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain(botConnectionId(roomId));
    expect(ids).toContain('a');
  });

  it('人 2 + ボット 1 の 3 人なら、1 体だけ足す', async () => {
    const h = createBotHarness();
    const a = h.client('a');
    const b = h.client('b');
    const { roomId, roomCode } = await createRoom(a);
    await b.send({ type: 'join_by_code', roomCode });
    expect(await h.botService.ensureBotsAtLeast(roomId, 4)).toBe(1);
    expect(await participantsOf(h, roomId)).toHaveLength(4);
  });

  it('すでに total 人以上なら、何も足さない', async () => {
    const h = createBotHarness();
    const a = h.client('a');
    const { roomId } = await createRoom(a);
    await h.botService.ensureBotsAtLeast(roomId, 5);
    expect(await h.botService.ensureBotsAtLeast(roomId, 4)).toBe(0);
    expect(await h.botService.ensureBotsAtLeast(roomId, 5)).toBe(0);
    expect(await participantsOf(h, roomId)).toHaveLength(5);
  });

  it('定員を超える指定では、満員で止まる', async () => {
    const h = createBotHarness();
    const a = h.client('a');
    const { roomId } = await createRoom(a);
    await h.botService.ensureBotsAtLeast(roomId, MAX_PARTICIPANTS + 5);
    expect(await participantsOf(h, roomId)).toHaveLength(MAX_PARTICIPANTS);
  });

  it('人がいない部屋・存在しない部屋には何もしない', async () => {
    const h = createBotHarness();
    expect(await h.botService.ensureBotsAtLeast('nope', 4)).toBe(0);
    const a = h.client('a');
    const { roomId } = await createRoom(a);
    await a.send({ type: 'leave', roomId });
    expect(await h.botService.ensureBotsAtLeast(roomId, 4)).toBe(0);
  });

  it('足したボットは、人と同じ participant_joined を人に送り、ボットには送らない', async () => {
    const h = createBotHarness();
    const a = h.client('a');
    const { roomId } = await createRoom(a);
    const before = a.received().filter((m) => m.type === 'participant_joined').length;
    await h.botService.ensureBotsAtLeast(roomId, 4);
    const joined = a.received().filter((m) => m.type === 'participant_joined').length;
    expect(joined - before).toBe(2);
    expect(sentToBots(h.ports)).toEqual([]);
  });

  it('識別(色とアイコン)は全員で重ならない', async () => {
    const h = createBotHarness();
    const a = h.client('a');
    const { roomId } = await createRoom(a);
    await h.botService.ensureBotsAtLeast(roomId, MAX_PARTICIPANTS);
    const tokens = (await participantsOf(h, roomId)).map(
      (p) => `${p.identity.color}:${p.identity.icon}`,
    );
    expect(new Set(tokens).size).toBe(tokens.length);
  });

  it('人が全員退出すると、全てのボットが消える', async () => {
    const h = createBotHarness();
    const a = h.client('a');
    const { roomId } = await createRoom(a);
    await h.botService.ensureBotsAtLeast(roomId, 5);
    await a.send({ type: 'leave', roomId });
    expect(await participantsOf(h, roomId)).toHaveLength(0);
  });

  it('人が全員切断しても、全てのボットが消える', async () => {
    const h = createBotHarness();
    const a = h.client('a');
    const { roomId } = await createRoom(a);
    await h.botService.ensureBotsAtLeast(roomId, 5);
    await a.disconnect();
    expect(await participantsOf(h, roomId)).toHaveLength(0);
  });

  it('人が残っているあいだは、ボットは消えない', async () => {
    const h = createBotHarness();
    const a = h.client('a');
    const b = h.client('b');
    const { roomId, roomCode } = await createRoom(a);
    await b.send({ type: 'join_by_code', roomCode });
    await h.botService.ensureBotsAtLeast(roomId, 5);
    await a.send({ type: 'leave', roomId });
    expect(await botsIn(h, roomId)).toHaveLength(3);
  });

  it('1 体目が先にいなくなっても、いない番号の最小(1)から使う', async () => {
    const h = createBotHarness();
    const a = h.client('a');
    const { roomId } = await createRoom(a);
    await h.botService.ensureBotsAtLeast(roomId, 3);
    await h.roomService.handleMessage(
      { connectionId: botConnectionId(roomId), geohash: null, roomId },
      { type: 'leave', roomId },
    );
    await h.botService.ensureBotsAtLeast(roomId, 3);
    expect(await idsOf(h, roomId)).toContain(botConnectionId(roomId));
  });

  it('複数のボットがいても、ボットの絵は 1 枚だけ返る', async () => {
    const h = createBotHarness();
    const a = h.client('a');
    const { roomId } = await createRoom(a);
    await h.botService.ensureBotsAtLeast(roomId, 4);
    await a.send({
      type: 'drawing_submit',
      roomId,
      imageData: makePngBase64(16, 16),
      imageKey: null,
    });
    expect(h.scheduled).toHaveLength(1);
    await h.runScheduled();
    const drawings = a.received().filter((m) => m.type === 'drawing_added');
    expect(drawings).toHaveLength(2); // 人の絵とボットの絵
  });
});
