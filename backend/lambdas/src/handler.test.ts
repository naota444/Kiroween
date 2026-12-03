// ハンドラー(handler.ts)と ports.ts のテスト。
// 保存先はメモリ、送信口は記録するだけの偽物。RoomService は本物を使う。
import {
  MAX_MESSAGE_BYTES,
  MemoryRoomStore,
  createManualClock,
  neighborCells,
  orderRoomSummaries,
  RoomService,
  isBotConnectionId,
  type AiHost,
  type AiHostInput,
  type AiHostResult,
  type AiJudge,
  type AiJudgeInput,
  type AiWordReader,
  type RoomMode,
  type AiSlotLimits,
  type BotDrawingAsset,
  type ConnectionState,
  type RoomList,
  type ServerMessage,
  SKIP_AFTER_MS,
} from '@doodle-nearby/core';
import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import type { ConnectionStore } from './connection-store.js';
import { createWsHandler, type WsEvent } from './handler.js';
import { BROADCAST_CONCURRENCY, createPorts, type ConnectionSender } from './ports.js';

const BASE = 'u4pruy';
const IMAGE = 'QUJDREVGR0g9';
// AI に送れる PNG(署名と IHDR が正しい 1x1)。ボットの事前の絵(テスト用の仮)にも使う
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==';
const PNG_2 = Buffer.concat([Buffer.from(PNG, 'base64'), Buffer.from([0])]).toString('base64');
const BOT_ASSETS: BotDrawingAsset[] = [
  { imageData: PNG_2, subject: 'cat' },
  { imageData: PNG_2.slice(0, -4) + 'AAAA', subject: 'house' },
];

/** 呼ばれた回数と入力を記録する偽の AI 司会者 */
class FakeAiHost implements AiHost {
  readonly calls: AiHostInput[] = [];
  constructor(
    public result: AiHostResult = { ok: true, unsafe: false, comment: 'Nice one!', subject: 'cat' },
  ) {}
  async comment(input: AiHostInput): Promise<AiHostResult> {
    this.calls.push(input);
    return this.result;
  }
}

/** メモリ上の ConnectionStore。includeInRoom が true なら GSI の絞り込みをせず部屋の中の接続も返す */
class FakeConnectionStore implements ConnectionStore {
  readonly states = new Map<string, ConnectionState>();
  getCalls = 0;
  constructor(private readonly includeInRoom = false) {}
  async get(connectionId: string): Promise<ConnectionState | null> {
    this.getCalls += 1;
    return this.states.get(connectionId) ?? null;
  }
  async put(state: ConnectionState): Promise<void> {
    this.states.set(state.connectionId, { ...state });
  }
  async delete(connectionId: string): Promise<void> {
    this.states.delete(connectionId);
  }
  async listSubscribers(geohash: string): Promise<ConnectionState[]> {
    return [...this.states.values()].filter(
      (s) => s.geohash === geohash && (this.includeInRoom || s.roomId === null),
    );
  }
}

type Sent = { connectionId: string; message: ServerMessage; raw: string };

/** 送信を記録する偽の送信口。失敗させる接続と、遅延(並行数の計測用)を指定できる */
function createFakeSender(options: { delayMs?: number } = {}) {
  const sent: Sent[] = [];
  /** 成功・失敗にかかわらず、post を呼んだ宛先すべて(bot: 宛に呼ばれていないことの確認用) */
  const attempts: string[] = [];
  const gone = new Set<string>();
  const goneStyle: { value: 'name' | 'status' } = { value: 'name' };
  let inFlight = 0;
  let maxInFlight = 0;
  const sender: ConnectionSender = () => ({
    async post(connectionId, data) {
      attempts.push(connectionId);
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      try {
        if (options.delayMs !== undefined) {
          await new Promise((r) => setTimeout(r, options.delayMs));
        } else {
          await Promise.resolve();
        }
        if (gone.has(connectionId)) {
          if (goneStyle.value === 'name')
            throw Object.assign(new Error('gone'), { name: 'GoneException' });
          throw Object.assign(new Error('gone'), { $metadata: { httpStatusCode: 410 } });
        }
        sent.push({ connectionId, message: JSON.parse(data) as ServerMessage, raw: data });
      } finally {
        inFlight -= 1;
      }
    },
  });
  return {
    sender,
    sent,
    attempts,
    gone,
    goneStyle,
    maxInFlight: () => maxInFlight,
    to: (id: string) => sent.filter((s) => s.connectionId === id).map((s) => s.message),
  };
}

