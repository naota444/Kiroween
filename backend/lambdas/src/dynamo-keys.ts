// DynamoDB のキー・項目の変換・UpdateItem の式を組み立てる純関数。AWS SDK は import しない。
// 項目の形は design.md「1.2 項目」、式は「1.3 RoomStore の各メソッドの写し方」、TTL は「1.4 TTL」。
import type {
  GameData,
  AddParticipantResult,
  ConnectionState,
  DrawingImage,
  Participant,
  ParticipantIdentity,
  Room,
  StoredDrawing,
} from '@doodle-nearby/core';
import { utcDayKey } from '@doodle-nearby/core';
import { CONNECTION_TTL_SECONDS, TTL_MARGIN_SECONDS } from './ttl-constants.js';

// ---------- キー ----------

export type ItemKey = { pk: string; sk: string };

const ROOM_PREFIX = 'ROOM#';
const DRAWING_PREFIX = 'DRAWING#';
const CODE_PREFIX = 'CODE#';
const CONN_PREFIX = 'CONN#';
const GEO_PREFIX = 'GEO#';
const SEQ_DIGITS = 10;

/** seq を 10 桁のゼロ埋めにする(sk の辞書順を seq の順にそろえる) */
export function padSeq(seq: number): string {
  if (!Number.isInteger(seq) || seq < 0 || seq >= 10 ** SEQ_DIGITS) {
    throw new RangeError(`seq は 0 以上 ${10 ** SEQ_DIGITS} 未満の整数: ${seq}`);
  }
  return String(seq).padStart(SEQ_DIGITS, '0');
}

export function roomKey(roomId: string): ItemKey {
  return { pk: `${ROOM_PREFIX}${roomId}`, sk: 'META' };
}

export function drawingKey(roomId: string, seq: number): ItemKey {
  return { pk: `${ROOM_PREFIX}${roomId}`, sk: `${DRAWING_PREFIX}${padSeq(seq)}` };
}

export function codeKey(roomCode: string): ItemKey {
  return { pk: `${CODE_PREFIX}${roomCode}`, sk: 'LOCK' };
}

export function connectionKey(connectionId: string): ItemKey {
  return { pk: `${CONN_PREFIX}${connectionId}`, sk: 'STATE' };
}

/** GSI(gsi1pk)の値 */
export function geoPartition(geohash: string): string {
  return `${GEO_PREFIX}${geohash}`;
}

/** 絵の項目を Query するときの sk の接頭辞 */
export const DRAWING_SK_PREFIX = DRAWING_PREFIX;
/** GSI で部屋 / 接続を分けて引くときの gsi1sk の接頭辞 */
export const GSI_ROOM_SK_PREFIX = ROOM_PREFIX;
export const GSI_CONN_SK_PREFIX = CONN_PREFIX;

function stripPrefix(value: string, prefix: string): string {
  if (!value.startsWith(prefix)) throw new Error(`キーの接頭辞が ${prefix} ではない: ${value}`);
  return value.slice(prefix.length);
}

// ---------- TTL(秒) ----------

/** 部屋・絵・予約: ceil(expiresAt / 1000) + TTL_MARGIN_SECONDS */
export function roomTtl(expiresAt: number): number {
  return Math.ceil(expiresAt / 1000) + TTL_MARGIN_SECONDS;
}

/** 接続状態: floor(now / 1000) + CONNECTION_TTL_SECONDS */
export function connectionTtl(now: number): number {
  return Math.floor(now / 1000) + CONNECTION_TTL_SECONDS;
}

// ---------- 識別 ----------

/** identities(String Set)の要素。`color:icon` */
export function identityToken(identity: ParticipantIdentity): string {
  return `${identity.color}:${identity.icon}`;
}

// ---------- 項目の型 ----------

type GsiKeys = { gsi1pk?: string; gsi1sk?: string };

export type ParticipantEntry = { color: string; icon: string; joinedAt: number };

