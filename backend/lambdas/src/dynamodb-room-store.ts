// RoomStore の DynamoDB 実装。各メソッドの写し方は design.md「1.3 RoomStore の各メソッドの写し方」。
// 項目の形・キー・式は dynamo-keys.ts の純関数に任せ、このファイルは DynamoDB の呼び出しと失敗の解釈だけを持つ。
import {
  ConditionalCheckFailedException,
  TransactionCanceledException,
} from '@aws-sdk/client-dynamodb';
import {
  BatchWriteCommand,
  DeleteCommand,
  GetCommand,
  PutCommand,
  QueryCommand,
  ScanCommand,
  TransactWriteCommand,
  UpdateCommand,
  type DynamoDBDocumentClient,
} from '@aws-sdk/lib-dynamodb';
import { unmarshall } from '@aws-sdk/util-dynamodb';
import type {
  GameData,
  AddParticipantResult,
  AiSlotLimits,
  AiSlotResult,
  AppendDrawingResult,
  CreateRoomResult,
  DeletedRoom,
  NewDrawing,
  Participant,
  ParticipantIdentity,
  Room,
  RoomStore,
  StoredDrawing,
  UpdateGameResult,
} from '@doodle-nearby/core';
import {
  buildActiveCodesScan,
  buildAddParticipantUpdate,
  buildAppendDrawingUpdate,
  buildClaimAiCounterUpdate,
  buildClaimAiRoomUpdate,
  buildCodeLockDeleteCondition,
  buildCodeLockPutCondition,
  buildDeleteEmptyRoomCondition,
  buildDrawingsQuery,
  buildGeoRoomsQuery,
  buildRemoveParticipantUpdate,
  buildUpdateGameUpdate,
  buildRoomPutCondition,
  classifyAddParticipantFailure,
  classifyUpdateGameFailure,
  codeFromKey,
  codeKey,
  codeLockToItem,
  collectPages,
  drawingKey,
  drawingToItem,
  itemToDrawing,
  itemToRoom,
  roomKey,
  roomToItem,
  type CodeLockItem,
  type DrawingItem,
  type ItemKey,
  type QueryParts,
  type RoomItem,
} from './dynamo-keys.js';

export type DynamoDbRoomStoreOptions = {
  client: DynamoDBDocumentClient;
  tableName: string;
  /** 再試行の待ち時間(テストで差し替える)。既定は setTimeout */
  sleep?: (ms: number) => Promise<void>;
  /** 0 以上 1 未満の乱数(claimAiSlot の再試行の待ち時間。テストで差し替える)。既定は Math.random */
  random?: () => number;
};

