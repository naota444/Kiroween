import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { utcDayKey } from './ai-limits.js';
import { MemoryRoomStore } from './memory-room-store.js';
import type { NewDrawing } from './room-store.js';
import type { Participant, Room } from './room-types.js';
import { runRoomStoreContract } from './testing/room-store-contract.js';

runRoomStoreContract('MemoryRoomStore', () => new MemoryRoomStore(), {
  deletesImmediately: true,
});

const room = (over: Partial<Room> = {}): Room => ({
  roomId: 'r1',
  roomCode: '1234',
  geohash: 'xn76ur',
  createdAt: 0,
  expiresAt: 1000,
  participants: [],
  roomMode: null,
  game: null,
  ...over,
});

const person = (n: number): Participant => ({
  connectionId: `c${n}`,
  identity: { color: 'red', icon: n === 0 ? 'cat' : 'dog' },
  joinedAt: 0,
});

const drawing = (n: number): NewDrawing => ({
  drawingId: `d${n}`,
  sender: { color: 'red', icon: 'cat' },
  image: { imageData: 'AAAA', imageKey: null },
  createdAt: n,
});

describe('MemoryRoomStore (smoke)', () => {
  it('creates and gets a room by id and code', async () => {
    const store = new MemoryRoomStore();
    expect(await store.createRoom(room(), 0)).toEqual({ ok: true });
    expect((await store.getRoomById('r1'))?.roomCode).toBe('1234');
    expect((await store.getRoomByCode('1234'))?.roomId).toBe('r1');
    expect(await store.getRoomById('none')).toBeNull();
    expect(await store.createRoom(room({ roomId: 'r2' }), 0)).toEqual({
      ok: false,
      reason: 'code_taken',
    });
  });

  it('returns full when the room is at capacity', async () => {
    const store = new MemoryRoomStore();
    await store.createRoom(room(), 0);
    const first = await store.addParticipant('r1', person(0), 1);
    expect(first.ok && first.added).toBe(true);
    expect(await store.addParticipant('r1', person(1), 1)).toEqual({ ok: false, reason: 'full' });
  });

  it('assigns seq from 1 and truncates to maxDrawings', async () => {
    const store = new MemoryRoomStore();
    await store.createRoom(room(), 0);
    for (let i = 1; i <= 4; i++) {
      const r = await store.appendDrawing('r1', drawing(i), 3);
      expect(r.ok && r.drawing.seq).toBe(i);
    }
    expect((await store.listDrawings('r1')).map((d) => d.seq)).toEqual([2, 3, 4]);
  });

  it('frees the room code after deleteExpired', async () => {
    const store = new MemoryRoomStore();
    await store.createRoom(room(), 0);
    expect(await store.deleteExpired(999)).toEqual([]);
    expect(await store.deleteExpired(1000)).toEqual([{ roomId: 'r1', geohash: 'xn76ur' }]);
    expect(await store.getRoomByCode('1234')).toBeNull();
    expect(await store.createRoom(room({ roomId: 'r3', expiresAt: 5000 }), 1000)).toEqual({
      ok: true,
    });
  });
});

// ---------------------------------------------------------------------------
// ai-host: claimAiSlot のプロパティテスト(時刻は引数で直接渡す)
// ---------------------------------------------------------------------------

const DAY_MS = 86_400_000;
/** 固定の基準日(UTC 2026-12-01 00:00:00.000) */
const BASE_DAY = Date.UTC(2026, 11, 1);
const HUGE_CAP = 1_000_000;
const RUNS = { numRuns: 100 };

const slotRoom = (id: string, roomCode: string): Room => ({
  roomId: id,
  roomCode,
  geohash: null,
  createdAt: BASE_DAY,
  expiresAt: BASE_DAY + 365 * DAY_MS,
  participants: [],
  roomMode: null,
  game: null,
});