export type RoomItem = ItemKey &
  GsiKeys & {
    roomCode: string;
    geohash?: string;
    createdAt: number;
    expiresAt: number;
    participants: Record<string, ParticipantEntry>;
    /** 参加者が 0 人のときは省略する(DynamoDB の Set は空にできない) */
    identities?: Set<string>;
    nextSeq: number;
    /** claimAiSlot が最後に枠を確保した時刻(ミリ秒)。未確保なら省略 */
    lastAiCallAt?: number;
    /** ゲームの状態(Map。中に version を持つ。playing と finished ではモードも持つ)。古い部屋は省略。段階1の roomMode 属性は書かず、読んでも無視する */
    game?: GameData;
    ttl: number;
  };

export type DrawingItem = ItemKey & {
  drawingId: string;
  seq: number;
  sender: { color: string; icon: string };
  /** imageData か imageKey のどちらか一方だけを持つ */
  imageData?: string;
  imageKey?: string;
  createdAt: number;
  ttl: number;
};

export type CodeLockItem = ItemKey & { roomId: string; expiresAt: number; ttl: number };

export type ConnectionItem = ItemKey &
  GsiKeys & {
    geohash?: string;
    roomId?: string;
    /** 最後に Comment を受理した時刻(ミリ秒)。まだなら省略 */
    lastCommentAt?: number;
    ttl: number;
  };

// ---------- 項目 ↔ 型 ----------

/**
 * Room を項目にする。nextSeq は新しい部屋なら 0。
 * geohash が null なら geohash と GSI キーを省略する。参加者が 0 人なら identities を省略する。
 */
export function roomToItem(room: Room, nextSeq: number): RoomItem {
  const participants = Object.fromEntries(
    room.participants.map((p): [string, ParticipantEntry] => [
      p.connectionId,
      { color: p.identity.color, icon: p.identity.icon, joinedAt: p.joinedAt },
    ]),
  );
  const item: RoomItem = {
    ...roomKey(room.roomId),
    roomCode: room.roomCode,
    createdAt: room.createdAt,
    expiresAt: room.expiresAt,
    participants,
    nextSeq,
    ttl: roomTtl(room.expiresAt),
  };
  if (room.geohash !== null) {
    item.geohash = room.geohash;
    item.gsi1pk = geoPartition(room.geohash);
    item.gsi1sk = `${ROOM_PREFIX}${room.roomId}`;
  }
  if (room.game !== null) item.game = room.game;
  if (room.participants.length > 0) {
    item.identities = new Set(room.participants.map((p) => identityToken(p.identity)));
  }
  return item;
}

/**
 * 項目を Room にする。参加者は participants の Map から作る(identities は読まない)。
 * 並びは joinedAt の昇順、同じ値なら connectionId の昇順。
 */