function setup(
  options: {
    delayMs?: number;
    aiLimits?: AiSlotLimits;
    aiHost?: FakeAiHost;
    /** true なら、AI 司会者を渡さない(プレイテスト 4 の本番と同じ)。aiHost は呼ばれたかの確認だけに使う */
    noAiHost?: boolean;
    /** 描いて投票の同点を決める AI 審査員(省略すると MockAiJudge) */
    aiJudge?: AiJudge;
    random?: () => number;
    /** picture_chain の絵を読む AI(省略すると MockAiWordReader) */
    aiWordReader?: AiWordReader;
    /** Start で選ぶモードを固定する(乱数や ENABLED_MODES の順番に頼らない) */
    enabledModes?: readonly RoomMode[];
    /** ボットの返信の待ちを、本物の時間で待つ(待つことの確認用)。既定は待たない */
    realSleepMs?: number;
    /** 人の参加でボットを加える(ボットの動きの確認用)。既定は偽(本番と同じ) */
    botJoinsRooms?: boolean;
  } = {},
) {
  const store = new MemoryRoomStore();
  const connections = new FakeConnectionStore();
  const fake = createFakeSender(options);
  const clock = createManualClock(1_000_000);
  const logs: string[] = [];
  const aiHost = options.aiHost ?? new FakeAiHost();
  const sleeps: number[] = [];
  let n = 0;
  const handler = createWsHandler({
    store,
    connections,
    sender: fake.sender,
    orderRooms: orderRoomSummaries,
    clock,
    newId: () => `id-${(n += 1)}`,
    log: (l) => logs.push(l),
    ...(options.noAiHost ? {} : { aiHost }),
    ...(options.aiJudge ? { aiJudge: options.aiJudge } : {}),
    ...(options.random ? { random: options.random } : {}),
    ...(options.aiWordReader ? { aiWordReader: options.aiWordReader } : {}),
    ...(options.enabledModes ? { enabledModes: options.enabledModes } : {}),
    preparedDrawings: BOT_ASSETS,
    ...(options.aiLimits ? { aiLimits: options.aiLimits } : {}),
    ...(options.botJoinsRooms !== undefined ? { botJoinsRooms: options.botJoinsRooms } : {}),
    // ボットの返信の待ち。待たずに、呼ばれた長さだけを記録する
    sleep: async (ms) => {
      sleeps.push(ms);
      if (options.realSleepMs !== undefined) {
        await new Promise((r) => setTimeout(r, options.realSleepMs));
      }
    },
  });
  const ev = (
    routeKey: string,
    connectionId: string,
    body?: unknown,
    extra: Partial<WsEvent> = {},
  ): WsEvent => ({
    requestContext: { routeKey, connectionId, domainName: 'example.test', stage: 'prod' },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    ...extra,
  });
  const connect = (id: string) => handler(ev('$connect', id));
  const send = (id: string, body: unknown, extra: Partial<WsEvent> = {}) =>
    handler(ev('$default', id, body, extra));
  return { store, connections, fake, handler, logs, ev, connect, send, aiHost, sleeps, clock };
}

async function roomCodeOf(t: ReturnType<typeof setup>, id: string): Promise<string> {
  const created = t.fake.to(id).find((m) => m.type === 'room_created');
  if (created?.type !== 'room_created') throw new Error('no room_created');
  return created.roomCode;
}

