import { utcDayKey } from './ai-limits.js';
import type {
  AddParticipantResult,
  AiSlotLimits,
  AiSlotResult,
  AppendDrawingResult,
  CreateRoomResult,
  DeletedRoom,
  NewDrawing,
  RoomStore,
  UpdateGameResult,
} from './room-store.js';
import type { GameData } from './game/types.js';
import type { Participant, Room, StoredDrawing } from './room-types.js';

type Entry = {
  room: Room;
  drawings: StoredDrawing[];
  nextSeq: number;
  /** 最後に AI の枠を確保した時刻。未確保は null */
  lastAiCallAt: number | null;
};

function copyRoom(room: Room): Room {
  return {
    ...room,
    participants: room.participants.map((p) => ({ ...p, identity: { ...p.identity } })),
    game: room.game === null ? null : structuredClone(room.game),
  };
}

function copyDrawing(d: StoredDrawing): StoredDrawing {
  return { ...d, sender: { ...d.sender }, image: { ...d.image } as StoredDrawing['image'] };
}

/**
 * メモリ上の RoomStore。各メソッドは await を挟まず同期的に判定と更新を行う(原子性)。
 * 名前・IP・端末 ID・緯度経度は持たない。
 */
export class MemoryRoomStore implements RoomStore {
  private readonly byId = new Map<string, Entry>();
  private readonly idByCode = new Map<string, string>();
  /** UTC 日付キー(YYYY-MM-DD) → その日に確保した AI の枠の数(システム全体) */
  private readonly aiDayCounts = new Map<string, number>();
  /** claimAiSlot がこれまでに見た最も新しい UTC 日付キー */
  private latestAiDay: string | null = null;

  createRoom(room: Room, now: number): Promise<CreateRoomResult> {
    const existingId = this.idByCode.get(room.roomCode);
    if (existingId !== undefined) {
      const existing = this.byId.get(existingId);
      if (existing && existing.room.expiresAt > now) {
        return Promise.resolve({ ok: false, reason: 'code_taken' });
      }
      this.remove(existingId);
    }
    this.byId.set(room.roomId, {
      room: copyRoom(room),
      drawings: [],
      nextSeq: 1,
      lastAiCallAt: null,
    });
    this.idByCode.set(room.roomCode, room.roomId);
    return Promise.resolve({ ok: true });
  }

  getRoomById(roomId: string): Promise<Room | null> {
    const entry = this.byId.get(roomId);
    return Promise.resolve(entry ? copyRoom(entry.room) : null);
  }

  getRoomByCode(roomCode: string): Promise<Room | null> {
    const id = this.idByCode.get(roomCode);
    const entry = id === undefined ? undefined : this.byId.get(id);
    return Promise.resolve(entry ? copyRoom(entry.room) : null);
  }

  listRoomsByGeohashes(geohashes: readonly string[]): Promise<Room[]> {
    const wanted = new Set(geohashes);
    const rooms: Room[] = [];
    for (const { room } of this.byId.values()) {
      if (room.geohash !== null && wanted.has(room.geohash)) rooms.push(copyRoom(room));
    }
    return Promise.resolve(rooms);
  }

  listActiveRoomCodes(now: number): Promise<string[]> {
    const codes: string[] = [];
    for (const { room } of this.byId.values()) {
      if (room.expiresAt > now) codes.push(room.roomCode);
    }
    return Promise.resolve(codes);
  }

  addParticipant(
    roomId: string,
    participant: Participant,
    maxParticipants: number,
  ): Promise<AddParticipantResult> {
    const entry = this.byId.get(roomId);
    if (!entry) return Promise.resolve({ ok: false, reason: 'not_found' });
    const { room } = entry;
    if (room.participants.some((p) => p.connectionId === participant.connectionId)) {
      return Promise.resolve({ ok: true, room: copyRoom(room), added: false });
    }
    if (room.participants.length >= maxParticipants) {
      return Promise.resolve({ ok: false, reason: 'full' });
    }
    if (
      room.participants.some(
        (p) =>
          p.identity.color === participant.identity.color &&
          p.identity.icon === participant.identity.icon,
      )
    ) {
      return Promise.resolve({ ok: false, reason: 'identity_taken' });
    }
    room.participants.push({ ...participant, identity: { ...participant.identity } });
    return Promise.resolve({ ok: true, room: copyRoom(room), added: true });
  }

  removeParticipant(roomId: string, connectionId: string): Promise<Room | null> {
    const entry = this.byId.get(roomId);
    if (!entry) return Promise.resolve(null);
    entry.room.participants = entry.room.participants.filter(
      (p) => p.connectionId !== connectionId,
    );
    return Promise.resolve(copyRoom(entry.room));
  }