export function itemToRoom(item: RoomItem): Room {
  const participants: Participant[] = Object.entries(item.participants)
    .map(([connectionId, entry]) => ({
      connectionId,
      identity: { color: entry.color, icon: entry.icon } as ParticipantIdentity,
      joinedAt: entry.joinedAt,
    }))
    .sort((a, b) => a.joinedAt - b.joinedAt || compareStrings(a.connectionId, b.connectionId));
  return {
    roomId: stripPrefix(item.pk, ROOM_PREFIX),
    roomCode: item.roomCode,
    geohash: item.geohash ?? null,
    createdAt: item.createdAt,
    expiresAt: item.expiresAt,
    participants,
    game: item.game ?? null,
  };
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** ttl(秒)は appendDrawing の ALL_NEW で得た部屋の ttl をそのまま渡す */
export function drawingToItem(roomId: string, drawing: StoredDrawing, ttl: number): DrawingItem {
  const item: DrawingItem = {
    ...drawingKey(roomId, drawing.seq),
    drawingId: drawing.drawingId,
    seq: drawing.seq,
    sender: { color: drawing.sender.color, icon: drawing.sender.icon },
    createdAt: drawing.createdAt,
    ttl,
  };
  if (drawing.image.imageData !== null) item.imageData = drawing.image.imageData;
  else item.imageKey = drawing.image.imageKey;
  return item;
}

export function itemToDrawing(item: DrawingItem): StoredDrawing {
  let image: DrawingImage;
  if (item.imageData !== undefined) image = { imageData: item.imageData, imageKey: null };
  else if (item.imageKey !== undefined) image = { imageData: null, imageKey: item.imageKey };
  else throw new Error(`絵の項目に imageData も imageKey もない: ${item.pk} ${item.sk}`);
  return {
    drawingId: item.drawingId,
    seq: item.seq,
    sender: { color: item.sender.color, icon: item.sender.icon } as ParticipantIdentity,
    image,
    createdAt: item.createdAt,
  };
}

/** 部屋番号の予約項目。ttl は部屋と同じ式 */
export function codeLockToItem(room: Room): CodeLockItem {
  return {
    ...codeKey(room.roomCode),
    roomId: room.roomId,
    expiresAt: room.expiresAt,
    ttl: roomTtl(room.expiresAt),
  };
}

/** GSI キーは、geohash があり、かつ roomId がないときだけ付ける(スパース) */
export function connectionToItem(state: ConnectionState, now: number): ConnectionItem {
  const item: ConnectionItem = { ...connectionKey(state.connectionId), ttl: connectionTtl(now) };
  if (state.geohash !== null) item.geohash = state.geohash;
  if (state.roomId !== null) item.roomId = state.roomId;
  if (state.lastCommentAt !== undefined && state.lastCommentAt !== null) {
    item.lastCommentAt = state.lastCommentAt;
  }
  if (state.geohash !== null && state.roomId === null) {
    item.gsi1pk = geoPartition(state.geohash);
    item.gsi1sk = `${CONN_PREFIX}${state.connectionId}`;
  }
  return item;
}

export function itemToConnection(item: ConnectionItem): ConnectionState {
  const state: ConnectionState = {
    connectionId: stripPrefix(item.pk, CONN_PREFIX),
    geohash: item.geohash ?? null,
    roomId: item.roomId ?? null,
  };
  if (item.lastCommentAt !== undefined) state.lastCommentAt = item.lastCommentAt;
  return state;
}

// ---------- UpdateItem の式 ----------
// 属性名はすべて #名前 のプレースホルダーで渡す(ttl などの予約語を避け、接続 ID を式に埋め込まない)。
// ExpressionAttributeNames / Values には、式で使ったものだけを入れる(余分があると DynamoDB が拒否する)。

export type UpdateParts = {
  UpdateExpression: string;
  ConditionExpression: string;
  ExpressionAttributeNames: Record<string, string>;
  ExpressionAttributeValues: Record<
    string,
    string | number | Set<string> | ParticipantEntry | GameData
  >;
};

/**
 * 条件: 部屋がある、まだ参加していない、定員未満、同じ識別がいない。
 * 失敗時の理由は classifyAddParticipantFailure で決める。
 */
export function buildAddParticipantUpdate(
  participant: Participant,
  maxParticipants: number,
): UpdateParts {
  const token = identityToken(participant.identity);
  return {
    UpdateExpression: 'SET #participants.#c = :p ADD #identities :idset',
    ConditionExpression:
      'attribute_exists(#pk) AND attribute_not_exists(#participants.#c)' +
      ' AND size(#participants) < :max AND NOT contains(#identities, :id)',
    ExpressionAttributeNames: {
      '#pk': 'pk',
      '#participants': 'participants',
      '#identities': 'identities',
      '#c': participant.connectionId,
    },
    ExpressionAttributeValues: {
      ':p': {
        color: participant.identity.color,
        icon: participant.identity.icon,
        joinedAt: participant.joinedAt,
      },
      ':idset': new Set([token]),
      ':id': token,
      ':max': maxParticipants,
    },
  };
}

/**
 * 条件: その接続が参加者である。identity は、読み取った項目にある、その接続の識別。
 * 最後の 1 人を外すと、DynamoDB が identities 属性ごと消す。
 */
export function buildRemoveParticipantUpdate(
  connectionId: string,
  identity: ParticipantIdentity,
): UpdateParts {
  return {
    UpdateExpression: 'REMOVE #participants.#c DELETE #identities :idset',
    ConditionExpression: 'attribute_exists(#participants.#c)',
    ExpressionAttributeNames: {
      '#participants': 'participants',
      '#identities': 'identities',
      '#c': connectionId,
    },
    ExpressionAttributeValues: { ':idset': new Set([identityToken(identity)]) },
  };
}

/** nextSeq を 1 加算する。ReturnValues: ALL_NEW で seq と ttl を得る */
export function buildAppendDrawingUpdate(): UpdateParts {
  return {
    UpdateExpression: 'ADD #nextSeq :one',
    ConditionExpression: 'attribute_exists(#pk)',
    ExpressionAttributeNames: { '#pk': 'pk', '#nextSeq': 'nextSeq' },
    ExpressionAttributeValues: { ':one': 1 },
  };
}

/**
 * ゲームの状態の条件付き更新(CAS)。next.version は expectedVersion + 1 であること(呼び出し側が守る)。
 * 条件: 部屋がある、かつ(game.version が expected と等しい、または game がなく expected が -1)。
 * 失敗時の理由は classifyUpdateGameFailure で決める。
 */
export function buildUpdateGameUpdate(expectedVersion: number, next: GameData): UpdateParts {
  return {
    UpdateExpression: 'SET #game = :next',
    ConditionExpression:
      'attribute_exists(#pk) AND (#game.#version = :expected' +
      ' OR (attribute_not_exists(#game) AND :expected = :legacy))',
    ExpressionAttributeNames: { '#pk': 'pk', '#game': 'game', '#version': 'version' },
    ExpressionAttributeValues: { ':next': next, ':expected': expectedVersion, ':legacy': -1 },
  };
}
/** updateGame の条件が失敗したとき、ALL_OLD の項目(なければ undefined)から理由を決める */
export function classifyUpdateGameFailure(oldItem: RoomItem | undefined): 'not_found' | 'conflict' {
  return oldItem === undefined ? 'not_found' : 'conflict';
}
/**
 * addParticipant の条件が失敗したとき、ALL_OLD の項目(なければ undefined)から結果を決める。
 * 順序は MemoryRoomStore と同じ: 項目なし → すでに参加 → 満員 → 識別の重複。
 */
export function classifyAddParticipantFailure(
  oldItem: RoomItem | undefined,
  participant: Participant,
  maxParticipants: number,
): AddParticipantResult {
  if (oldItem === undefined) return { ok: false, reason: 'not_found' };
  if (Object.hasOwn(oldItem.participants, participant.connectionId)) {
    return { ok: true, room: itemToRoom(oldItem), added: false };
  }
  if (Object.keys(oldItem.participants).length >= maxParticipants) {
    return { ok: false, reason: 'full' };
  }
  return { ok: false, reason: 'identity_taken' };
}

// ---------- createRoom / Query / Scan の式(3.3 で追加) ----------

/** GSI の名前(design 1.1) */
export const GSI1_NAME = 'gsi1';

/** 部屋 META の Put の条件。部屋 ID がすでにある場合は失敗する */
export function buildRoomPutCondition(): {
  ConditionExpression: string;
  ExpressionAttributeNames: Record<string, string>;
} {
  return {
    ConditionExpression: 'attribute_not_exists(#pk)',
    ExpressionAttributeNames: { '#pk': 'pk' },
  };
}

/**
 * 空の部屋の削除(deleteRoomIfEmpty)の、部屋 META の Delete の条件: 部屋があり、参加者が0人。
 * 参加者の追加(buildAddParticipantUpdate)は attribute_exists(pk) が条件なので、消したあとの参加は失敗する
 */
export function buildDeleteEmptyRoomCondition(): {
  ConditionExpression: string;
  ExpressionAttributeNames: Record<string, string>;
  ExpressionAttributeValues: Record<string, number>;
} {
  return {
    ConditionExpression: 'attribute_exists(#pk) AND size(#participants) = :zero',
    ExpressionAttributeNames: { '#pk': 'pk', '#participants': 'participants' },
    ExpressionAttributeValues: { ':zero': 0 },
  };
}
/** 空の部屋の削除の、部屋番号の予約の Delete の条件: 予約がない、またはこの部屋の予約(ほかの部屋の予約は消さない) */
export function buildCodeLockDeleteCondition(roomId: string): {
  ConditionExpression: string;
  ExpressionAttributeNames: Record<string, string>;
  ExpressionAttributeValues: Record<string, string>;
} {
  return {
    ConditionExpression: 'attribute_not_exists(#pk) OR #roomId = :roomId',
    ExpressionAttributeNames: { '#pk': 'pk', '#roomId': 'roomId' },
    ExpressionAttributeValues: { ':roomId': roomId },
  };
}
/**
 * 部屋番号の予約の Put の条件。
 * oldRoomId なし: 予約がなければ成功。
 * oldRoomId あり: 予約がない、または、期限切れで roomId が読み取ったときのままなら成功
 * (読み取りのあとに別の作成者が予約を入れ替えたときは失敗する)。
 */
export function buildCodeLockPutCondition(
  now: number,
  oldRoomId?: string,
): {
  ConditionExpression: string;
  ExpressionAttributeNames: Record<string, string>;
  ExpressionAttributeValues?: Record<string, string | number>;
} {
  if (oldRoomId === undefined) {
    return {
      ConditionExpression: 'attribute_not_exists(#pk)',
      ExpressionAttributeNames: { '#pk': 'pk' },
    };
  }
  return {
    ConditionExpression:
      'attribute_not_exists(#pk) OR (#expiresAt <= :now AND #roomId = :oldRoomId)',
    ExpressionAttributeNames: { '#pk': 'pk', '#expiresAt': 'expiresAt', '#roomId': 'roomId' },
    ExpressionAttributeValues: { ':now': now, ':oldRoomId': oldRoomId },
  };
}

export type QueryParts = {
  KeyConditionExpression: string;
  IndexName?: string;
  ExpressionAttributeNames: Record<string, string>;
  ExpressionAttributeValues: Record<string, string>;
};

/** 部屋の絵を、seq の昇順に Query する(ScanIndexForward は既定の昇順) */
export function buildDrawingsQuery(roomId: string): QueryParts {
  return {
    KeyConditionExpression: '#pk = :pk AND begins_with(#sk, :drawing)',
    ExpressionAttributeNames: { '#pk': 'pk', '#sk': 'sk' },
    ExpressionAttributeValues: {
      ':pk': roomKey(roomId).pk,
      ':drawing': DRAWING_SK_PREFIX,
    },
  };
}

/** GSI で、geohash のマスにある部屋だけを Query する(接続は gsi1sk の接頭辞で除く) */
export function buildGeoRoomsQuery(geohash: string): QueryParts {
  return {
    IndexName: GSI1_NAME,
    KeyConditionExpression: '#gpk = :g AND begins_with(#gsk, :room)',
    ExpressionAttributeNames: { '#gpk': 'gsi1pk', '#gsk': 'gsi1sk' },
    ExpressionAttributeValues: { ':g': geoPartition(geohash), ':room': GSI_ROOM_SK_PREFIX },
  };
}

/** GSI で、geohash のマスにいる接続状態だけを Query する(部屋は gsi1sk の接頭辞で除く) */
export function buildGeoSubscribersQuery(geohash: string): QueryParts {
  return {
    IndexName: GSI1_NAME,
    KeyConditionExpression: '#gpk = :g AND begins_with(#gsk, :conn)',
    ExpressionAttributeNames: { '#gpk': 'gsi1pk', '#gsk': 'gsi1sk' },
    ExpressionAttributeValues: { ':g': geoPartition(geohash), ':conn': GSI_CONN_SK_PREFIX },
  };
}
export type ScanParts = {
  FilterExpression: string;
  ProjectionExpression: string;
  ExpressionAttributeNames: Record<string, string>;
  ExpressionAttributeValues: Record<string, string | number>;
};

/** 期限切れでない部屋番号の予約を、pk だけ射影して Scan する */
export function buildActiveCodesScan(now: number): ScanParts {
  return {
    FilterExpression: 'begins_with(#pk, :code) AND #expiresAt > :now',
    ProjectionExpression: '#pk',
    ExpressionAttributeNames: { '#pk': 'pk', '#expiresAt': 'expiresAt' },
    ExpressionAttributeValues: { ':code': CODE_PREFIX, ':now': now },
  };
}

/** CODE#<roomCode> の pk から roomCode を取り出す */
export function codeFromKey(pk: string): string {
  return stripPrefix(pk, CODE_PREFIX);
}

export type Page<T> = { items: T[]; lastKey?: Record<string, unknown> | undefined };

/**
 * Query / Scan のページを、LastEvaluatedKey が返らなくなるまでたどり、全件を連結する。
 * Limit では切らない(1 回の応答は最大 1MB のため)。
 */
export async function collectPages<T>(
  fetchPage: (startKey: Record<string, unknown> | undefined) => Promise<Page<T>>,
): Promise<T[]> {
  const all: T[] = [];
  let startKey: Record<string, unknown> | undefined;
  do {
    const page = await fetchPage(startKey);
    all.push(...page.items);
    startKey = page.lastKey;
  } while (startKey !== undefined);
  return all;
}

// ---------- AI の枠(claimAiSlot) ----------

const AICAP_PREFIX = 'AICAP#';
const MS_PER_DAY = 86_400_000;
/** 日次カウンターの ttl: その UTC 日の終わりから、さらにこの秒数あと(時計のずれと TTL の遅れの余裕) */
export const AI_COUNTER_TTL_MARGIN_SECONDS = 48 * 3600;

/** 日次カウンターの項目のキー。now の UTC 日ごとに 1 項目(システム全体で共通) */
export function aiCounterKey(now: number): ItemKey {
  return { pk: `${AICAP_PREFIX}${utcDayKey(now)}`, sk: 'COUNT' };
}

/** 日次カウンターの ttl(秒): now の UTC 日の終わり(翌日 00:00:00.000)+ 48 時間 */
export function aiCounterTtl(now: number): number {
  const dayStart = Math.floor(now / MS_PER_DAY) * MS_PER_DAY;
  return (dayStart + MS_PER_DAY) / 1000 + AI_COUNTER_TTL_MARGIN_SECONDS;
}

export type ClaimUpdateParts = UpdateParts & { Key: ItemKey };

/**
 * 部屋 META の条件付き更新。条件: 部屋がある、かつ lastAiCallAt が未設定または now - windowMs 以前。
 * 失敗したとき、ALL_OLD の Item があれば room_window、なければ room_not_found。
 */
export function buildClaimAiRoomUpdate(
  roomId: string,
  now: number,
  windowMs: number,
): ClaimUpdateParts {
  return {
    Key: roomKey(roomId),
    UpdateExpression: 'SET #lastAiCallAt = :now',
    ConditionExpression:
      'attribute_exists(#pk) AND (attribute_not_exists(#lastAiCallAt) OR #lastAiCallAt <= :threshold)',
    ExpressionAttributeNames: { '#pk': 'pk', '#lastAiCallAt': 'lastAiCallAt' },
    ExpressionAttributeValues: { ':now': now, ':threshold': now - windowMs },
  };
}

/**
 * 日次カウンターの条件付き更新。項目には count と ttl だけを入れる(部屋・IP・位置は入れない)。
 * 条件: カウンターが未作成または cap 未満。dailyCap が 0 以下なら、未作成でも失敗させる(常に daily_cap)。
 */
export function buildClaimAiCounterUpdate(now: number, dailyCap: number): ClaimUpdateParts {
  return {
    Key: aiCounterKey(now),
    UpdateExpression: 'SET #count = if_not_exists(#count, :zero) + :one, #ttl = :ttl',
    ConditionExpression:
      dailyCap > 0 ? 'attribute_not_exists(#count) OR #count < :cap' : '#count < :cap',
    ExpressionAttributeNames: { '#count': 'count', '#ttl': 'ttl' },
    ExpressionAttributeValues: {
      ':zero': 0,
      ':one': 1,
      ':cap': dailyCap,
      ':ttl': aiCounterTtl(now),
    },
  };
}
