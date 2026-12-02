import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { FakeAiHost, makeAssets, makePngBase64, START } from './bot-test-support.js';
import { guardBotPorts, isBotConnectionId } from './bot-ports.js';
import { createBotRoomServices } from './bot-services.js';
import { createManualClock } from './clock.js';
import { MemoryRoomStore } from './memory-room-store.js';
import type { ClientMessage, ServerMessage } from './messages.js';
import type { ConnectionState } from './room-types.js';
import {
  createFakePorts,
  createSeededRandom,
  createSequentialIds,
  simpleOrderRooms,
} from './testing/room-service-fixture.js';

type Scheduled = { fn: () => void | Promise<void>; ms: number };

function setup(seed = 1, aiHost = new FakeAiHost(), botJoinsRooms?: boolean) {
  const store = new MemoryRoomStore();
  const ports = createFakePorts();
  const clock = createManualClock(START);
  const scheduled: Scheduled[] = [];
  const random = createSeededRandom(seed);
  const services = createBotRoomServices({
    store,
    ports,
    orderRooms: simpleOrderRooms,
    clock,
    random,
    newId: createSequentialIds('room'),
    aiHost,
    preparedDrawings: makeAssets(['cat', 'house', 'sun']),
    scheduleDelay: (fn, ms) => {
      scheduled.push({ fn, ms });
    },
    ...(botJoinsRooms === undefined ? {} : { botJoinsRooms }),
  });
  const runScheduled = async () => {
    while (scheduled.length > 0) await scheduled.shift()?.fn();
  };
  return { store, ports, clock, scheduled, runScheduled, aiHost, ...services };
}

describe('createBotRoomServices', () => {
  it('fails at startup when there is no prepared drawing', () => {
    expect(() =>
      createBotRoomServices({
        store: new MemoryRoomStore(),
        ports: createFakePorts(),
        orderRooms: simpleOrderRooms,
        aiHost: new FakeAiHost(),
        preparedDrawings: [],
      }),
    ).toThrow(/prepared drawing/);
  });

  it('never sends participant_joined, drawing_added or ai_comment to the bot', async () => {
    const s = setup(1, new FakeAiHost(), true);
    let a: ConnectionState = { connectionId: 'a', geohash: null, roomId: null };
    a = await s.botService.handleMessageWithBot(a, { type: 'create_room', geohash: null });
    await s.botService.handleMessageWithBot(a, {
      type: 'drawing_submit',
      roomId: a.roomId ?? '',
      imageData: makePngBase64(),
      imageKey: null,
    });
    await s.runScheduled();
    const types = new Set(s.ports.sent.map((x) => x.message.type));
    expect(types.has('participant_joined')).toBe(true);
    expect(types.has('drawing_added')).toBe(true);
    expect(types.has('ai_comment')).toBe(true);
    expect(s.ports.sent.filter((x) => isBotConnectionId(x.to))).toEqual([]);
  });

  it('still reports room changes for the bot joining and leaving', async () => {
    const s = setup();
    let a: ConnectionState = { connectionId: 'a', geohash: null, roomId: null };
    a = await s.botService.handleMessageWithBot(a, { type: 'create_room', geohash: 'xn76cy' });
    const afterJoin = s.ports.changed.length;
    expect(afterJoin).toBeGreaterThan(0);
    await s.botService.handleMessageWithBot(a, { type: 'leave', roomId: a.roomId ?? '' });
    expect(s.ports.changed.length).toBeGreaterThan(afterJoin);
  });
  // Feature: room-modes, Property 24: 既定ではボットは部屋に入らない(プレイテスト 1)
  it('does not add a bot by default, and the AI host still comments without a bot', async () => {
    const s = setup();
    let a: ConnectionState = { connectionId: 'a', geohash: null, roomId: null };
    a = await s.botService.handleMessageWithBot(a, { type: 'create_room', geohash: null });
    const roomId = a.roomId ?? '';
    const code = (await s.store.getRoomById(roomId))?.roomCode ?? '';
    let b: ConnectionState = { connectionId: 'b', geohash: null, roomId: null };
    b = await s.botService.handleMessageWithBot(b, { type: 'join_by_code', roomCode: code });
    const room = await s.store.getRoomById(roomId);
    expect(room?.participants.map((p) => p.connectionId).sort()).toEqual(['a', 'b']);
    await s.botService.handleMessageWithBot(a, {
      type: 'drawing_submit',
      roomId,
      imageData: makePngBase64(),
      imageKey: null,
    });
    // ボットの絵は予約されない。AI 司会者のコメントは、今までどおり2人に届く
    expect(s.scheduled).toEqual([]);
    const comments = s.ports.sent.filter((x) => x.message.type === 'ai_comment');
    expect(comments.map((x) => x.to).sort()).toEqual(['a', 'b']);
    expect(s.ports.sent.filter((x) => isBotConnectionId(x.to))).toEqual([]);
    // 全員が出ても、ボットは現れない
    await s.botService.handleMessageWithBot(a, { type: 'leave', roomId });
    await s.botService.handleMessageWithBot(b, { type: 'leave', roomId });
    const after = await s.store.getRoomById(roomId);
    expect((after?.participants ?? []).some((p) => isBotConnectionId(p.connectionId))).toBe(false);
  });

  it('keeps the 20-second window of the AI host without a bot', async () => {
    const s = setup();
    let a: ConnectionState = { connectionId: 'a', geohash: null, roomId: null };
    a = await s.botService.handleMessageWithBot(a, { type: 'create_room', geohash: null });
    const roomId = a.roomId ?? '';
    const draw = () =>
      s.botService.handleMessageWithBot(a, {
        type: 'drawing_submit',
        roomId,
        imageData: makePngBase64(),
        imageKey: null,
      });
    await draw();
    s.clock.advance(5_000);
    await draw();
    expect(s.ports.sent.filter((x) => x.message.type === 'ai_comment')).toHaveLength(1);
    s.clock.advance(20_000);
    await draw();
    expect(s.ports.sent.filter((x) => x.message.type === 'ai_comment')).toHaveLength(2);
  });
});