/** createRoom で、トランザクションの競合や予約の入れ替わりが起きたときに、全体をやり直す回数 */
const MAX_CREATE_ATTEMPTS = 3;
/** deleteRoomIfEmpty で、トランザクションの競合が起きたときに、全体をやり直す回数 */
const MAX_DELETE_ATTEMPTS = 3;
/** BatchWriteItem の UnprocessedItems を再送する回数 */
const MAX_BATCH_RETRIES = 3;
/** BatchWriteItem の 1 回の上限 */
const BATCH_SIZE = 25;
const BASE_BACKOFF_MS = 50;
/** claimAiSlot で TransactionConflict のときの再試行の回数(最初の 1 回は含まない) */
const MAX_CLAIM_RETRIES = 2;
/** claimAiSlot の再試行の前の待ち時間(ミリ秒)。この範囲の乱数 */
const CLAIM_WAIT_MIN_MS = 10;
const CLAIM_WAIT_MAX_MS = 50;

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class DynamoDbRoomStore implements RoomStore {
  private readonly client: DynamoDBDocumentClient;
  private readonly tableName: string;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly random: () => number;

  constructor(options: DynamoDbRoomStoreOptions) {
    this.client = options.client;
    this.tableName = options.tableName;
    this.sleep = options.sleep ?? defaultSleep;
    this.random = options.random ?? Math.random;
  }

  // ---------- 部屋の作成・取得 ----------

  async createRoom(room: Room, now: number): Promise<CreateRoomResult> {
    for (let attempt = 0; attempt < MAX_CREATE_ATTEMPTS; attempt += 1) {
      // 部屋番号の予約を強い読み取りで見る。期限切れの予約は置き換える
      const lock = await this.getItem<CodeLockItem>(codeKey(room.roomCode));
      if (lock !== undefined && lock.expiresAt > now) return { ok: false, reason: 'code_taken' };
      const oldRoomId = lock?.roomId;

      try {
        await this.client.send(
          new TransactWriteCommand({
            TransactItems: [
              // [0] 部屋 META。[1] 予約。キャンセル理由は、この並びと同じ順で返る
              {
                Put: {
                  TableName: this.tableName,
                  Item: roomToItem(room, 0),
                  ...buildRoomPutCondition(),
                },
              },
              {
                Put: {
                  TableName: this.tableName,
                  Item: codeLockToItem(room),
                  ...buildCodeLockPutCondition(now, oldRoomId),
                },
              },
              // [2] 期限切れの予約があったときだけ、古い部屋 META の削除を同じトランザクションに含める
              ...(oldRoomId !== undefined
                ? [{ Delete: { TableName: this.tableName, Key: roomKey(oldRoomId) } }]
                : []),
            ],
          }),
        );
      } catch (error) {
        if (!(error instanceof TransactionCanceledException)) throw error;
        const codes = (error.CancellationReasons ?? []).map((reason) => reason.Code);
        if (codes[1] === 'ConditionalCheckFailed') {
          // 予約がなかったのに、読み取りのあとで予約が作られた: 別の作成者が先に取った
          if (oldRoomId === undefined) return { ok: false, reason: 'code_taken' };
          // 期限切れの予約が、読み取りのあとで入れ替わった: 読み直して判定する
        } else if (codes[0] === 'ConditionalCheckFailed') {
          throw error; // roomId(UUID)の衝突。想定外
        } else if (!codes.includes('TransactionConflict')) {
          throw error;
        }
        await this.sleep(BASE_BACKOFF_MS * 2 ** attempt);
        continue;
      }

      // 古い部屋の絵を消す(ベストエフォート。残っても TTL で消える)
      if (oldRoomId !== undefined) {
        try {
          await this.deleteDrawingsOf(oldRoomId);
        } catch {
          // 無視する
        }
      }
      return { ok: true };
    }
    throw new Error(`createRoom: ${MAX_CREATE_ATTEMPTS} 回やり直しても競合が解けなかった`);
  }

  async getRoomById(roomId: string): Promise<Room | null> {
    const item = await this.getItem<RoomItem>(roomKey(roomId));
    return item === undefined ? null : itemToRoom(item);
  }

  async getRoomByCode(roomCode: string): Promise<Room | null> {
    const lock = await this.getItem<CodeLockItem>(codeKey(roomCode));
    return lock === undefined ? null : this.getRoomById(lock.roomId);
  }

  async listRoomsByGeohashes(geohashes: readonly string[]): Promise<Room[]> {
    const perCell = await Promise.all(
      [...new Set(geohashes)].map((geohash) =>
        this.queryAll<RoomItem>(buildGeoRoomsQuery(geohash), false),
      ),
    );
    return perCell.flat().map(itemToRoom);
  }

  async listActiveRoomCodes(now: number): Promise<string[]> {
    const scan = buildActiveCodesScan(now);
    const items = await collectPages(async (startKey) => {
      const out = await this.client.send(
        new ScanCommand({
          TableName: this.tableName,
          ...scan,
          ConsistentRead: true,
          ExclusiveStartKey: startKey,
        }),
      );
      return { items: (out.Items ?? []) as Array<{ pk: string }>, lastKey: out.LastEvaluatedKey };
    });
    return items.map((item) => codeFromKey(item.pk));
  }

  // ---------- 参加者 ----------

  async addParticipant(
    roomId: string,
    participant: Participant,
    maxParticipants: number,
  ): Promise<AddParticipantResult> {
    try {
      const out = await this.client.send(
        new UpdateCommand({
          TableName: this.tableName,
          Key: roomKey(roomId),
          ...buildAddParticipantUpdate(participant, maxParticipants),
          ReturnValues: 'ALL_NEW',
          ReturnValuesOnConditionCheckFailure: 'ALL_OLD',
        }),
      );
      return { ok: true, room: itemToRoom(out.Attributes as RoomItem), added: true };
    } catch (error) {
      if (!(error instanceof ConditionalCheckFailedException)) throw error;
      // 例外の Item は DynamoDB の型付きの形のまま来るので、unmarshall で戻す(ALL_OLD。項目がなければ undefined)
      const oldItem = error.Item === undefined ? undefined : (unmarshall(error.Item) as RoomItem);
      return classifyAddParticipantFailure(oldItem, participant, maxParticipants);
    }
  }

  async removeParticipant(roomId: string, connectionId: string): Promise<Room | null> {
    // 識別は接続ごとに固定なので、読み取りと更新の間にずれない
    const item = await this.getItem<RoomItem>(roomKey(roomId));
    if (item === undefined) return null;
    const entry = Object.hasOwn(item.participants, connectionId)
      ? item.participants[connectionId]
      : undefined;
    if (entry === undefined) return itemToRoom(item); // 参加者でなくても失敗しない
    try {
      const out = await this.client.send(
        new UpdateCommand({
          TableName: this.tableName,
          Key: roomKey(roomId),
          ...buildRemoveParticipantUpdate(connectionId, {
            color: entry.color,
            icon: entry.icon,
          } as ParticipantIdentity),
          ReturnValues: 'ALL_NEW',
        }),
      );
      return itemToRoom(out.Attributes as RoomItem);
    } catch (error) {
      if (!(error instanceof ConditionalCheckFailedException)) throw error;
      // 読み取りのあとで、すでに外れたか、部屋が消えた: 読み直して返す
      return this.getRoomById(roomId);
    }
  }

  /**
   * 部屋 META(参加者が0人のとき)と部屋番号の予約を、1つのトランザクションで消す(aws-deploy design 1.3)。
   * だれかが入った、または部屋が消えたときは null。競合が解けないときも null(TTL に任せる)
   */
  async deleteRoomIfEmpty(roomId: string): Promise<DeletedRoom | null> {
    for (let attempt = 0; attempt < MAX_DELETE_ATTEMPTS; attempt += 1) {
      const item = await this.getItem<RoomItem>(roomKey(roomId));
      if (item === undefined) return null;
      const room = itemToRoom(item);
      if (room.participants.length > 0) return null;
      try {
        await this.client.send(
          new TransactWriteCommand({
            TransactItems: [
              // [0] 部屋 META。[1] 予約。キャンセル理由は、この並びと同じ順で返る
              {
                Delete: {
                  TableName: this.tableName,
                  Key: roomKey(roomId),
                  ...buildDeleteEmptyRoomCondition(),
                },
              },
              {
                Delete: {
                  TableName: this.tableName,
                  Key: codeKey(room.roomCode),
                  ...buildCodeLockDeleteCondition(roomId),
                },
              },
            ],
          }),
        );
      } catch (error) {
        if (!(error instanceof TransactionCanceledException)) throw error;
        const codes = (error.CancellationReasons ?? []).map((reason) => reason.Code);
        // 読み取りのあとで、だれかが入った、部屋が消えた、または予約がほかの部屋のもの: 消さない
        if (codes.includes('ConditionalCheckFailed')) return null;
        if (!codes.includes('TransactionConflict')) throw error;
        await this.sleep(BASE_BACKOFF_MS * 2 ** attempt);
        continue;
      }
      // 絵を消す(ベストエフォート。残っても TTL で消える)
      try {
        await this.deleteDrawingsOf(roomId);
      } catch {
        // 無視する
      }
      return { roomId, geohash: room.geohash };
    }
    return null;
  }
  // ---------- 絵 ----------
  async appendDrawing(
    roomId: string,
    drawing: NewDrawing,
    maxDrawings: number,
  ): Promise<AppendDrawingResult> {
    // seq の割り当ては原子的。このあと Put の前に落ちると欠番ができる(許容。並びは seq で決まる)
    let room: RoomItem;
    try {
      const out = await this.client.send(
        new UpdateCommand({
          TableName: this.tableName,
          Key: roomKey(roomId),
          ...buildAppendDrawingUpdate(),
          ReturnValues: 'ALL_NEW',
        }),
      );
      room = out.Attributes as RoomItem;
    } catch (error) {
      if (error instanceof ConditionalCheckFailedException)
        return { ok: false, reason: 'not_found' };
      throw error;
    }
    const stored: StoredDrawing = { ...drawing, seq: room.nextSeq };
    // 絵の ttl は、更新後の部屋の ttl と同じ
    await this.client.send(
      new PutCommand({ TableName: this.tableName, Item: drawingToItem(roomId, stored, room.ttl) }),
    );
    if (stored.seq > maxDrawings) {
      await this.client.send(
        new DeleteCommand({
          TableName: this.tableName,
          Key: drawingKey(roomId, stored.seq - maxDrawings),
        }),
      );
    }
    return { ok: true, drawing: stored };
  }

  // ---------- ゲームの状態 ----------
  async updateGame(
    roomId: string,
    expectedVersion: number,
    next: GameData,
  ): Promise<UpdateGameResult> {
    try {
      const out = await this.client.send(
        new UpdateCommand({
          TableName: this.tableName,
          Key: roomKey(roomId),
          ...buildUpdateGameUpdate(expectedVersion, next),
          ReturnValues: 'ALL_NEW',
          ReturnValuesOnConditionCheckFailure: 'ALL_OLD',
        }),
      );
      return { ok: true, room: itemToRoom(out.Attributes as RoomItem) };
    } catch (error) {
      if (!(error instanceof ConditionalCheckFailedException)) throw error;
      const oldItem = error.Item === undefined ? undefined : (unmarshall(error.Item) as RoomItem);
      return { ok: false, reason: classifyUpdateGameFailure(oldItem) };
    }
  }
  async listDrawings(roomId: string): Promise<StoredDrawing[]> {
    const items = await this.queryAll<DrawingItem>(buildDrawingsQuery(roomId), true);
    return items.map(itemToDrawing);
  }

  // ---------- 期限切れ ----------

  /** TTL に任せる。何も消さない(期限切れの部屋は、RoomService が読み取り時に隠す) */
  deleteExpired(): Promise<DeletedRoom[]> {
    return Promise.resolve([]);
  }

  // ---------- AI の枠 ----------

  async clearDrawings(roomId: string): Promise<void> {
    await this.deleteDrawingsOf(roomId);
  }

  async claimAiSlot(roomId: string, now: number, limits: AiSlotLimits): Promise<AiSlotResult> {
    const { Key: roomItemKey, ...roomUpdate } = buildClaimAiRoomUpdate(
      roomId,
      now,
      limits.windowMs,
    );
    const { Key: counterItemKey, ...counterUpdate } = buildClaimAiCounterUpdate(
      now,
      limits.dailyCap,
    );
    for (let attempt = 0; ; attempt += 1) {
      try {
        await this.client.send(
          new TransactWriteCommand({
            TransactItems: [
              // [0] 部屋 META、[1] 日次カウンター。キャンセル理由は、この並びと同じ順で返る
              {
                Update: {
                  TableName: this.tableName,
                  Key: roomItemKey,
                  ...roomUpdate,
                  ReturnValuesOnConditionCheckFailure: 'ALL_OLD',
                },
              },
              {
                Update: {
                  TableName: this.tableName,
                  Key: counterItemKey,
                  ...counterUpdate,
                  ReturnValuesOnConditionCheckFailure: 'ALL_OLD',
                },
              },
            ],
          }),
        );
        return { ok: true };
      } catch (error) {
        if (!(error instanceof TransactionCanceledException)) throw error;
        const reasons = error.CancellationReasons ?? [];
        if (reasons.some((reason) => reason.Code === 'TransactionConflict')) {
          if (attempt >= MAX_CLAIM_RETRIES) return { ok: false, reason: 'contention' };
          const span = CLAIM_WAIT_MAX_MS - CLAIM_WAIT_MIN_MS + 1;
          await this.sleep(CLAIM_WAIT_MIN_MS + Math.floor(this.random() * span));
          continue;
        }
        const [room, counter] = reasons;
        if (room?.Code === 'ConditionalCheckFailed') {
          // ALL_OLD の Item があれば部屋はある(間隔が足りない)。なければ部屋がない
          const exists = room.Item !== undefined && Object.keys(room.Item).length > 0;
          return { ok: false, reason: exists ? 'room_window' : 'room_not_found' };
        }
        if (counter?.Code === 'ConditionalCheckFailed') return { ok: false, reason: 'daily_cap' };
        throw error; // 想定外の理由(スロットリングなど)は呼び出し側に任せる
      }
    }
  }

  // ---------- 内部 ----------

  private async getItem<T>(key: ItemKey): Promise<T | undefined> {
    const out = await this.client.send(
      new GetCommand({ TableName: this.tableName, Key: key, ConsistentRead: true }),
    );
    return out.Item as T | undefined;
  }

  /** Query を、全ページをたどって連結する。GSI は強い読み取りができない */
  private queryAll<T>(query: QueryParts, consistentRead: boolean): Promise<T[]> {
    return collectPages(async (startKey) => {
      const out = await this.client.send(
        new QueryCommand({
          TableName: this.tableName,
          ...query,
          ConsistentRead: consistentRead,
          ExclusiveStartKey: startKey,
        }),
      );
      return { items: (out.Items ?? []) as T[], lastKey: out.LastEvaluatedKey };
    });
  }

  /** 部屋の絵をすべて消す。キーだけ射影して Query し、25 件ずつ BatchWriteItem する */
  private async deleteDrawingsOf(roomId: string): Promise<void> {
    const keys = await collectPages(async (startKey) => {
      const out = await this.client.send(
        new QueryCommand({
          TableName: this.tableName,
          ...buildDrawingsQuery(roomId),
          ProjectionExpression: '#pk, #sk',
          ConsistentRead: true,
          ExclusiveStartKey: startKey,
        }),
      );
      return { items: (out.Items ?? []) as ItemKey[], lastKey: out.LastEvaluatedKey };
    });
    for (let i = 0; i < keys.length; i += BATCH_SIZE) {
      let pending = keys
        .slice(i, i + BATCH_SIZE)
        .map((key) => ({ DeleteRequest: { Key: { pk: key.pk, sk: key.sk } } }));
      for (let retry = 0; pending.length > 0; retry += 1) {
        if (retry > MAX_BATCH_RETRIES) throw new Error('絵の削除が完了しなかった');
        if (retry > 0) await this.sleep(BASE_BACKOFF_MS * 2 ** retry);
        const out = await this.client.send(
          new BatchWriteCommand({ RequestItems: { [this.tableName]: pending } }),
        );
        pending = (out.UnprocessedItems?.[this.tableName] ?? []) as typeof pending;
      }
    }
  }
}