describe('createWsHandler', () => {
  it('create → join by code → drawing: no bot joins, both receive the drawing and the AI comment', async () => {
    const t = setup();
    await t.connect('conn-aaaa');
    await t.connect('conn-bbbb');
    await t.send('conn-aaaa', { type: 'create_room', geohash: null });
    const code = await roomCodeOf(t, 'conn-aaaa');
    await t.send('conn-bbbb', { type: 'join_by_code', roomCode: code });
    const roomId = t.connections.states.get('conn-aaaa')?.roomId ?? '';
    expect(roomId).not.toBe('');
    expect(t.connections.states.get('conn-bbbb')?.roomId).toBe(roomId);
    await t.send('conn-aaaa', { type: 'drawing_submit', roomId, imageData: PNG, imageKey: null });
    // プレイテスト 1: ボットは部屋に入らない。人の絵1枚だけが届き、AI 司会者のコメントは今までどおり届く
    for (const id of ['conn-aaaa', 'conn-bbbb']) {
      expect(t.fake.to(id).filter((m) => m.type === 'drawing_added')).toHaveLength(1);
      expect(t.fake.to(id).filter((m) => m.type === 'ai_comment')).toHaveLength(1);
      expect(t.fake.to(id).filter((m) => m.type === 'participant_joined')).toHaveLength(
        id === 'conn-aaaa' ? 1 : 0,
      );
    }
    const room = await t.store.getRoomById(roomId);
    expect(room?.participants.map((p) => p.connectionId).sort()).toEqual([
      'conn-aaaa',
      'conn-bbbb',
    ]);
    expect(t.fake.attempts.some((id) => id.startsWith('bot:'))).toBe(false);
  });

  it('accepts a body of exactly MAX_MESSAGE_BYTES and rejects 1 byte over without calling RoomService', async () => {
    const t = setup();
    await t.connect('conn-aaaa');
    const base = '{"type":"leave","roomId":"nope"}';
    const exact = base + ' '.repeat(MAX_MESSAGE_BYTES - Buffer.byteLength(base));
    expect(Buffer.byteLength(exact)).toBe(MAX_MESSAGE_BYTES);
    const getsBefore = t.connections.getCalls;
    await t.send('conn-aaaa', exact);
    expect(t.connections.getCalls).toBeGreaterThan(getsBefore); // 解析を通り RoomService まで進んだ
    expect(
      t.fake.to('conn-aaaa').some((m) => m.type === 'error' && m.code === 'message_too_large'),
    ).toBe(false);

    const getsAfterExact = t.connections.getCalls;
    t.fake.sent.length = 0;
    await t.send('conn-aaaa', exact + ' ');
    expect(t.connections.getCalls).toBe(getsAfterExact); // 状態の読み込みも RoomService も呼ばれない
    const msgs = t.fake.to('conn-aaaa');
    expect(msgs).toHaveLength(1);
    expect(msgs[0]).toMatchObject({ type: 'error', code: 'message_too_large' });
  });

  it('measures size in bytes, not characters', async () => {
    const t = setup();
    await t.connect('conn-aaaa');
    // 全角 1 文字 = 3 バイト。文字数では上限以下でもバイト数で超える
    const body = '{"type":"leave","roomId":"' + 'あ'.repeat(MAX_MESSAGE_BYTES / 3) + '"}';
    expect(body.length).toBeLessThan(MAX_MESSAGE_BYTES);
    await t.send('conn-aaaa', body);
    expect(t.fake.to('conn-aaaa')[0]).toMatchObject({ type: 'error', code: 'message_too_large' });
  });

  it('answers invalid_json for a base64 (binary) body', async () => {
    const t = setup();
    await t.connect('conn-aaaa');
    await t.send('conn-aaaa', 'e30=', { isBase64Encoded: true });
    expect(t.fake.to('conn-aaaa')).toEqual([
      expect.objectContaining({ type: 'error', code: 'invalid_json' }),
    ]);
  });

  it('answers the parser code (invalid_json) for broken JSON', async () => {
    const t = setup();
    await t.connect('conn-aaaa');
    await t.send('conn-aaaa', '{not json');
    expect(t.fake.to('conn-aaaa')).toEqual([
      expect.objectContaining({ type: 'error', code: 'invalid_json' }),
    ]);
  });

  it('$disconnect notifies the other participant and removes the connection state', async () => {
    const t = setup();
    await t.connect('conn-aaaa');
    await t.connect('conn-bbbb');
    await t.send('conn-aaaa', { type: 'create_room', geohash: null });
    const code = await roomCodeOf(t, 'conn-aaaa');
    await t.send('conn-bbbb', { type: 'join_by_code', roomCode: code });
    t.fake.sent.length = 0;
    await t.handler(t.ev('$disconnect', 'conn-bbbb'));
    expect(t.fake.to('conn-aaaa').some((m) => m.type === 'participant_left')).toBe(true);
    expect(t.connections.states.has('conn-bbbb')).toBe(false);
  });

  it('$disconnect deletes the state and sends nothing even when handleDisconnect throws', async () => {
    const t = setup();
    await t.connect('conn-aaaa');
    await t.connect('conn-bbbb');
    await t.send('conn-aaaa', { type: 'create_room', geohash: null });
    const code = await roomCodeOf(t, 'conn-aaaa');
    await t.send('conn-bbbb', { type: 'join_by_code', roomCode: code });
    t.fake.sent.length = 0;
    const spy = vi
      .spyOn(RoomService.prototype, 'handleDisconnect')
      .mockRejectedValueOnce(new Error('boom'));
    try {
      const res = await t.handler(t.ev('$disconnect', 'conn-bbbb'));
      expect(res.statusCode).toBe(200);
    } finally {
      spy.mockRestore();
    }
    expect(t.connections.states.has('conn-bbbb')).toBe(false);
    expect(t.fake.sent).toEqual([]);
  });

  it.each(['name', 'status'] as const)(
    'deletes the state of a gone (410, %s) connection and keeps sending to others',
    async (style) => {
      const t = setup();
      t.fake.goneStyle.value = style;
      for (const id of ['sub-gone-1', 'sub-live-2']) {
        await t.connections.put({ connectionId: id, geohash: BASE, roomId: null });
      }
      t.fake.gone.add('sub-gone-1');
      await t.connect('conn-aaaa');
      await t.send('conn-aaaa', { type: 'create_room', geohash: BASE });
      expect(t.connections.states.has('sub-gone-1')).toBe(false);
      expect(t.connections.states.has('sub-live-2')).toBe(true);
      expect(t.fake.to('sub-live-2').map((m) => m.type)).toEqual(['room_list']);
    },
  );

  it('broadcasts with at most 10 concurrent posts and reaches all 25 subscribers', async () => {
    const t = setup({ delayMs: 2 });
    const ids = Array.from({ length: 25 }, (_, i) => `sub-${String(i).padStart(4, '0')}`);
    for (const id of ids)
      await t.connections.put({ connectionId: id, geohash: BASE, roomId: null });
    await t.connect('conn-aaaa');
    t.fake.sent.length = 0;
    await t.send('conn-aaaa', { type: 'create_room', geohash: BASE });
    for (const id of ids) {
      expect(t.fake.to(id).filter((m) => m.type === 'room_list')).toHaveLength(1);
    }
    expect(t.fake.maxInFlight()).toBeLessThanOrEqual(BROADCAST_CONCURRENCY);
    expect(t.fake.maxInFlight()).toBeGreaterThan(1);
  });

  it('does not send room_list to the person who created or joined the room', async () => {
    const t = setup();
    await t.connections.put({ connectionId: 'sub-0001', geohash: BASE, roomId: null });
    await t.connect('conn-aaaa');
    await t.connect('conn-bbbb');
    await t.send('conn-aaaa', { type: 'create_room', geohash: BASE });
    expect(t.fake.to('conn-aaaa').some((m) => m.type === 'room_list')).toBe(false);
    expect(t.fake.to('sub-0001').map((m) => m.type)).toEqual(['room_list']);
    const code = await roomCodeOf(t, 'conn-aaaa');
    await t.send('conn-bbbb', { type: 'join', roomId: null, geohash: BASE, roomCode: code });
    expect(t.fake.to('conn-bbbb').some((m) => m.type === 'room_list')).toBe(false);
    expect(t.fake.to('conn-aaaa').some((m) => m.type === 'room_list')).toBe(false);
  });

  it('keeps geohash, room code and imageData out of the logs', async () => {
    const t = setup();
    await t.connections.put({ connectionId: 'sub-0001', geohash: BASE, roomId: null });
    await t.connect('conn-aaaa');
    await t.connect('conn-bbbb');
    await t.send('conn-aaaa', { type: 'create_room', geohash: BASE });
    const code = await roomCodeOf(t, 'conn-aaaa');
    await t.send('conn-bbbb', { type: 'join', roomId: null, geohash: BASE, roomCode: code });
    const roomId = t.connections.states.get('conn-aaaa')?.roomId ?? '';
    await t.send('conn-aaaa', { type: 'drawing_submit', roomId, imageData: IMAGE, imageKey: null });
    await t.send('conn-aaaa', '{broken');
    await t.handler(t.ev('$disconnect', 'conn-bbbb'));
    expect(t.logs.length).toBeGreaterThan(0);
    const all = t.logs.join('\n');
    expect(all).not.toContain(BASE);
    expect(all).not.toContain(IMAGE);
    expect(all).not.toContain(`"${code}"`);
    expect(all).not.toMatch(new RegExp(`(?<!\\d)${code}(?!\\d)`));
  });
});

