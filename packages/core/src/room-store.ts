import type { GameData } from './game/types.js';
import type { Participant, Room, StoredDrawing } from './room-types.js';

export type CreateRoomResult = { ok: true } | { ok: false; reason: 'code_taken' };
export type AddParticipantResult =
  | { ok: true; room: Room; added: boolean } // added=false: すでに参加者(変更なし)
  | { ok: false; reason: 'not_found' | 'full' | 'identity_taken' };
export type NewDrawing = Omit<StoredDrawing, 'seq'>;
export type AppendDrawingResult =
  { ok: true; drawing: StoredDrawing } | { ok: false; reason: 'not_found' };
export type UpdateGameResult =
  { ok: true; room: Room } | { ok: false; reason: 'not_found' | 'conflict' };
export type DeletedRoom = { roomId: string; geohash: string | null };

/** AI 呼び出しの枠の上限。windowMs: 部屋ごとの最短間隔(ミリ秒)、dailyCap: 1 つの UTC 日のシステム全体の回数 */
export type AiSlotLimits = { windowMs: number; dailyCap: number };
export type AiSlotResult =
  | { ok: true }
  | { ok: false; reason: 'room_window' | 'daily_cap' | 'room_not_found' | 'contention' };

export interface RoomStore {
  /** 期限切れでない部屋が同じ roomCode を持つなら code_taken。期限切れの同じ roomCode の部屋は、置き換える(その部屋と絵を消す) */
  createRoom(room: Room, now: number): Promise<CreateRoomResult>;
  /** 期限切れかどうかは判定しない(呼び出し側が expiresAt で判定する) */
  getRoomById(roomId: string): Promise<Room | null>;
  getRoomByCode(roomCode: string): Promise<Room | null>;
  /** geohashes は 1〜9 個。geohash が null の部屋は返らない。期限切れも返りうる */
  listRoomsByGeohashes(geohashes: readonly string[]): Promise<Room[]>;
  /** 期限切れでない部屋の roomCode(部屋番号の払い出し用) */
  listActiveRoomCodes(now: number): Promise<string[]>;
  /** 原子的。同じ connectionId がいれば added=false で成功。満員なら full、同じ識別がいれば identity_taken */
  addParticipant(
    roomId: string,
    participant: Participant,
    maxParticipants: number,
  ): Promise<AddParticipantResult>;
  /** 更新後の部屋、または部屋がなければ null。参加者でなくても失敗しない */
  removeParticipant(roomId: string, connectionId: string): Promise<Room | null>;
  /**
   * 原子的。部屋があり、参加者が0人のときだけ、部屋とその絵と roomCode を消して、消した部屋を返す
   * (roomCode はすぐ再利用できる)。部屋がない、または参加者がいるときは、何も変えずに null。
   * 期限切れかどうかは見ない(room-modes 判断 47)
   */
  deleteRoomIfEmpty(roomId: string): Promise<DeletedRoom | null>;
  /** 原子的。seq を割り当て、maxDrawings を超えた古い絵を捨てる */
  appendDrawing(
    roomId: string,
    drawing: NewDrawing,
    maxDrawings: number,
  ): Promise<AppendDrawingResult>;
  /**
   * 原子的。部屋があり、game.version が expectedVersion と等しいときだけ、game を next にして ok: true。
   * (next.version は expectedVersion + 1 であること。呼び出し側が守る)
   * 部屋に game がない(古い部屋)ときは、expectedVersion が -1 のときだけ書ける。
   * 部屋がなければ not_found、Version が合わなければ conflict(何も変えない)。
   * 期限切れは見ない(呼び出し側が expiresAt で判定する)。
   */
  updateGame(roomId: string, expectedVersion: number, next: GameData): Promise<UpdateGameResult>;
  /** seq の昇順(古い順) */
  listDrawings(roomId: string): Promise<StoredDrawing[]>;
  /** 部屋の絵をすべて消す(結果の画面から lobby に戻るとき)。部屋がなくても失敗しない。seq は増え続ける。ほかの部屋の絵は消さない */
  clearDrawings(roomId: string): Promise<void>;
  /** now 以前に期限切れの部屋と、その絵・参加者を消す。消した部屋を返す。roomCode は再利用できる */
  deleteExpired(now: number): Promise<DeletedRoom[]>;
  /**
   * 原子的。次の2つを同時に満たすときだけ、部屋の lastAiCallAt を now に、now の UTC 日のカウンターを +1 にして ok: true。
   *  (a) 部屋が存在し、lastAiCallAt が未設定、または now - lastAiCallAt >= limits.windowMs
   *  (b) now の UTC 日のカウンターが limits.dailyCap 未満
   * どちらかを満たさないときは、何も更新せずに ok: false。
   * 両方を満たさないときの reason の優先順: room_not_found > room_window > daily_cap。
   * 部屋の expiresAt は見ない(期限切れの判定は呼び出し側)。
   * contention は DynamoDB のトランザクションが競合し、再試行しても確保できなかった場合(何も更新していない)。
   */
  claimAiSlot(roomId: string, now: number, limits: AiSlotLimits): Promise<AiSlotResult>;
}
