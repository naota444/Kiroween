import { describe, expect, it } from 'vitest';
import { createBotHarness, sentToBots, type Harness, type TestClient } from './bot-test-support.js';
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

  it('adds a bot again when a human joins a room whose bot has left', async () => {
    const h = createBotHarness();
    const a = h.client('a');
    const { roomId, roomCode } = await createRoom(a);
    await a.send({ type: 'leave', roomId });
    expect(await participantsOf(h, roomId)).toHaveLength(0);
    await h.client('b').send({ type: 'join_by_code', roomCode });
    expect(await botsIn(h, roomId)).toHaveLength(1);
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