  deleteRoomIfEmpty(roomId: string): Promise<DeletedRoom | null> {
    // await を挟まず、判定と削除を同期的に行う(原子性)
    const entry = this.byId.get(roomId);
    if (!entry || entry.room.participants.length > 0) return Promise.resolve(null);
    this.remove(roomId);
    return Promise.resolve({ roomId, geohash: entry.room.geohash });
  }
  appendDrawing(
    roomId: string,
    drawing: NewDrawing,
    maxDrawings: number,
  ): Promise<AppendDrawingResult> {
    const entry = this.byId.get(roomId);
    if (!entry) return Promise.resolve({ ok: false, reason: 'not_found' });
    const stored: StoredDrawing = copyDrawing({ ...drawing, seq: entry.nextSeq });
    entry.nextSeq += 1;
    entry.drawings.push(stored);
    if (entry.drawings.length > maxDrawings) {
      entry.drawings.splice(0, entry.drawings.length - Math.max(0, maxDrawings));
    }
    return Promise.resolve({ ok: true, drawing: copyDrawing(stored) });
  }

  updateGame(roomId: string, expectedVersion: number, next: GameData): Promise<UpdateGameResult> {
    // await を挟まず、判定と更新を同期的に行う(原子性)
    const entry = this.byId.get(roomId);
    if (!entry) return Promise.resolve({ ok: false, reason: 'not_found' });
    const current = entry.room.game === null ? -1 : entry.room.game.version;
    if (current !== expectedVersion) return Promise.resolve({ ok: false, reason: 'conflict' });
    entry.room.game = structuredClone(next);
    return Promise.resolve({ ok: true, room: copyRoom(entry.room) });
  }
  listDrawings(roomId: string): Promise<StoredDrawing[]> {
    const entry = this.byId.get(roomId);
    return Promise.resolve(entry ? entry.drawings.map(copyDrawing) : []);
  }

  clearDrawings(roomId: string): Promise<void> {
    const entry = this.byId.get(roomId);
    if (entry) entry.drawings = [];
    return Promise.resolve();
  }
  deleteExpired(now: number): Promise<DeletedRoom[]> {
    const deleted: DeletedRoom[] = [];
    for (const [roomId, { room }] of [...this.byId]) {
      if (room.expiresAt <= now) {
        deleted.push({ roomId, geohash: room.geohash });
        this.remove(roomId);
      }
    }
    return Promise.resolve(deleted);
  }

  claimAiSlot(roomId: string, now: number, limits: AiSlotLimits): Promise<AiSlotResult> {
    // await を挟まず、判定と更新を同期的に行う(原子性)
    // 拒否する呼び出しは何も変えない。latestAiDay の更新と古いカウンターの削除は ok:true のときだけ行う
    const today = utcDayKey(now);
    const entry = this.byId.get(roomId);
    if (!entry) return Promise.resolve({ ok: false, reason: 'room_not_found' });
    if (entry.lastAiCallAt !== null && now - entry.lastAiCallAt < limits.windowMs) {
      return Promise.resolve({ ok: false, reason: 'room_window' });
    }
    // 更新前の latestAiDay を基準に、その前日より古い日を「破棄済みかもしれない日」とみなす
    // (今回の now ではなく latestAiDay 基準。now が過去に戻っても数え直しにならない)
    // 数えられないため上限に達したものとして拒否する(これで 1 日の上限を厳密に守る)
    if (this.latestAiDay !== null) {
      const oldestKept = utcDayKey(Date.parse(`${this.latestAiDay}T00:00:00Z`) - 86_400_000);
      if (today < oldestKept) return Promise.resolve({ ok: false, reason: 'daily_cap' });
    }
    const count = this.aiDayCounts.get(today) ?? 0;
    if (count >= limits.dailyCap) return Promise.resolve({ ok: false, reason: 'daily_cap' });
    entry.lastAiCallAt = now;
    this.aiDayCounts.set(today, count + 1);
    // 成功したときだけ latestAiDay を進め、新しい latestAiDay の前日より古いカウンターを捨てる
    // (捨てた日は新しい oldestKept より古いので、以後は daily_cap で拒否され上限は破られない)
    if (this.latestAiDay === null || today > this.latestAiDay) this.latestAiDay = today;
    const keepFrom = utcDayKey(Date.parse(`${this.latestAiDay}T00:00:00Z`) - 86_400_000);
    for (const day of [...this.aiDayCounts.keys()]) {
      if (day < keepFrom) this.aiDayCounts.delete(day);
    }
    return Promise.resolve({ ok: true });
  }

  private remove(roomId: string): void {
    const entry = this.byId.get(roomId);
    if (!entry) return;
    this.byId.delete(roomId);
    if (this.idByCode.get(entry.room.roomCode) === roomId) {
      this.idByCode.delete(entry.room.roomCode);
    }
  }
}
