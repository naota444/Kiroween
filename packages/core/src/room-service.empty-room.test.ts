// 誰もいなくなった部屋は、すぐ消す(room-modes 判断 47、local-prototype 要件 7.10、Property 11 の (d) と (g))
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createManualClock } from './clock.js';
import { MemoryRoomStore } from './memory-room-store.js';
import type { ServerMessage } from './messages.js';
import { RoomService } from './room-service.js';
import type { ConnectionState } from './room-types.js';
import {
  createFakePorts,
  createSequentialIds,
  simpleOrderRooms,
} from './testing/room-service-fixture.js';

const HERE = 'xn76ur';
const START = 1_000_000;
const none = (id: string): ConnectionState => ({ connectionId: id, geohash: null, roomId: null });
const errorCodes = (messages: ServerMessage[]) =>
  messages.flatMap((m) => (m.type === 'error' ? [m.code] : []));

function setup() {
  const store = new MemoryRoomStore();
  const ports = createFakePorts();
  const service = new RoomService({
    store,
    ports,
    orderRooms: simpleOrderRooms,
    clock: createManualClock(START),
    newId: createSequentialIds('room'),
    random: () => 0, // 部屋番号は常に 0000 を狙う(再利用の確認用)
  });
  return { store, ports, service };
}

/** a が部屋を作り、絵を1枚送り、b が番号で入った状態にする */
async function roomOfTwo(ctx: ReturnType<typeof setup>) {
  const a = await ctx.service.handleMessage(none('a'), { type: 'create_room', geohash: HERE });
  const roomId = a.roomId ?? '';
  const roomCode = (await ctx.store.getRoomById(roomId))?.roomCode ?? '';
  await ctx.service.handleMessage(a, {
    type: 'drawing_submit',
    roomId,
    imageData: 'AAAA',
    imageKey: null,
  });
  const b = await ctx.service.handleMessage(none('b'), { type: 'join_by_code', roomCode });
  ctx.ports.clear();
  return { a, b, roomId, roomCode };
}

describe('RoomService: 誰もいなくなった部屋は、すぐ消す(判断 47)', () => {
  it('最後の人が Leave すると、部屋と番号と絵が消え、近くの一覧を送り直す', async () => {
    const ctx = setup();
    const { a, b, roomId, roomCode } = await roomOfTwo(ctx);
    await ctx.service.handleMessage(a, { type: 'leave', roomId });
    expect(await ctx.store.getRoomById(roomId)).not.toBeNull(); // b が残っている
    await ctx.service.handleMessage(b, { type: 'leave', roomId });
    expect(await ctx.store.getRoomById(roomId)).toBeNull();
    expect(await ctx.store.getRoomByCode(roomCode)).toBeNull();
    expect(await ctx.store.listDrawings(roomId)).toEqual([]);
    expect(ctx.ports.changed).toEqual([HERE, HERE]);
    expect((await ctx.service.buildRoomList(HERE)).rooms).toEqual([]);
  });

  it('最後の人が切断しても、同じように消える', async () => {
    const ctx = setup();
    const { a, b, roomId } = await roomOfTwo(ctx);
    await ctx.service.handleDisconnect(a);
    await ctx.service.handleDisconnect(b);
    expect(await ctx.store.getRoomById(roomId)).toBeNull();
    expect((await ctx.service.buildRoomList(HERE)).rooms).toEqual([]);
  });

  it('消したあと、その番号で入ろうとすると room_not_found', async () => {
    const ctx = setup();
    const { a, b, roomId, roomCode } = await roomOfTwo(ctx);
    await ctx.service.handleMessage(a, { type: 'leave', roomId });
    await ctx.service.handleMessage(b, { type: 'leave', roomId });
    const c = await ctx.service.handleMessage(none('c'), { type: 'join_by_code', roomCode });
    expect(c.roomId).toBeNull();
    expect(errorCodes(ctx.ports.messagesTo('c'))).toEqual(['room_not_found']);
  });

  it('人が残っていれば消さない。一覧には残った人数で出る', async () => {
    const ctx = setup();
    const { a, roomId } = await roomOfTwo(ctx);
    await ctx.service.handleMessage(a, { type: 'leave', roomId });
    const list = await ctx.service.buildRoomList(HERE);
    expect(list.rooms.map((r) => [r.roomId, r.participantCount])).toEqual([[roomId, 1]]);
    expect(await ctx.store.listDrawings(roomId)).toHaveLength(1);
  });

  it('消した部屋の番号は、新しい部屋にすぐ使える', async () => {
    const ctx = setup();
    const { a, b, roomId, roomCode } = await roomOfTwo(ctx);
    await ctx.service.handleMessage(a, { type: 'leave', roomId });
    await ctx.service.handleMessage(b, { type: 'leave', roomId });
    const d = await ctx.service.handleMessage(none('d'), { type: 'create_room', geohash: HERE });
    expect(d.roomId).not.toBe(roomId);
    expect((await ctx.store.getRoomById(d.roomId ?? ''))?.roomCode).toBe(roomCode);
  });

  type Op = { who: number; kind: 'join' | 'leave' | 'disconnect' };
  const opArb: fc.Arbitrary<Op> = fc.record({
    who: fc.integer({ min: 0, max: 2 }),
    kind: fc.constantFrom('join' as const, 'leave' as const, 'disconnect' as const),
  });

  it('Property 11 の (d) と (g): 部屋は、人がいる間は残り、最後の人が出たときだけ消える', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(opArb, { maxLength: 25 }), async (ops) => {
        const ctx = setup();
        const ids = ['p0', 'p1', 'p2'];
        const states = new Map<string, ConnectionState>();
        const first = await ctx.service.handleMessage(none('p0'), {
          type: 'create_room',
          geohash: HERE,
        });
        states.set('p0', first);
        const roomId = first.roomId ?? '';
        const roomCode = (await ctx.store.getRoomById(roomId))?.roomCode ?? '';
        let members = new Set(['p0']);
        let deleted = false;
        for (const op of ops) {
          const id = ids[op.who] ?? 'p0';
          const state = states.get(id) ?? none(id);
          if (op.kind === 'join') {
            const next = await ctx.service.handleMessage(state, {
              type: 'join_by_code',
              roomCode,
            });
            states.set(id, next);
            if (!deleted) members = new Set([...members, id]);
            expect(next.roomId).toBe(deleted ? null : roomId);
          } else if (op.kind === 'leave') {
            if (state.roomId === null) continue; // 部屋にいない人の Leave は、この性質の外
            states.set(id, await ctx.service.handleMessage(state, { type: 'leave', roomId }));
            members = new Set([...members].filter((m) => m !== id));
          } else {
            await ctx.service.handleDisconnect(state);
            states.set(id, none(id)); // 同じ ID でつなぎ直す
            members = new Set([...members].filter((m) => m !== id));
          }
          if (members.size === 0) deleted = true;
          const room = await ctx.store.getRoomById(roomId);
          if (deleted) {
            expect(room).toBeNull();
          } else {
            expect(room?.participants.map((p) => p.connectionId).sort()).toEqual(
              [...members].sort(),
            );
          }
        }
      }),
      { numRuns: 100 },
    );
  });
});
