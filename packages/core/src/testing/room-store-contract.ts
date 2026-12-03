/**
 * RoomStore の契約テスト。MemoryRoomStore と、将来の DynamoDbRoomStore(aws-deploy Spec)で同じケースを実行する。
 *
 * describe / it / expect は 'vitest' から直接 import する(引数では受け取らない)。
 * vitest はモノレポの devDependency なので、テスト側から '@doodle-nearby/core/testing' を import する
 * 利用者は vitest が入っている前提でよい。このファイルは本体の index.ts からは export しない。
 *
 * 前提: createStore() は呼ぶたびに空のストアを返す(DynamoDB ならテストごとに別のテーブルか接頭辞)。
 *
 * options.deletesImmediately は必須。deleteExpired が即時に削除するストア(MemoryRoomStore)は true、
 * 削除が遅れうるストア(DynamoDbRoomStore は TTL 任せのため false の想定)は false を渡す。
 * false のときは「削除後に取得すると null」の検査だけを行わない(詳細は RoomStoreContractOptions)。
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  MAX_PARTICIPANTS,
  PARTICIPANT_COLORS,
  PARTICIPANT_ICONS,
  type ParticipantIdentity,
} from '../messages.js';
import type { GameData } from '../game/types.js';
import type { NewDrawing, RoomStore } from '../room-store.js';
import type { Participant, Room } from '../room-types.js';

export type CreateRoomStore = () => RoomStore | Promise<RoomStore>;

const room = (over: Partial<Room> = {}): Room => ({
  roomId: 'r1',
  roomCode: '1234',
  geohash: 'xn76ur',
  createdAt: 0,
  expiresAt: 1000,
  participants: [],
  game: null,
  ...over,
});

const identityAt = (n: number): ParticipantIdentity => ({
  color: PARTICIPANT_COLORS[n % PARTICIPANT_COLORS.length] as ParticipantIdentity['color'],
  icon: PARTICIPANT_ICONS[
    Math.floor(n / PARTICIPANT_COLORS.length) % PARTICIPANT_ICONS.length
  ] as ParticipantIdentity['icon'],
});

/** n 番目の参加者。n が違えば connectionId も識別も必ず違う(96 通りまで) */
const person = (n: number): Participant => ({
  connectionId: `c${n}`,
  identity: identityAt(n),
  joinedAt: n,
});

const drawing = (n: number): NewDrawing => ({
  drawingId: `d${n}`,
  sender: { color: 'red', icon: 'cat' },
  image: { imageData: 'AAAA', imageKey: null },
  createdAt: n,
});

export interface RoomStoreContractOptions {
  /**
   * deleteExpired(now) が期限切れの部屋を即座に削除するか。呼び出し側が必ず明示する(既定値なし)。
   * true: 削除後に getRoomById / getRoomByCode が null、listDrawings が [] になり、削除した部屋の一覧も返す。
   * false: 削除が遅れうるストア(DynamoDB の TTL 任せなど)。この検査だけ行わない。
   *   期限切れの部屋を見せないことは RoomService の読み取り時判定(expiresAt <= now)が保証する。
   * どちらの場合も、期限切れコードの再利用、deleteExpired が例外にならないこと、
   * 期限内の部屋と絵が読めることは必須。
   */
  deletesImmediately: boolean;
}