describe('createWsHandler with the bot', () => {
  const botAttempts = (t: ReturnType<typeof setup>) => t.fake.attempts.filter(isBotConnectionId);

  async function createRoomFor(t: ReturnType<typeof setup>, id: string) {
    await t.connect(id);
    await t.send(id, { type: 'create_room', geohash: null });
    const roomId = t.connections.states.get(id)?.roomId ?? '';
    const code = await roomCodeOf(t, id);
    return { roomId, code };
  }

  it('adds the bot when the first person creates a room, and never posts to a bot: connection', async () => {
    const t = setup({ botJoinsRooms: true });
    const { roomId } = await createRoomFor(t, 'conn-aaaa');
    const messages = t.fake.to('conn-aaaa');
    const joined = messages.find((m) => m.type === 'room_joined');
    const botJoined = messages.find((m) => m.type === 'participant_joined');
    if (joined?.type !== 'room_joined' || botJoined?.type !== 'participant_joined') {
      throw new Error('room_joined or participant_joined is missing');
    }
    expect(joined.participants).toHaveLength(1);
    expect(botJoined.participant).not.toEqual(joined.you);
    expect(Object.keys(botJoined.participant).sort()).toEqual(['color', 'icon']);
    // 部屋には、人1人とボット1体
    const room = await t.store.getRoomById(roomId);
    expect(room?.participants.filter((p) => isBotConnectionId(p.connectionId))).toHaveLength(1);
    expect(room?.participants).toHaveLength(2);
    // ボットは実在の接続ではない: 送信の試みも、接続状態の保存もない
    expect(botAttempts(t)).toEqual([]);
    expect([...t.connections.states.keys()].filter(isBotConnectionId)).toEqual([]);
  });

  it('does not add a second bot when another person joins', async () => {
    const t = setup({ botJoinsRooms: true });
    const { code } = await createRoomFor(t, 'conn-aaaa');
    await t.connect('conn-bbbb');
    await t.send('conn-bbbb', { type: 'join_by_code', roomCode: code });
    const joined = t.fake.to('conn-bbbb').find((m) => m.type === 'room_joined');
    if (joined?.type !== 'room_joined') throw new Error('no room_joined');
    expect(joined.participants).toHaveLength(3); // 1人目、ボット、2人目
    expect(botAttempts(t)).toEqual([]);
  });

  it('after a drawing: the drawing, the ai_comment and the bot reply all arrive before the handler returns', async () => {
    const t = setup({ botJoinsRooms: true });
    const { roomId } = await createRoomFor(t, 'conn-aaaa');
    const botIdentity = (() => {
      const m = t.fake.to('conn-aaaa').find((x) => x.type === 'participant_joined');
      return m?.type === 'participant_joined' ? m.participant : undefined;
    })();
    t.fake.sent.length = 0;
    await t.send('conn-aaaa', { type: 'drawing_submit', roomId, imageData: PNG, imageKey: null });
    const types = t.fake.to('conn-aaaa').map((m) => m.type);
    expect(types.filter((x) => x === 'drawing_added')).toHaveLength(2);
    expect(types.filter((x) => x === 'ai_comment')).toHaveLength(1);
    // 順序: 人の絵 → コメント → ボットの絵
    expect(types.indexOf('drawing_added')).toBeLessThan(types.indexOf('ai_comment'));
    expect(types.indexOf('ai_comment')).toBeLessThan(types.lastIndexOf('drawing_added'));
    const comment = t.fake.to('conn-aaaa').find((m) => m.type === 'ai_comment');
    expect(comment).toEqual({ type: 'ai_comment', roomId, text: 'Nice one!' });
    const botDrawing = t.fake.to('conn-aaaa').filter((m) => m.type === 'drawing_added')[1];
    if (botDrawing?.type !== 'drawing_added') throw new Error('no bot drawing');
    expect(botDrawing.sender).toEqual(botIdentity);
    expect(BOT_ASSETS.map((a) => a.imageData)).toContain(botDrawing.imageData);
    // AI は人の絵の分だけ。ボットの絵は、20 秒の間隔で枠が取れない
    expect(t.aiHost.calls).toEqual([{ roomId, imageData: PNG }]);
    // 返信までの待ちは 1〜5 秒
    expect(t.sleeps).toHaveLength(1);
    expect(t.sleeps[0]).toBeGreaterThanOrEqual(1000);
    expect(t.sleeps[0]).toBeLessThanOrEqual(5000);
    expect(botAttempts(t)).toEqual([]);
  });

  it('really waits for the bot reply before returning (the Lambda would be frozen otherwise)', async () => {
    const t = setup({ botJoinsRooms: true, realSleepMs: 40 });
    const { roomId } = await createRoomFor(t, 'conn-aaaa');
    t.fake.sent.length = 0;
    const started = Date.now();
    await t.send('conn-aaaa', { type: 'drawing_submit', roomId, imageData: IMAGE, imageKey: null });
    expect(Date.now() - started).toBeGreaterThanOrEqual(35);
    expect(t.fake.to('conn-aaaa').filter((m) => m.type === 'drawing_added')).toHaveLength(2);
  });

  it('does not send a drawing that is not a PNG to the AI, and the bot still replies', async () => {
    const t = setup({ botJoinsRooms: true });
    const { roomId } = await createRoomFor(t, 'conn-aaaa');
    t.fake.sent.length = 0;
    await t.send('conn-aaaa', { type: 'drawing_submit', roomId, imageData: IMAGE, imageKey: null });
    // 人の絵は PNG でないので、枠も AI も使わない。そのため、ボットの絵(PNG)だけが AI に渡る
    expect(t.aiHost.calls.map((c) => c.imageData)).not.toContain(IMAGE);
    expect(t.aiHost.calls).toHaveLength(1);
    expect(BOT_ASSETS.map((a) => a.imageData)).toContain(t.aiHost.calls[0]?.imageData);
    expect(t.fake.to('conn-aaaa').filter((m) => m.type === 'drawing_added')).toHaveLength(2);
  });
  it('keeps delivering when the AI host fails', async () => {
    const t = setup({ botJoinsRooms: true, aiHost: new FakeAiHost({ ok: false }) });
    const { roomId } = await createRoomFor(t, 'conn-aaaa');
    t.fake.sent.length = 0;
    const res = await t.send('conn-aaaa', {
      type: 'drawing_submit',
      roomId,
      imageData: PNG,
      imageKey: null,
    });
    expect(res.statusCode).toBe(200);
    expect(t.fake.to('conn-aaaa').some((m) => m.type === 'ai_comment')).toBe(false);
    expect(t.fake.to('conn-aaaa').some((m) => m.type === 'error')).toBe(false);
    expect(t.fake.to('conn-aaaa').filter((m) => m.type === 'drawing_added')).toHaveLength(2);
  });

  it('logs ai_daily_cap_reached with only the type and the cap, and the bot still replies', async () => {
    const t = setup({ botJoinsRooms: true, aiLimits: { windowMs: 20_000, dailyCap: 0 } });
    const { roomId, code } = await createRoomFor(t, 'conn-aaaa');
    await t.send('conn-aaaa', { type: 'drawing_submit', roomId, imageData: PNG, imageKey: null });
    expect(t.aiHost.calls).toHaveLength(0);
    expect(t.fake.to('conn-aaaa').some((m) => m.type === 'ai_comment')).toBe(false);
    expect(t.fake.to('conn-aaaa').filter((m) => m.type === 'drawing_added')).toHaveLength(2);
    const capLines = t.logs.filter((l) => l.includes('ai_daily_cap_reached'));
    expect(capLines.length).toBeGreaterThan(0);
    for (const line of capLines) expect(line).toBe('{"type":"ai_daily_cap_reached","cap":0}');
    const all = t.logs.join('\n');
    expect(all).not.toContain(roomId);
    expect(all).not.toContain(PNG);
    expect(all).not.toMatch(new RegExp(`(?<!\\d)${code}(?!\\d)`));
  });

  it('removes the bot and deletes the room when the last person disconnects, and sends nothing to the bot', async () => {
    const t = setup({ botJoinsRooms: true });
    const { roomId } = await createRoomFor(t, 'conn-aaaa');
    await t.handler(t.ev('$disconnect', 'conn-aaaa'));
    // 最後の人とボットが出たので、部屋は消える(room-modes 判断 47)
    expect(await t.store.getRoomById(roomId)).toBeNull();
    expect(t.connections.states.has('conn-aaaa')).toBe(false);
    expect(botAttempts(t)).toEqual([]);
  });
  it('game: one person cannot start; with two people a game starts and the AI host and the bot stay quiet while playing', async () => {
    // モードを story に固定する(最初から絵を描く)
    const t = setup({ botJoinsRooms: true, enabledModes: ['story'] });
    const { roomId, code } = await createRoomFor(t, 'conn-aaaa');
    const errorCodes = (id: string) =>
      t.fake.to(id).flatMap((m) => (m.type === 'error' ? [m.code] : []));
    await t.send('conn-aaaa', { type: 'game_start', roomId });
    expect(errorCodes('conn-aaaa')).toEqual(['not_enough_players']);
    expect((await t.store.getRoomById(roomId))?.game?.phase).toBe('lobby');

    await t.connect('conn-bbbb');
    await t.send('conn-bbbb', { type: 'join_by_code', roomCode: code });
    await t.send('conn-aaaa', { type: 'game_start', roomId });
    const room = await t.store.getRoomById(roomId);
    const game = room?.game;
    if (game?.phase !== 'playing') throw new Error('the game did not start');
    expect(game.order).toHaveLength(2); // the bot is not in the order

    const first = room?.participants.find(
      (p) => `${p.identity.color}:${p.identity.icon}` === game.order[0],
    );
    const aiCalls = t.aiHost.calls.length;
    const sleeps = t.sleeps.length;
    await t.send(first?.connectionId ?? '', {
      type: 'drawing_submit',
      roomId,
      imageData: PNG,
      imageKey: null,
    });
    // While playing: no AI call, no ai_comment, no bot reply (no waiting for the bot either)
    expect(t.aiHost.calls).toHaveLength(aiCalls);
    expect(t.sleeps).toHaveLength(sleeps);
    expect(t.fake.to('conn-bbbb').filter((m) => m.type === 'ai_comment')).toHaveLength(0);
    expect((await t.store.listDrawings(roomId)).length).toBe(1);
    expect((await t.store.getRoomById(roomId))?.game?.phase).toBe('playing');
    expect(botAttempts(t)).toEqual([]);
  });
});
describe('createWsHandler with the AI judge', () => {
  async function createRoomFor(t: ReturnType<typeof setup>, id: string) {
    await t.connect(id);
    await t.send(id, { type: 'create_room', geohash: null });
    const roomId = t.connections.states.get(id)?.roomId ?? '';
    return { roomId, code: await roomCodeOf(t, id) };
  }
  it('a tied vote of two people calls the judge once, never the AI host, and ends with the judge pick', async () => {
    const judgeCalls: AiJudgeInput[] = [];
    const aiJudge: AiJudge = {
      async judge(input) {
        judgeCalls.push(input);
        return { ok: true, winnerId: input.images[0]!.id, reason: 'Nice colors!' };
      },
    };
    const t = setup({ aiJudge, enabledModes: ['theme_contest'] });
    const { roomId, code } = await createRoomFor(t, 'conn-aaaa');
    await t.connect('conn-bbbb');
    await t.send('conn-bbbb', { type: 'join_by_code', roomCode: code });
    await t.send('conn-aaaa', { type: 'game_start', roomId });
    expect((await t.store.getRoomById(roomId))?.game).toMatchObject({ mode: 'theme_contest' });
    const aiCalls = t.aiHost.calls.length;
    for (const id of ['conn-aaaa', 'conn-bbbb']) {
      await t.send(id, { type: 'drawing_submit', roomId, imageData: PNG, imageKey: null });
    }
    const drawings = await t.store.listDrawings(roomId);
    const own = (id: string) => {
      const room = t.store.getRoomById(roomId);
      return room.then((r) => r?.participants.find((p) => p.connectionId === id)?.identity);
    };
    const [a, b] = [await own('conn-aaaa'), await own('conn-bbbb')];
    const idOf = (who: typeof a) =>
      drawings.find((d) => d.sender.color === who?.color && d.sender.icon === who?.icon)!.drawingId;
    await t.send('conn-aaaa', { type: 'vote_submit', roomId, drawingId: idOf(b) });
    await t.send('conn-bbbb', { type: 'vote_submit', roomId, drawingId: idOf(a) });
    expect(judgeCalls).toHaveLength(1);
    expect(judgeCalls[0]?.images).toHaveLength(2);
    expect(t.aiHost.calls).toHaveLength(aiCalls); // AI 司会者は呼ばれない
    const game = (await t.store.getRoomById(roomId))?.game;
    expect(game?.phase).toBe('finished');
    if (game?.phase !== 'finished') return;
    expect(game.result.winners).toHaveLength(1);
    expect(game.result.judge?.reason).toBe('Nice colors!');
    const states = t.fake
      .to('conn-bbbb')
      .flatMap((m) => (m.type === 'game_state' ? [`${m.view.phase}:${m.view.step}`] : []));
    expect(states.slice(-2)).toEqual(['playing:judging', 'finished:null']);
    expect(t.fake.to('conn-bbbb').filter((m) => m.type === 'ai_comment')).toHaveLength(0);
  });
});
describe('createWsHandler with the AI word reader (picture_chain)', () => {
  it('reads each drawing inside drawing_submit, hides the readings while playing, and finishes at once on a broken link', async () => {
    const reads: string[] = [];
    const answers = [['apple'], ['dog']]; // apple の e から、dog はつながらない
    const aiWordReader: AiWordReader = {
      async read(input) {
        reads.push(input.imageData);
        return { ok: true, words: answers[reads.length - 1] ?? ['dog'] };
      },
    };
    const t = setup({ aiWordReader, enabledModes: ['picture_chain'] });
    await t.connect('conn-aaaa');
    await t.send('conn-aaaa', { type: 'create_room', geohash: null });
    const roomId = t.connections.states.get('conn-aaaa')?.roomId ?? '';
    await t.connect('conn-bbbb');
    await t.send('conn-bbbb', {
      type: 'join_by_code',
      roomCode: await roomCodeOf(t, 'conn-aaaa'),
    });
    await t.send('conn-aaaa', { type: 'game_start', roomId });
    const game = async () => (await t.store.getRoomById(roomId))?.game;
    const actorId = async (): Promise<string> => {
      const g = await game();
      const room = await t.store.getRoomById(roomId);
      if (g?.phase !== 'playing' || g.mode !== 'picture_chain') throw new Error('not chain');
      const key = g.order[g.cursor % g.order.length] ?? '';
      return room?.participants.find((p) => `${p.identity.color}:${p.identity.icon}` === key)
        ?.connectionId as string;
    };
    const drawOnce = async () =>
      t.send(await actorId(), {
        type: 'drawing_submit',
        roomId,
        imageData: PNG,
        imageKey: null,
      });
    await drawOnce();
    // playing の間は、読みがどのメッセージにもない
    expect(JSON.stringify([...t.fake.to('conn-aaaa'), ...t.fake.to('conn-bbbb')])).not.toContain(
      '"apple"',
    );
    await drawOnce();
    expect(reads).toEqual([PNG, PNG]);
    // 描く部分が終わったら、すぐ finished(プレイテスト 4。Intent は求めない)
    const done = await game();
    expect(done).toMatchObject({
      phase: 'finished',
      result: {
        chain: {
          end: { reason: 'broken', turn: 1 },
          turns: [
            { reading: 'apple', intent: null },
            { reading: 'dog', intent: null, linked: false },
          ],
        },
      },
    });
    // 文字は求めないので、comment_submit は断られる
    t.clock.advance(2_100);
    await t.send('conn-aaaa', { type: 'comment_submit', roomId, text: 'an apple' });
    const errors = t.fake.to('conn-aaaa').flatMap((m) => (m.type === 'error' ? [m.code] : []));
    expect(errors).toEqual(['wrong_phase']);
    expect(t.fake.to('conn-bbbb').filter((m) => m.type === 'ai_comment')).toHaveLength(0);
  });
});
describe('createWsHandler without the AI host (playtest 4, the production wiring)', () => {
  it('never calls the AI host and sends no ai_comment: in the lobby, during a game, after it, and in a room without a game', async () => {
    const t = setup({ noAiHost: true, enabledModes: ['story'] });
    const claims: number[] = [];
    const original = t.store.claimAiSlot.bind(t.store);
    t.store.claimAiSlot = async (...args) => {
      claims.push(1);
      return original(...args);
    };
    await t.connect('conn-aaaa');
    await t.send('conn-aaaa', { type: 'create_room', geohash: null });
    const roomId = t.connections.states.get('conn-aaaa')?.roomId ?? '';
    await t.connect('conn-bbbb');
    await t.send('conn-bbbb', { type: 'join_by_code', roomCode: await roomCodeOf(t, 'conn-aaaa') });
    // lobby
    await t.send('conn-aaaa', { type: 'drawing_submit', roomId, imageData: PNG, imageKey: null });
    // playing: skip the four panels
    await t.send('conn-aaaa', { type: 'game_start', roomId });
    for (let i = 0; i < 4; i += 1) {
      t.clock.advance(SKIP_AFTER_MS);
      await t.send('conn-aaaa', { type: 'game_skip', roomId });
    }
    expect((await t.store.getRoomById(roomId))?.game?.phase).toBe('finished');
    // finished
    t.clock.advance(SKIP_AFTER_MS);
    await t.send('conn-bbbb', { type: 'drawing_submit', roomId, imageData: PNG, imageKey: null });
    expect(t.aiHost.calls).toHaveLength(0);
    expect(claims).toEqual([]);
    for (const id of ['conn-aaaa', 'conn-bbbb']) {
      expect(t.fake.to(id).filter((m) => m.type === 'ai_comment')).toEqual([]);
      expect(t.fake.to(id).filter((m) => m.type === 'drawing_added')).toHaveLength(2);
    }
  });
});
describe('createWsHandler: the room flow (auto skip, no joining during a game, Stay)', () => {
  it('drops an early or repeated game_skip quietly, refuses a new person while playing, lists inGame, and goes back to the lobby after two Stays', async () => {
    const t = setup({ enabledModes: ['story'] });
    await t.connect('conn-aaaa');
    await t.send('conn-aaaa', { type: 'create_room', geohash: BASE });
    const roomId = t.connections.states.get('conn-aaaa')?.roomId ?? '';
    const code = await roomCodeOf(t, 'conn-aaaa');
    await t.connect('conn-bbbb');
    await t.send('conn-bbbb', { type: 'join_by_code', roomCode: code });
    await t.send('conn-aaaa', { type: 'game_start', roomId });
    const game = async () => (await t.store.getRoomById(roomId))?.game;
    expect(await game()).toMatchObject({ phase: 'playing' });

    // a new person is refused (by code and from the list), and the list says the room is in a game
    await t.connect('conn-cccc');
    await t.send('conn-cccc', { type: 'join_by_code', roomCode: code });
    await t.send('conn-cccc', { type: 'join', roomId, geohash: BASE, roomCode: null });
    const refused = t.fake.to('conn-cccc').flatMap((m) => (m.type === 'error' ? [m.code] : []));
    expect(refused).toEqual(['game_in_progress', 'game_in_progress']);
    expect((await t.store.getRoomById(roomId))?.participants).toHaveLength(2);
    await t.send('conn-cccc', { type: 'join', roomId: null, geohash: BASE, roomCode: null });
    const list = t.fake.to('conn-cccc').find((m) => m.type === 'room_list');
    expect(list?.type === 'room_list' && list.rooms.map((r) => r.inGame)).toEqual([true]);

    // an early game_skip and a repeated one do nothing and say nothing
    t.fake.sent.length = 0;
    await t.send('conn-bbbb', { type: 'game_skip', roomId });
    t.clock.advance(SKIP_AFTER_MS);
    await Promise.all([
      t.send('conn-aaaa', { type: 'game_skip', roomId }),
      t.send('conn-bbbb', { type: 'game_skip', roomId }),
    ]);
    expect(await game()).toMatchObject({ phase: 'playing', cursor: 1 });
    expect(t.fake.sent.some((s) => s.message.type === 'error')).toBe(false);

    // finish the story by skipping, then Stay twice
    for (let i = 0; i < 3; i += 1) {
      t.clock.advance(SKIP_AFTER_MS);
      await t.send('conn-aaaa', { type: 'game_skip', roomId });
    }
    expect(await game()).toMatchObject({ phase: 'finished' });
    await t.send('conn-aaaa', { type: 'game_stay', roomId });
    expect(await game()).toMatchObject({ phase: 'finished' });
    await t.send('conn-bbbb', { type: 'game_stay', roomId });
    expect(await game()).toMatchObject({ phase: 'lobby', involved: [] });

    // back in the lobby the room is joinable again
    await t.send('conn-cccc', { type: 'join_by_code', roomCode: code });
    expect((await t.store.getRoomById(roomId))?.participants).toHaveLength(3);
  });
});
describe('createPorts', () => {
  const list: RoomList = { type: 'room_list', rooms: [] };

  it('records only in roomsChanged and sends at flush', async () => {
    const connections = new FakeConnectionStore();
    await connections.put({ connectionId: 'sub-0001', geohash: BASE, roomId: null });
    const fake = createFakeSender();
    const { ports, flusher } = createPorts({
      endpoint: 'https://example.test/prod',
      sender: fake.sender,
      connections,
      buildRoomList: async () => list,
      pending: [],
    });
    ports.roomsChanged(BASE);
    ports.roomsChanged(BASE);
    expect(fake.sent).toHaveLength(0);
    expect(flusher.changed.size).toBe(1);
    await flusher.flush();
    expect(fake.to('sub-0001')).toEqual([list]);
    expect(flusher.changed.size).toBe(0);
  });

  // Feature: aws-deploy, Property 3: 一覧の宛先
  // Validates: Requirements 3.3〜3.9, 5.3〜5.5, 10.1
  it('Property 3: room_list goes exactly to lobby connections near the changed geohash', async () => {
    const near = neighborCells(BASE);
    const far = ['ezs42e', 'gcpvj0', '9q8yyk', 'u09tvw'];
    const cell = fc.oneof(fc.constantFrom(...near), fc.constantFrom(...far));
    const conn = fc.record({
      roomId: fc.option(fc.constant('room-1'), { nil: null }),
      geohash: fc.option(cell, { nil: null }),
    });
    await fc.assert(
      fc.asyncProperty(
        fc.array(conn, { maxLength: 30 }),
        cell,
        fc.boolean(),
        async (conns, changedGeohash, includeInRoom) => {
          const connections = new FakeConnectionStore(includeInRoom);
          const states = conns.map((c, i) => ({
            connectionId: `c-${String(i).padStart(4, '0')}`,
            geohash: c.geohash,
            roomId: c.roomId,
          }));
          for (const s of states) await connections.put(s);
          const fake = createFakeSender();
          const { ports, flusher } = createPorts({
            endpoint: 'https://example.test/prod',
            sender: fake.sender,
            connections,
            buildRoomList: async () => list,
            pending: [],
          });
          ports.roomsChanged(changedGeohash);
          await flusher.flush();
          const area = new Set(neighborCells(changedGeohash));
          const expected = states
            .filter((s) => s.roomId === null && s.geohash !== null && area.has(s.geohash))
            .map((s) => s.connectionId)
            .sort();
          const actual = fake.sent.map((s) => s.connectionId).sort();
          expect(actual).toEqual(expected);
          expect(fake.sent.every((s) => s.message.type === 'room_list')).toBe(true);
        },
      ),
      { numRuns: 100 },
    );
  });
});