async function storeWithRooms(count: number): Promise<{ store: MemoryRoomStore; ids: string[] }> {
  const store = new MemoryRoomStore();
  const ids: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const id = `t${i}`;
    ids.push(id);
    const created = await store.createRoom(slotRoom(id, String(1000 + i)), BASE_DAY);
    expect(created).toEqual({ ok: true });
  }
  return { store, ids };
}

/** その日の中のミリ秒オフセット。日の最初と最後のミリ秒を多めに含める */
const inDayOffset = fc.oneof(
  fc.constantFrom(0, 1, DAY_MS - 2, DAY_MS - 1),
  fc.integer({ min: 0, max: DAY_MS - 1 }),
);
const windowArb = fc.integer({ min: 1, max: 60_000 });

describe('MemoryRoomStore.claimAiSlot (property)', () => {
  // Feature: ai-host, Property 5: 部屋ごとの AI 呼び出しの間隔(排他)
  // Validates: Requirements 4.1, 4.2
  it('Property 5: ok:true calls of one room are at least windowMs apart (sequential and concurrent)', async () => {
    const batch = fc.record({
      // バッチ内の呼び出しは Promise.all で同時に行う
      times: fc.array(fc.integer({ min: 0, max: 200_000 }), { minLength: 1, maxLength: 6 }),
      sameTime: fc.boolean(),
    });
    await fc.assert(
      fc.asyncProperty(
        windowArb,
        fc.integer({ min: 1, max: 3 }),
        fc.array(fc.tuple(batch, fc.nat()), { minLength: 1, maxLength: 12 }),
        async (windowMs, roomCount, batches) => {
          const { store, ids } = await storeWithRooms(roomCount);
          const limits = { windowMs, dailyCap: HUGE_CAP };
          const oks = new Map<string, number[]>(ids.map((id) => [id, []]));
          for (const [{ times, sameTime }, roomSeed] of batches) {
            const calls = times.map((t, i) => ({
              id: ids[(roomSeed + i) % ids.length] as string,
              now: BASE_DAY + 3_600_000 + (sameTime ? (times[0] as number) : t),
            }));
            const results = await Promise.all(
              calls.map((c) => store.claimAiSlot(c.id, c.now, limits)),
            );
            if (sameTime) {
              // 同じ時刻の同時呼び出しは、部屋ごとに ok が 1 回以下
              for (const id of ids) {
                const n = calls.filter((c, i) => c.id === id && results[i]?.ok === true).length;
                expect(n).toBeLessThanOrEqual(1);
              }
            }
            calls.forEach((c, i) => {
              if (results[i]?.ok === true) oks.get(c.id)?.push(c.now);
            });
          }
          for (const times of oks.values()) {
            const sorted = [...times].sort((a, b) => a - b);
            for (let i = 1; i < sorted.length; i += 1) {
              expect((sorted[i] as number) - (sorted[i - 1] as number)).toBeGreaterThanOrEqual(
                windowMs,
              );
            }
          }
        },
      ),
      RUNS,
    );
  });

  // Feature: ai-host, Property 8: 1日の確保の回数は上限を超えない
  // Validates: Requirements 4.2, 8.1, 8.3
  it('Property 8: ok:true count per UTC day never exceeds dailyCap (days independent)', async () => {
    const call = fc.record({
      room: fc.nat(),
      day: fc.integer({ min: 0, max: 6 }),
      offset: inDayOffset,
    });
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 0, max: 5 }),
        windowArb,
        fc.integer({ min: 1, max: 4 }),
        fc.array(call, { minLength: 1, maxLength: 30 }),
        async (dailyCap, windowMs, roomCount, rawCalls) => {
          const { store, ids } = await storeWithRooms(roomCount);
          // 呼び出しは任意の順序(2 日以上前に戻る場合を含む)のまま渡す
          const calls = rawCalls.map((c) => ({
            id: ids[c.room % ids.length] as string,
            now: BASE_DAY + c.day * DAY_MS + c.offset,
          }));
          const perDay = new Map<string, number>();
          for (const c of calls) {
            const r = await store.claimAiSlot(c.id, c.now, { windowMs, dailyCap });
            if (r.ok) {
              const key = utcDayKey(c.now);
              perDay.set(key, (perDay.get(key) ?? 0) + 1);
            }
          }
          for (const n of perDay.values()) expect(n).toBeLessThanOrEqual(dailyCap);
        },
      ),
      RUNS,
    );
  });

  it('refuses a stale day (2+ days earlier) with daily_cap without consuming anything', async () => {
    const { store, ids } = await storeWithRooms(2);
    const limits = { windowMs: 1000, dailyCap: 2 };
    const dayD = BASE_DAY;
    const dayD2 = BASE_DAY + 2 * DAY_MS;
    expect(await store.claimAiSlot(ids[0] as string, dayD2, limits)).toEqual({ ok: true });
    expect(await store.claimAiSlot(ids[1] as string, dayD, limits)).toEqual({
      ok: false,
      reason: 'daily_cap',
    });
    expect(await store.claimAiSlot(ids[1] as string, dayD2, limits)).toEqual({ ok: true });
  });

  it('a refused far-future call does not advance the latest day', async () => {
    const { store, ids } = await storeWithRooms(1);
    const limits = { windowMs: 1000, dailyCap: 2 };
    expect(await store.claimAiSlot('missing', BASE_DAY + 30 * DAY_MS, limits)).toEqual({
      ok: false,
      reason: 'room_not_found',
    });
    expect(await store.claimAiSlot(ids[0] as string, BASE_DAY, limits)).toEqual({ ok: true });
  });

  it('Property 8: ok:true count never exceeds dailyCap (concurrent, same day, any order)', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 0, max: 5 }),
        windowArb,
        fc.integer({ min: 1, max: 4 }),
        fc.array(fc.tuple(fc.nat(), inDayOffset), { minLength: 1, maxLength: 20 }),
        async (dailyCap, windowMs, roomCount, rawCalls) => {
          const { store, ids } = await storeWithRooms(roomCount);
          const results = await Promise.all(
            rawCalls.map(([room, offset]) =>
              store.claimAiSlot(ids[room % ids.length] as string, BASE_DAY + DAY_MS + offset, {
                windowMs,
                dailyCap,
              }),
            ),
          );
          expect(results.filter((r) => r.ok).length).toBeLessThanOrEqual(dailyCap);
        },
      ),
      RUNS,
    );
  });

  it('Property 8: first calls to distinct rooms yield exactly min(calls, cap) per day', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 0, max: 6 }),
        windowArb,
        fc.array(fc.tuple(fc.integer({ min: 0, max: 3 }), inDayOffset), {
          minLength: 1,
          maxLength: 24,
        }),
        async (dailyCap, windowMs, rawCalls) => {
          // 呼び出しごとに別の部屋(初回の呼び出し)。間隔は結果に影響しない
          const { store, ids } = await storeWithRooms(rawCalls.length);
          const calls = rawCalls
            .map(([day, offset], i) => ({
              id: ids[i] as string,
              now: BASE_DAY + day * DAY_MS + offset,
            }))
            .sort((a, b) => a.now - b.now);
          const total = new Map<string, number>();
          const okCount = new Map<string, number>();
          for (const c of calls) {
            const key = utcDayKey(c.now);
            total.set(key, (total.get(key) ?? 0) + 1);
            const r = await store.claimAiSlot(c.id, c.now, { windowMs, dailyCap });
            if (r.ok) okCount.set(key, (okCount.get(key) ?? 0) + 1);
          }
          for (const [key, n] of total) {
            expect(okCount.get(key) ?? 0).toBe(Math.min(n, dailyCap));
          }
        },
      ),
      RUNS,
    );
  });

  // Feature: ai-host, Property 9: 拒否はどちらの枠も消費しない
  // Validates: Requirements 4.3, 8.1
  it('Property 9(a): after a daily_cap refusal, the same room gets ok at the first ms of the next UTC day', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 4 }),
        windowArb,
        fc.integer({ min: 0, max: 3 }),
        fc.nat(),
        fc.integer({ min: 0, max: 5 }),
        fc.integer({ min: 1, max: 4 }),
        async (dailyCap, windowMs, day, seed, extra, refusals) => {
          const { store, ids } = await storeWithRooms(dailyCap + 1);
          const limits = { windowMs, dailyCap };
          const dayStart = BASE_DAY + day * DAY_MS;
          const nextDay = dayStart + DAY_MS;
          const target = ids[0] as string;
          // target の最後の確保は、翌日の開始より windowMs 以上前にする
          const t1 = dayStart + (seed % (DAY_MS - windowMs));
          expect(await store.claimAiSlot(target, t1, limits)).toEqual({ ok: true });
          // ほかの部屋で上限に達する(target を含めて dailyCap 回)
          for (let i = 1; i < dailyCap; i += 1) {
            expect(await store.claimAiSlot(ids[i] as string, t1, limits)).toEqual({ ok: true });
          }
          // 間隔が過ぎたあとの target は、上限が理由で拒否される(同日中)
          const t2 = Math.min(t1 + windowMs + extra, nextDay - 1);
          for (let k = 0; k < refusals; k += 1) {
            expect(await store.claimAiSlot(target, t2, limits)).toEqual({
              ok: false,
              reason: 'daily_cap',
            });
          }
          // 初回の部屋も上限で拒否されるが、これも何も消費しない
          const fresh = ids[dailyCap] as string;
          expect(await store.claimAiSlot(fresh, t2, limits)).toEqual({
            ok: false,
            reason: 'daily_cap',
          });
          expect(await store.claimAiSlot(target, nextDay, limits)).toEqual({ ok: true });
          // 翌日の残りは dailyCap - 1 回(target が 1 回使った)
          expect(await store.claimAiSlot(fresh, nextDay, limits)).toEqual(
            dailyCap >= 2 ? { ok: true } : { ok: false, reason: 'daily_cap' },
          );
        },
      ),
      RUNS,
    );
  });

  it('Property 9(b): room_window refusals leave the rest of the day for other rooms unchanged', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 6 }),
        fc.integer({ min: 2, max: 60_000 }),
        fc.integer({ min: 0, max: 3 }),
        fc.nat(),
        fc.array(fc.nat(), { minLength: 1, maxLength: 8 }),
        fc.array(fc.nat(), { maxLength: 8 }),
        async (dailyCap, windowMs, day, seed, refusalSeeds, otherSeeds) => {
          const limits = { windowMs, dailyCap };
          const dayStart = BASE_DAY + day * DAY_MS;
          // t0 + windowMs - 1 が同じ日に収まるようにする
          const t0 = dayStart + (seed % (DAY_MS - windowMs));
          const refusalTimes = refusalSeeds.map((s) => t0 + (s % windowMs));
          const otherTimes = otherSeeds
            .map((s) => t0 + (s % (dayStart + DAY_MS - t0)))
            .sort((a, b) => a - b);

          const run = async (withRefusals: boolean) => {
            const { store, ids } = await storeWithRooms(1 + otherTimes.length);
            const target = ids[0] as string;
            expect(await store.claimAiSlot(target, t0, limits)).toEqual({ ok: true });
            if (withRefusals) {
              for (const t of refusalTimes) {
                expect(await store.claimAiSlot(target, t, limits)).toEqual({
                  ok: false,
                  reason: 'room_window',
                });
              }
            }
            const others = [];
            for (let i = 0; i < otherTimes.length; i += 1) {
              others.push(
                await store.claimAiSlot(ids[i + 1] as string, otherTimes[i] as number, limits),
              );
            }
            return others;
          };

          const withRefusals = await run(true);
          const without = await run(false);
          expect(withRefusals).toEqual(without);
          // 他の部屋が確保できる回数は dailyCap - 1 以下(target が 1 回使っている)
          expect(withRefusals.filter((r) => r.ok).length).toBeLessThanOrEqual(dailyCap - 1);
        },
      ),
      RUNS,
    );
  });
});