export function runRoomStoreContract(
  name: string,
  createStore: CreateRoomStore,
  options: RoomStoreContractOptions,
): void {
  describe(`RoomStore contract: ${name}`, () => {
    describe('createRoom / get', () => {
      it('gets a created room by id and by code, and returns null for unknown keys', async () => {
        const store = await createStore();
        expect(await store.createRoom(room(), 0)).toEqual({ ok: true });
        expect(await store.getRoomById('r1')).toEqual(room());
        expect(await store.getRoomByCode('1234')).toEqual(room());
        expect(await store.getRoomById('nope')).toBeNull();
        expect(await store.getRoomByCode('9999')).toBeNull();
      });

      it('returns code_taken for a live room with the same code and keeps the original', async () => {
        const store = await createStore();
        await store.createRoom(room(), 0);
        expect(await store.createRoom(room({ roomId: 'r2' }), 999)).toEqual({
          ok: false,
          reason: 'code_taken',
        });
        expect(await store.getRoomById('r2')).toBeNull();
        expect((await store.getRoomByCode('1234'))?.roomId).toBe('r1');
      });

      it('replaces an expired room with the same code, dropping its drawings', async () => {
        const store = await createStore();
        await store.createRoom(room(), 0);
        await store.appendDrawing('r1', drawing(1), 50);
        expect(await store.createRoom(room({ roomId: 'r2', expiresAt: 5000 }), 1000)).toEqual({
          ok: true,
        });
        expect(await store.getRoomById('r1')).toBeNull();
        expect(await store.listDrawings('r1')).toEqual([]);
        expect((await store.getRoomByCode('1234'))?.roomId).toBe('r2');
      });
    });

    describe('listRoomsByGeohashes', () => {
      it('returns rooms in any of 1 to 9 cells, never rooms without a geohash', async () => {
        const store = await createStore();
        const cells = ['xn76ur', 'xn76us', 'xn76ut', 'xn76uu', 'xn76uv', 'xn76uw', 'xn76ux'];
        for (const [i, geohash] of cells.entries()) {
          await store.createRoom(room({ roomId: `g${i}`, roomCode: String(1000 + i), geohash }), 0);
        }
        await store.createRoom(room({ roomId: 'none', roomCode: '2000', geohash: null }), 0);

        const ids = async (hashes: string[]) =>
          (await store.listRoomsByGeohashes(hashes)).map((r) => r.roomId).sort();
        expect(await ids(['xn76ur'])).toEqual(['g0']);
        expect(await ids(['xn76ur', 'xn76ut', 'zzzzzz'])).toEqual(['g0', 'g2']);
        expect(await ids(cells.concat(['bbbbbb', 'cccccc']))).toEqual(
          cells.map((_, i) => `g${i}`).sort(),
        );
        expect(await ids(['zzzzzz'])).toEqual([]);
      });
    });

    describe('listActiveRoomCodes', () => {
      it('lists only codes of rooms that have not expired', async () => {
        const store = await createStore();
        await store.createRoom(room({ roomId: 'a', roomCode: '1111', expiresAt: 100 }), 0);
        await store.createRoom(room({ roomId: 'b', roomCode: '2222', expiresAt: 200 }), 0);
        expect((await store.listActiveRoomCodes(50)).sort()).toEqual(['1111', '2222']);
        expect(await store.listActiveRoomCodes(100)).toEqual(['2222']);
        expect(await store.listActiveRoomCodes(200)).toEqual([]);
      });
    });

    describe('addParticipant', () => {
      it('adds a participant and returns the updated room', async () => {
        const store = await createStore();
        await store.createRoom(room(), 0);
        const result = await store.addParticipant('r1', person(0), MAX_PARTICIPANTS);
        expect(result.ok).toBe(true);
        if (result.ok) {
          expect(result.added).toBe(true);
          expect(result.room.participants).toEqual([person(0)]);
        }
        expect((await store.getRoomById('r1'))?.participants).toEqual([person(0)]);
      });

      it('returns not_found for an unknown room', async () => {
        const store = await createStore();
        expect(await store.addParticipant('nope', person(0), MAX_PARTICIPANTS)).toEqual({
          ok: false,
          reason: 'not_found',
        });
      });

      it('is idempotent for the same connectionId (added=false, no change)', async () => {
        const store = await createStore();
        await store.createRoom(room(), 0);
        await store.addParticipant('r1', person(0), MAX_PARTICIPANTS);
        const again = await store.addParticipant(
          'r1',
          { ...person(0), identity: identityAt(5) },
          MAX_PARTICIPANTS,
        );
        expect(again.ok).toBe(true);
        if (again.ok) {
          expect(again.added).toBe(false);
          expect(again.room.participants).toEqual([person(0)]);
        }
      });

      it('returns full at capacity and leaves the room unchanged', async () => {
        const store = await createStore();
        await store.createRoom(room(), 0);
        for (let i = 0; i < 3; i += 1) await store.addParticipant('r1', person(i), 3);
        expect(await store.addParticipant('r1', person(3), 3)).toEqual({
          ok: false,
          reason: 'full',
        });
        expect((await store.getRoomById('r1'))?.participants).toHaveLength(3);
      });

      it('returns identity_taken when another connection has the same color and icon', async () => {
        const store = await createStore();
        await store.createRoom(room(), 0);
        await store.addParticipant('r1', person(0), MAX_PARTICIPANTS);
        const clash: Participant = { ...person(1), identity: person(0).identity };
        expect(await store.addParticipant('r1', clash, MAX_PARTICIPANTS)).toEqual({
          ok: false,
          reason: 'identity_taken',
        });
        expect((await store.getRoomById('r1'))?.participants).toHaveLength(1);
      });
    });

    describe('removeParticipant', () => {
      it('removes the participant and returns the updated room', async () => {
        const store = await createStore();
        await store.createRoom(room(), 0);
        await store.addParticipant('r1', person(0), MAX_PARTICIPANTS);
        await store.addParticipant('r1', person(1), MAX_PARTICIPANTS);
        const updated = await store.removeParticipant('r1', 'c0');
        expect(updated?.participants).toEqual([person(1)]);
        expect((await store.getRoomById('r1'))?.participants).toEqual([person(1)]);
      });

      it('does not fail for a non-participant, and returns null for an unknown room', async () => {
        const store = await createStore();
        await store.createRoom(room(), 0);
        await store.addParticipant('r1', person(0), MAX_PARTICIPANTS);
        expect((await store.removeParticipant('r1', 'ghost'))?.participants).toEqual([person(0)]);
        expect(await store.removeParticipant('nope', 'c0')).toBeNull();
      });

      it('frees the identity for a later participant', async () => {
        const store = await createStore();
        await store.createRoom(room(), 0);
        await store.addParticipant('r1', person(0), MAX_PARTICIPANTS);
        await store.removeParticipant('r1', 'c0');
        const reuse: Participant = { ...person(1), identity: person(0).identity };
        const result = await store.addParticipant('r1', reuse, MAX_PARTICIPANTS);
        expect(result.ok).toBe(true);
      });
    });

    describe('deleteRoomIfEmpty', () => {
      it('deletes an empty room with its drawings and code, and reports it', async () => {
        const store = await createStore();
        await store.createRoom(room(), 0);
        await store.addParticipant('r1', person(0), MAX_PARTICIPANTS);
        await store.appendDrawing('r1', drawing(1), 50);
        await store.removeParticipant('r1', 'c0');
        expect(await store.deleteRoomIfEmpty('r1')).toEqual({ roomId: 'r1', geohash: 'xn76ur' });
        expect(await store.getRoomById('r1')).toBeNull();
        expect(await store.getRoomByCode('1234')).toBeNull();
        expect(await store.listDrawings('r1')).toEqual([]);
        expect(await store.deleteRoomIfEmpty('r1')).toBeNull();
      });
      it('reports a null geohash for a room without an area', async () => {
        const store = await createStore();
        await store.createRoom(room({ geohash: null }), 0);
        expect(await store.deleteRoomIfEmpty('r1')).toEqual({ roomId: 'r1', geohash: null });
      });
      it('refuses later writes to the deleted room (not_found)', async () => {
        const store = await createStore();
        await store.createRoom(room(), 0);
        await store.deleteRoomIfEmpty('r1');
        expect(await store.addParticipant('r1', person(1), MAX_PARTICIPANTS)).toEqual({
          ok: false,
          reason: 'not_found',
        });
        expect(await store.appendDrawing('r1', drawing(2), 50)).toEqual({
          ok: false,
          reason: 'not_found',
        });
        expect(await store.removeParticipant('r1', 'c0')).toBeNull();
      });
      it('lets the code be reused by a new room at once', async () => {
        const store = await createStore();
        await store.createRoom(room(), 0);
        await store.deleteRoomIfEmpty('r1');
        expect(await store.createRoom(room({ roomId: 'r2' }), 0)).toEqual({ ok: true });
        expect((await store.getRoomByCode('1234'))?.roomId).toBe('r2');
      });
      it('keeps a room that has a participant, with its drawings, and returns null', async () => {
        const store = await createStore();
        await store.createRoom(room(), 0);
        await store.addParticipant('r1', person(0), MAX_PARTICIPANTS);
        await store.appendDrawing('r1', drawing(1), 50);
        expect(await store.deleteRoomIfEmpty('r1')).toBeNull();
        expect((await store.getRoomById('r1'))?.participants).toEqual([person(0)]);
        expect((await store.getRoomByCode('1234'))?.roomId).toBe('r1');
        expect((await store.listDrawings('r1')).map((d) => d.seq)).toEqual([1]);
      });
      it('returns null for an unknown room and does not touch other rooms', async () => {
        const store = await createStore();
        await store.createRoom(room(), 0);
        expect(await store.deleteRoomIfEmpty('nope')).toBeNull();
        expect((await store.getRoomById('r1'))?.roomId).toBe('r1');
      });
      type DeleteOp =
        { kind: 'add'; n: number } | { kind: 'remove'; n: number } | { kind: 'delete' };
      const deleteOpArb: fc.Arbitrary<DeleteOp> = fc.oneof(
        fc.record({ kind: fc.constant('add' as const), n: fc.integer({ min: 0, max: 3 }) }),
        fc.record({ kind: fc.constant('remove' as const), n: fc.integer({ min: 0, max: 3 }) }),
        fc.record({ kind: fc.constant('delete' as const) }),
      );
      it('never deletes a room that has a participant (add / remove / delete sequences)', async () => {
        await fc.assert(
          fc.asyncProperty(fc.array(deleteOpArb, { maxLength: 20 }), async (ops: DeleteOp[]) => {
            const store = await createStore();
            await store.createRoom(room(), 0);
            let members: string[] = [];
            let deleted = false;
            for (const op of ops) {
              if (op.kind === 'add') {
                const result = await store.addParticipant('r1', person(op.n), MAX_PARTICIPANTS);
                if (deleted) {
                  expect(result).toEqual({ ok: false, reason: 'not_found' });
                } else if (!members.includes(`c${op.n}`)) {
                  members = [...members, `c${op.n}`];
                }
              } else if (op.kind === 'remove') {
                await store.removeParticipant('r1', `c${op.n}`);
                members = members.filter((m) => m !== `c${op.n}`);
              } else {
                const result = await store.deleteRoomIfEmpty('r1');
                if (!deleted && members.length === 0) {
                  expect(result).toEqual({ roomId: 'r1', geohash: 'xn76ur' });
                  deleted = true;
                } else {
                  expect(result).toBeNull();
                }
              }
            }
            const got = await store.getRoomById('r1');
            if (deleted) {
              expect(got).toBeNull();
            } else {
              expect(got?.participants.map((p) => p.connectionId).sort()).toEqual(
                [...members].sort(),
              );
            }
          }),
          { numRuns: 50 },
        );
      });
    });
    describe('appendDrawing / listDrawings', () => {
      it('assigns seq from 1 in order and lists oldest first', async () => {
        const store = await createStore();
        await store.createRoom(room(), 0);
        for (let i = 1; i <= 3; i += 1) {
          const r = await store.appendDrawing('r1', drawing(i), 50);
          expect(r.ok && r.drawing).toEqual({ ...drawing(i), seq: i });
        }
        const listed = await store.listDrawings('r1');
        expect(listed.map((d) => d.seq)).toEqual([1, 2, 3]);
        expect(listed.map((d) => d.drawingId)).toEqual(['d1', 'd2', 'd3']);
      });

      it('keeps only the newest maxDrawings and keeps seq increasing', async () => {
        const store = await createStore();
        await store.createRoom(room(), 0);
        for (let i = 1; i <= 5; i += 1) await store.appendDrawing('r1', drawing(i), 3);
        expect((await store.listDrawings('r1')).map((d) => d.seq)).toEqual([3, 4, 5]);
        const next = await store.appendDrawing('r1', drawing(6), 3);
        expect(next.ok && next.drawing.seq).toBe(6);
      });

      it('keeps seq independent per room', async () => {
        const store = await createStore();
        await store.createRoom(room(), 0);
        await store.createRoom(room({ roomId: 'r2', roomCode: '5678' }), 0);
        await store.appendDrawing('r1', drawing(1), 50);
        const other = await store.appendDrawing('r2', drawing(2), 50);
        expect(other.ok && other.drawing.seq).toBe(1);
        expect(await store.listDrawings('r1')).toHaveLength(1);
      });

      it('returns not_found for appending to an unknown room, and [] when listing one', async () => {
        const store = await createStore();
        expect(await store.appendDrawing('nope', drawing(1), 50)).toEqual({
          ok: false,
          reason: 'not_found',
        });
        expect(await store.listDrawings('nope')).toEqual([]);
      });

      it('clearDrawings removes every drawing of the room, keeps other rooms, and seq goes on', async () => {
        const store = await createStore();
        await store.createRoom(room(), 0);
        await store.createRoom(room({ roomId: 'r2', roomCode: '5678' }), 0);
        for (let i = 1; i <= 3; i += 1) await store.appendDrawing('r1', drawing(i), 50);
        await store.appendDrawing('r2', drawing(9), 50);
        await store.clearDrawings('r1');
        expect(await store.listDrawings('r1')).toEqual([]);
        expect(await store.listDrawings('r2')).toHaveLength(1);
        const next = await store.appendDrawing('r1', drawing(4), 50);
        expect(next.ok && next.drawing.seq).toBe(4);
        expect((await store.listDrawings('r1')).map((d) => d.drawingId)).toEqual(['d4']);
      });
      it('clearDrawings does not fail for an unknown room or an empty room', async () => {
        const store = await createStore();
        await store.createRoom(room(), 0);
        await expect(store.clearDrawings('nope')).resolves.toBeUndefined();
        await expect(store.clearDrawings('r1')).resolves.toBeUndefined();
        expect(await store.listDrawings('r1')).toEqual([]);
      });
      it('stores imageKey drawings as given', async () => {
        const store = await createStore();
        await store.createRoom(room(), 0);
        const keyed: NewDrawing = { ...drawing(1), image: { imageData: null, imageKey: 'k1' } };
        await store.appendDrawing('r1', keyed, 50);
        expect((await store.listDrawings('r1'))[0]?.image).toEqual({
          imageData: null,
          imageKey: 'k1',
        });
      });
    });

    describe('deleteExpired', () => {
      // --- すべてのストアで必須 ---
      it('resolves without throwing, including when there is nothing to delete', async () => {
        const store = await createStore();
        await expect(store.deleteExpired(0)).resolves.toBeDefined();
        await store.createRoom(room({ expiresAt: 100 }), 0);
        await expect(store.deleteExpired(99)).resolves.toBeDefined();
      });

      it('keeps unexpired rooms and their drawings readable', async () => {
        const store = await createStore();
        await store.createRoom(room({ roomId: 'old', roomCode: '1111', expiresAt: 100 }), 0);
        await store.createRoom(room({ roomId: 'live', roomCode: '3333', expiresAt: 200 }), 0);
        await store.appendDrawing('live', drawing(1), 50);
        await store.deleteExpired(100);
        expect((await store.getRoomById('live'))?.roomId).toBe('live');
        expect((await store.getRoomByCode('3333'))?.roomId).toBe('live');
        expect((await store.listDrawings('live')).map((d) => d.seq)).toEqual([1]);
      });

      it('lets an expired room code be reused after deleteExpired', async () => {
        const store = await createStore();
        await store.createRoom(room(), 0);
        await store.deleteExpired(1000);
        expect(await store.createRoom(room({ roomId: 'r9', expiresAt: 5000 }), 1000)).toEqual({
          ok: true,
        });
        expect((await store.getRoomByCode('1234'))?.roomId).toBe('r9');
      });

      it('lets an expired room code be reused without deleteExpired', async () => {
        const store = await createStore();
        await store.createRoom(room(), 0);
        expect(await store.createRoom(room({ roomId: 'r8', expiresAt: 5000 }), 1000)).toEqual({
          ok: true,
        });
        expect((await store.getRoomByCode('1234'))?.roomId).toBe('r8');
      });

      // --- 即時削除するストア(deletesImmediately: true)だけ ---
      // 即時削除しないストア(TTL 任せ)では、期限切れの非表示は RoomService の読み取り時判定が担う。
      it.runIf(options.deletesImmediately)(
        'deletes rooms with expiresAt <= now, with their drawings, and reports them',
        async () => {
          const store = await createStore();
          await store.createRoom(room({ roomId: 'old', roomCode: '1111', expiresAt: 100 }), 0);
          await store.createRoom(
            room({ roomId: 'nogeo', roomCode: '2222', geohash: null, expiresAt: 100 }),
            0,
          );
          await store.createRoom(room({ roomId: 'live', roomCode: '3333', expiresAt: 200 }), 0);
          await store.appendDrawing('old', drawing(1), 50);

          expect(await store.deleteExpired(99)).toEqual([]);
          const deleted = await store.deleteExpired(100);
          expect(deleted.sort((a, b) => a.roomId.localeCompare(b.roomId))).toEqual([
            { roomId: 'nogeo', geohash: null },
            { roomId: 'old', geohash: 'xn76ur' },
          ]);
          expect(await store.getRoomById('old')).toBeNull();
          expect(await store.getRoomByCode('1111')).toBeNull();
          expect(await store.getRoomById('nogeo')).toBeNull();
          expect(await store.getRoomByCode('2222')).toBeNull();
          expect(await store.listDrawings('old')).toEqual([]);
          expect((await store.getRoomById('live'))?.roomId).toBe('live');
        },
      );
    });

    // ai-host: claimAiSlot(部屋ごとの間隔と、UTC 日ごとの上限を 1 つの原子的な操作で確保する)。
    // 時刻はすべて引数で与える。部屋の expiresAt は見ない契約なので、遠い将来にして実際の TTL に消されないようにする。
    describe('claimAiSlot', () => {
      const WINDOW_MS = 20_000;
      const T0 = Date.UTC(2030, 0, 15, 12, 0, 0, 0);
      const NEXT_DAY = Date.UTC(2030, 0, 16, 0, 0, 0, 0);
      const limits = (dailyCap: number, windowMs = WINDOW_MS) => ({ windowMs, dailyCap });
      const aiRoom = (id: string): Room =>
        room({
          roomId: id,
          roomCode: String(1000 + (Number(/\d+$/.exec(id)?.[0] ?? 0) % 9000)),
          expiresAt: T0 + 7 * 86_400_000,
        });
      const makeRooms = async (store: RoomStore, ids: string[]): Promise<void> => {
        for (const id of ids) expect(await store.createRoom(aiRoom(id), T0)).toEqual({ ok: true });
      };
      const okCount = (results: Array<{ ok: boolean }>): number =>
        results.filter((r) => r.ok).length;

      it('① returns ok for a new room', async () => {
        const store = await createStore();
        await makeRooms(store, ['a1']);
        expect(await store.claimAiSlot('a1', T0, limits(10))).toEqual({ ok: true });
      });

      it('② rejects a second claim right after with room_window', async () => {
        const store = await createStore();
        await makeRooms(store, ['a1']);
        await store.claimAiSlot('a1', T0, limits(10));
        expect(await store.claimAiSlot('a1', T0, limits(10))).toEqual({
          ok: false,
          reason: 'room_window',
        });
      });

      it('③ rejects at now + windowMs - 1 and accepts at now + windowMs', async () => {
        const store = await createStore();
        await makeRooms(store, ['a1']);
        expect(await store.claimAiSlot('a1', T0, limits(10))).toEqual({ ok: true });
        expect(await store.claimAiSlot('a1', T0 + WINDOW_MS - 1, limits(10))).toEqual({
          ok: false,
          reason: 'room_window',
        });
        expect(await store.claimAiSlot('a1', T0 + WINDOW_MS, limits(10))).toEqual({ ok: true });
      });

      it('④ returns room_not_found for an unknown room', async () => {
        const store = await createStore();
        expect(await store.claimAiSlot('nope', T0, limits(10))).toEqual({
          ok: false,
          reason: 'room_not_found',
        });
      });

      it('⑤ allows dailyCap claims in one UTC day across rooms, then daily_cap', async () => {
        const store = await createStore();
        await makeRooms(store, ['a1', 'a2', 'a3']);
        const results = [
          await store.claimAiSlot('a1', T0, limits(2)),
          await store.claimAiSlot('a2', T0, limits(2)),
          await store.claimAiSlot('a3', T0, limits(2)),
        ];
        expect(results).toEqual([{ ok: true }, { ok: true }, { ok: false, reason: 'daily_cap' }]);
        expect(okCount(results)).toBeLessThanOrEqual(2);
      });

      it('⑥ starts a new counter at 00:00:00.000 UTC', async () => {
        const store = await createStore();
        await makeRooms(store, ['a1', 'a2']);
        // 前日の最後のミリ秒に上限(1)に達する。windowMs を 1 にして、間隔の影響を除く
        expect(await store.claimAiSlot('a1', NEXT_DAY - 1, limits(1, 1))).toEqual({ ok: true });
        expect(await store.claimAiSlot('a2', NEXT_DAY - 1, limits(1, 1))).toEqual({
          ok: false,
          reason: 'daily_cap',
        });
        expect(await store.claimAiSlot('a2', NEXT_DAY, limits(1, 1))).toEqual({ ok: true });
        // 翌日の上限(1)にも達した
        expect(await store.claimAiSlot('a1', NEXT_DAY + 1, limits(1, 1))).toEqual({
          ok: false,
          reason: 'daily_cap',
        });
      });

      it('⑦ a daily_cap rejection does not consume the room window', async () => {
        const store = await createStore();
        await makeRooms(store, ['a1', 'a2']);
        expect(await store.claimAiSlot('a1', NEXT_DAY - 1, limits(1))).toEqual({ ok: true });
        expect(await store.claimAiSlot('a2', NEXT_DAY - 1, limits(1))).toEqual({
          ok: false,
          reason: 'daily_cap',
        });
        // 1ms 後の翌日。a2 の間隔が消費されていたら room_window になる
        expect(await store.claimAiSlot('a2', NEXT_DAY, limits(1))).toEqual({ ok: true });
      });

      it('⑧ a room_window rejection does not consume the daily counter', async () => {
        const store = await createStore();
        const cap = 3;
        await makeRooms(store, ['a1', 'a2', 'a3', 'a4']);
        const results = [await store.claimAiSlot('a1', T0, limits(cap))];
        for (let k = 1; k <= 5; k += 1) {
          expect(await store.claimAiSlot('a1', T0 + k, limits(cap))).toEqual({
            ok: false,
            reason: 'room_window',
          });
        }
        results.push(await store.claimAiSlot('a2', T0 + 10, limits(cap)));
        results.push(await store.claimAiSlot('a3', T0 + 11, limits(cap)));
        expect(results).toEqual([{ ok: true }, { ok: true }, { ok: true }]);
        // ちょうど cap 回で止まる
        expect(await store.claimAiSlot('a4', T0 + 12, limits(cap))).toEqual({
          ok: false,
          reason: 'daily_cap',
        });
        expect(okCount(results)).toBeLessThanOrEqual(cap);
      });

      it('⑨ dailyCap 0 is always daily_cap and does not consume the room window', async () => {
        const store = await createStore();
        await makeRooms(store, ['a1']);
        for (let k = 0; k < 3; k += 1) {
          expect(await store.claimAiSlot('a1', T0 + k, limits(0))).toEqual({
            ok: false,
            reason: 'daily_cap',
          });
        }
        // 間隔を消費していなければ、上限を上げたすぐあとに確保できる
        expect(await store.claimAiSlot('a1', T0 + 3, limits(1))).toEqual({ ok: true });
      });

      it('⑩ reports room_window when both the window and the daily cap reject', async () => {
        const store = await createStore();
        await makeRooms(store, ['a1']);
        expect(await store.claimAiSlot('a1', T0, limits(1))).toEqual({ ok: true });
        expect(await store.claimAiSlot('a1', T0 + 1, limits(1))).toEqual({
          ok: false,
          reason: 'room_window',
        });
      });

      it('⑪ concurrent claims: exactly one for one room; at most min(M, dailyCap) across rooms', async () => {
        // 同じ部屋への N 個の同時の呼び出し
        const sameRoom = await createStore();
        await makeRooms(sameRoom, ['a1']);
        const n = 10;
        const sameResults = await Promise.all(
          Array.from({ length: n }, () => sameRoom.claimAiSlot('a1', T0, limits(1000))),
        );
        expect(okCount(sameResults)).toBe(1);
        for (const r of sameResults) {
          if (!r.ok) expect(['room_window', 'contention']).toContain(r.reason);
        }

        // M 個の別の部屋への同時の呼び出し(上限が M より小さい場合と大きい場合)
        for (const [m, cap] of [
          [8, 5],
          [3, 5],
        ] as const) {
          const store = await createStore();
          const ids = Array.from({ length: m }, (_, i) => `b${i}`);
          await makeRooms(store, ids);
          const results = await Promise.all(
            ids.map((id) => store.claimAiSlot(id, T0, limits(cap))),
          );
          expect(okCount(results)).toBeLessThanOrEqual(Math.min(m, cap));
          for (const r of results) {
            if (!r.ok) expect(['daily_cap', 'contention']).toContain(r.reason);
          }
        }
      });
    });
    // Feature: local-prototype, Property 12: RoomStore はモデルと同じ結果を返す
    // **Validates: Requirements 10.3, 10.10, 13.5**
    describe('model equivalence', () => {
      type Op = { kind: 'add'; n: number } | { kind: 'remove'; n: number } | { kind: 'draw' };
      const opArb = fc.oneof(
        fc.record({ kind: fc.constant('add' as const), n: fc.integer({ min: 0, max: 5 }) }),
        fc.record({ kind: fc.constant('remove' as const), n: fc.integer({ min: 0, max: 5 }) }),
        fc.record({ kind: fc.constant('draw' as const) }),
      );

      it('matches a simple in-memory model for add / remove / append sequences', async () => {
        await fc.assert(
          fc.asyncProperty(
            fc.array(opArb, { maxLength: 30 }),
            fc.integer({ min: 1, max: 4 }),
            async (ops: Op[], maxDrawings) => {
              const capacity = 3;
              const store = await createStore();
              await store.createRoom(room(), 0);
              let members: Participant[] = [];
              let seqs: number[] = [];
              let nextSeq = 1;
              for (const op of ops) {
                if (op.kind === 'add') {
                  const p = person(op.n);
                  const result = await store.addParticipant('r1', p, capacity);
                  if (members.some((m) => m.connectionId === p.connectionId)) {
                    expect(result.ok && !result.added).toBe(true);
                  } else if (members.length >= capacity) {
                    expect(result).toEqual({ ok: false, reason: 'full' });
                  } else {
                    expect(result.ok && result.added).toBe(true);
                    members = [...members, p];
                  }
                } else if (op.kind === 'remove') {
                  await store.removeParticipant('r1', `c${op.n}`);
                  members = members.filter((m) => m.connectionId !== `c${op.n}`);
                } else {
                  const r = await store.appendDrawing('r1', drawing(nextSeq), maxDrawings);
                  expect(r.ok && r.drawing.seq).toBe(nextSeq);
                  seqs = [...seqs, nextSeq].slice(-maxDrawings);
                  nextSeq += 1;
                }
              }
              const got = await store.getRoomById('r1');
              expect(got?.participants.map((p) => p.connectionId).sort()).toEqual(
                members.map((m) => m.connectionId).sort(),
              );
              expect((await store.listDrawings('r1')).map((d) => d.seq)).toEqual(seqs);
            },
          ),
          { numRuns: 100 },
        );
      });
    });
    describe('updateGame / game', () => {
      const lobby = (version: number): GameData => ({ phase: 'lobby', version, involved: [] });

      it('createRoom saves game, and getRoomById returns it', async () => {
        const store = await createStore();
        await store.createRoom(room({ game: lobby(0) }), 0);
        const got = await store.getRoomById('r1');
        expect(got?.game).toEqual(lobby(0));
        expect((await store.getRoomByCode('1234'))?.game).toEqual(lobby(0));
      });

      it('writes when the version matches, and returns the updated room', async () => {
        const store = await createStore();
        await store.createRoom(room({ game: lobby(0) }), 0);
        const result = await store.updateGame('r1', 0, lobby(1));
        expect(result.ok && result.room.game).toEqual(lobby(1));
        expect((await store.getRoomById('r1'))?.game).toEqual(lobby(1));
      });

      it('returns not_found for an unknown room', async () => {
        const store = await createStore();
        expect(await store.updateGame('nope', 0, lobby(1))).toEqual({
          ok: false,
          reason: 'not_found',
        });
      });

      it('returns conflict for a wrong version and changes nothing', async () => {
        const store = await createStore();
        await store.createRoom(room({ game: lobby(2) }), 0);
        expect(await store.updateGame('r1', 1, lobby(2))).toEqual({
          ok: false,
          reason: 'conflict',
        });
        expect(await store.updateGame('r1', 3, lobby(4))).toEqual({
          ok: false,
          reason: 'conflict',
        });
        expect((await store.getRoomById('r1'))?.game).toEqual(lobby(2));
      });

      it('a legacy room (no game) can be written only with expectedVersion -1', async () => {
        const store = await createStore();
        await store.createRoom(room(), 0);
        expect(await store.updateGame('r1', 0, lobby(1))).toEqual({
          ok: false,
          reason: 'conflict',
        });
        expect((await store.getRoomById('r1'))?.game).toBeNull();
        const result = await store.updateGame('r1', -1, lobby(0));
        expect(result.ok && result.room.game).toEqual(lobby(0));
      });

      it('Property 13: of two writes with the same version only the first succeeds', async () => {
        await fc.assert(
          fc.asyncProperty(
            fc.integer({ min: 0, max: 20 }),
            fc.integer({ min: 1, max: 5 }),
            async (start, extra) => {
              const store = await createStore();
              await store.createRoom(room({ game: lobby(start) }), 0);
              const results = await Promise.all(
                Array.from({ length: extra + 1 }, () =>
                  store.updateGame('r1', start, lobby(start + 1)),
                ),
              );
              expect(results.filter((r) => r.ok)).toHaveLength(1);
              expect(results.filter((r) => !r.ok && r.reason === 'conflict')).toHaveLength(extra);
              expect((await store.getRoomById('r1'))?.game?.version).toBe(start + 1);
            },
          ),
          { numRuns: 20 },
        );
      });

      it('the stored game is a copy: changing the returned room does not change the store', async () => {
        const store = await createStore();
        await store.createRoom(room({ game: lobby(0) }), 0);
        const got = await store.getRoomById('r1');
        if (got?.game) got.game.involved.push('red:cat');
        expect((await store.getRoomById('r1'))?.game?.involved).toEqual([]);
      });

      it.runIf(options.deletesImmediately)(
        'deleteExpired removes the game with the room',
        async () => {
          const store = await createStore();
          await store.createRoom(room({ game: lobby(0) }), 0);
          await store.deleteExpired(5000);
          expect(await store.getRoomById('r1')).toBeNull();
          expect(await store.updateGame('r1', 0, lobby(1))).toEqual({
            ok: false,
            reason: 'not_found',
          });
        },
      );
    });
  });
}