describe('guardBotPorts', () => {
  // Feature: ai-host, Property 10: ボット宛には送信されない
  it('passes only non-bot destinations to send, and every roomsChanged (property)', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.oneof(
            fc.string(),
            fc.string().map((s) => `bot:${s}`),
            fc.constant('bot:'),
          ),
          { maxLength: 20 },
        ),
        fc.array(fc.string(), { maxLength: 10 }),
        (ids, geohashes) => {
          const raw = createFakePorts();
          const guarded = guardBotPorts(raw);
          for (const id of ids) {
            void guarded.send(id, { type: 'room_left', roomId: 'r' });
          }
          for (const g of geohashes) void guarded.roomsChanged(g);
          expect(raw.sent.map((x) => x.to)).toEqual(ids.filter((id) => !id.startsWith('bot:')));
          expect(raw.changed).toEqual(geohashes);
          expect(guardBotPorts(guarded)).toBe(guarded);
        },
      ),
      { numRuns: 200 },
    );
  });
});

// ---- 操作列のプロパティテスト ----

type Op =
  | { kind: 'create'; client: number }
  | { kind: 'join'; client: number; pick: number }
  | { kind: 'leave'; client: number }
  | { kind: 'disconnect'; client: number }
  | { kind: 'draw'; client: number; valid: boolean }
  | { kind: 'advance'; ms: number }
  | { kind: 'run' };

const CLIENTS = 10; // 人の数。定員(8)を超えて、満員の経路も通す

const opArb: fc.Arbitrary<Op> = fc.oneof(
  fc.record({ kind: fc.constant('create' as const), client: fc.nat(CLIENTS - 1) }),
  fc.record({
    kind: fc.constant('join' as const),
    client: fc.nat(CLIENTS - 1),
    pick: fc.nat(1000),
  }),
  fc.record({ kind: fc.constant('leave' as const), client: fc.nat(CLIENTS - 1) }),
  fc.record({ kind: fc.constant('disconnect' as const), client: fc.nat(CLIENTS - 1) }),
  fc.record({
    kind: fc.constant('draw' as const),
    client: fc.nat(CLIENTS - 1),
    valid: fc.boolean(),
  }),
  fc.record({ kind: fc.constant('advance' as const), ms: fc.nat(30_000) }),
  fc.constant({ kind: 'run' as const }),
);

describe('createBotRoomServices: operation sequences', () => {
  // Feature: ai-host, Property 10: ボット宛には送信されない
  it('never sends to a bot: connection, whatever the humans do (property)', async () => {
    const png = makePngBase64(16, 16);
    await fc.assert(
      fc.asyncProperty(
        fc.array(opArb, { minLength: 1, maxLength: 40 }),
        fc.integer({ min: 1, max: 1_000_000 }),
        async (ops, seed) => {
          const s = setup(seed);
          const states: ConnectionState[] = Array.from({ length: CLIENTS }, (_, i) => ({
            connectionId: `h${i}`,
            geohash: null,
            roomId: null,
          }));
          const codes: string[] = [];
          const send = async (i: number, message: ClientMessage) => {
            const before = s.ports.sent.length;
            states[i] = await s.botService.handleMessageWithBot(
              states[i] as ConnectionState,
              message,
            );
            for (const sent of s.ports.sent.slice(before)) {
              const m: ServerMessage = sent.message;
              if (m.type === 'room_created') codes.push(m.roomCode);
            }
          };
          for (const op of ops) {
            switch (op.kind) {
              case 'create':
                await send(op.client, { type: 'create_room', geohash: null });
                break;
              case 'join': {
                const roomCode =
                  codes.length > 0 ? (codes[op.pick % codes.length] as string) : '0000';
                await send(op.client, { type: 'join_by_code', roomCode });
                break;
              }
              case 'leave': {
                const roomId = (states[op.client] as ConnectionState).roomId;
                await send(op.client, { type: 'leave', roomId: roomId ?? 'none' });
                break;
              }
              case 'disconnect': {
                await s.botService.handleDisconnectWithBot(states[op.client] as ConnectionState);
                states[op.client] = { connectionId: `h${op.client}`, geohash: null, roomId: null };
                break;
              }
              case 'draw': {
                const roomId = (states[op.client] as ConnectionState).roomId ?? 'none';
                await send(op.client, {
                  type: 'drawing_submit',
                  roomId,
                  imageData: op.valid ? png : 'not-a-png',
                  imageKey: null,
                });
                break;
              }
              case 'advance':
                s.clock.advance(op.ms);
                break;
              case 'run':
                await s.runScheduled();
                break;
            }
          }
          await s.runScheduled();
          const toBots = s.ports.sent.filter((x) => isBotConnectionId(x.to));
          expect(toBots).toEqual([]);
        },
      ),
      { numRuns: 150 },
    );
  });
});
