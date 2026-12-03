import {
  PARTICIPANT_COLORS,
  PARTICIPANT_ICONS,
  ROOM_RETENTION_MS,
  type GameData,
  type ConnectionState,
  type Participant,
  type Room,
  type StoredDrawing,
} from '@doodle-nearby/core';
import { marshall } from '@aws-sdk/util-dynamodb';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  aiCounterKey,
  aiCounterTtl,
  AI_COUNTER_TTL_MARGIN_SECONDS,
  buildClaimAiCounterUpdate,
  buildClaimAiRoomUpdate,
  buildAddParticipantUpdate,
  buildUpdateGameUpdate,
  classifyUpdateGameFailure,
  buildActiveCodesScan,
  buildAppendDrawingUpdate,
  buildCodeLockDeleteCondition,
  buildCodeLockPutCondition,
  buildDeleteEmptyRoomCondition,
  buildDrawingsQuery,
  buildGeoRoomsQuery,
  buildGeoSubscribersQuery,
  buildRemoveParticipantUpdate,
  buildRoomPutCondition,
  classifyAddParticipantFailure,
  codeFromKey,
  codeLockToItem,
  collectPages,
  connectionKey,
  connectionToItem,
  type RoomItem,
  connectionTtl,
  drawingKey,
  drawingToItem,
  GSI1_NAME,
  identityToken,
  itemToConnection,
  itemToDrawing,
  itemToRoom,
  padSeq,
  roomKey,
  roomToItem,
  roomTtl,
  type UpdateParts,
} from './dynamo-keys.js';
import { CONNECTION_TTL_SECONDS, TTL_MARGIN_SECONDS } from './ttl-constants.js';

const NUM_RUNS = 200;

// ---------- ジェネレーター ----------

/** 接続 ID は英数字だけ */
const connectionIdArb = fc.stringMatching(/^[A-Za-z0-9]{1,12}$/);
const roomIdArb = fc.uuid();
const geohashArb = fc.option(fc.stringMatching(/^[0-9b-hjkmnp-z]{6}$/), { nil: null });
const identityArb = fc.record({
  color: fc.constantFrom(...PARTICIPANT_COLORS),
  icon: fc.constantFrom(...PARTICIPANT_ICONS),
});
// joinedAt を狭い範囲にして、同じ値(並びの同点)をよく起こす
const participantsArb: fc.Arbitrary<Participant[]> = fc
  .uniqueArray(connectionIdArb, { minLength: 0, maxLength: 8 })
  .chain((ids) =>
    fc
      .tuple(
        fc.uniqueArray(identityArb, {
          minLength: ids.length,
          maxLength: ids.length,
          selector: identityToken,
        }),
        fc.array(fc.integer({ min: 0, max: 5 }), {
          minLength: ids.length,
          maxLength: ids.length,
        }),
      )
      .map(([identities, joinedAts]) =>
        ids.map((connectionId, i) => ({
          connectionId,
          identity: identities[i] as Participant['identity'],
          joinedAt: 1_700_000_000_000 + (joinedAts[i] ?? 0),
        })),
      ),
  );
const gameArb: fc.Arbitrary<GameData> = fc.oneof(
  fc
    .integer({ min: 0, max: 1000 })
    .map((version): GameData => ({ phase: 'lobby', version, involved: [] })),
  fc.integer({ min: 0, max: 1000 }).map((version): GameData => ({
    phase: 'playing',
    version,
    involved: ['red:cat', 'blue:owl'],
    stepStartedAt: 1_700_000_000_000,
    order: ['red:cat', 'blue:owl'],
    mode: 'story',
    prompt: 'A cat goes on an adventure',
    cursor: 1,
    turn: 1,
    left: [],
    panels: ['d1', null],
  })),
);
const roomArb: fc.Arbitrary<Room> = fc
  .record({
    roomId: roomIdArb,
    roomCode: fc.stringMatching(/^[0-9]{4}$/),
    geohash: geohashArb,
    createdAt: fc.integer({ min: 0, max: 4_000_000_000_000 }),
    participants: participantsArb,
    game: fc.option(gameArb, { nil: null }),
  })
  .map(({ createdAt, ...rest }) => ({
    ...rest,
    createdAt,
    expiresAt: createdAt + ROOM_RETENTION_MS,
  }));
const drawingArb: fc.Arbitrary<StoredDrawing> = fc.record({
  drawingId: fc.uuid(),
  seq: fc.integer({ min: 1, max: 1_000_000 }),
  sender: identityArb,
  image: fc.oneof(
    fc.string().map((imageData) => ({ imageData, imageKey: null })),
    fc.string({ minLength: 1 }).map((imageKey) => ({ imageData: null, imageKey })),
  ),
  createdAt: fc.integer({ min: 0, max: 4_000_000_000_000 }),
});
const connectionStateArb: fc.Arbitrary<ConnectionState> = fc.record({
  connectionId: connectionIdArb,
  geohash: geohashArb,
  roomId: fc.option(roomIdArb, { nil: null }),
  lastCommentAt: fc.option(fc.integer({ min: 0, max: 4_000_000_000_000 }), { nil: undefined }),
});

/** 期待値: joinedAt の昇順、同じ値なら connectionId の昇順 */
function sortedParticipants(participants: Participant[]): Participant[] {
  return [...participants].sort(
    (a, b) =>
      a.joinedAt - b.joinedAt ||
      (a.connectionId < b.connectionId ? -1 : a.connectionId > b.connectionId ? 1 : 0),
  );
}

// ---------- Property 1: 項目と値の変換はラウンドトリップする ----------

describe('Property 1: 項目と値の変換はラウンドトリップする', () => {
  it('Room(参加者 0〜8 人、geohash あり / なし)', () => {
    fc.assert(
      fc.property(roomArb, fc.integer({ min: 0, max: 1000 }), (room, nextSeq) => {
        const restored = itemToRoom(roomToItem(room, nextSeq));
        expect(restored).toEqual({ ...room, participants: sortedParticipants(room.participants) });
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('Room の参加者の並びは、入力の順に依らず joinedAt、connectionId の昇順', () => {
    fc.assert(
      fc.property(roomArb, fc.integer(), (room, salt) => {
        const rotated = room.participants.length
          ? [
              ...room.participants.slice(Math.abs(salt) % room.participants.length),
              ...room.participants.slice(0, Math.abs(salt) % room.participants.length),
            ]
          : [];
        const a = itemToRoom(roomToItem(room, 0)).participants;
        const b = itemToRoom(roomToItem({ ...room, participants: rotated }, 0)).participants;
        expect(b).toEqual(a);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('StoredDrawing(imageData / imageKey のどちらか)', () => {
    fc.assert(
      fc.property(
        roomIdArb,
        drawingArb,
        fc.integer({ min: 0, max: 5_000_000_000 }),
        (roomId, drawing, ttl) => {
          const item = drawingToItem(roomId, drawing, ttl);
          expect(itemToDrawing(item)).toEqual(drawing);
          expect(item.ttl).toBe(ttl);
          // imageData と imageKey のどちらか一方だけを持つ
          expect(Number(item.imageData !== undefined) + Number(item.imageKey !== undefined)).toBe(
            1,
          );
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  it('ConnectionState', () => {
    fc.assert(
      fc.property(
        connectionStateArb,
        fc.integer({ min: 0, max: 4_000_000_000_000 }),
        (state, now) => {
          expect(itemToConnection(connectionToItem(state, now))).toEqual(state);
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });
});

// ---------- Property 2: TTL の範囲 ----------

describe('Property 2: TTL の範囲', () => {
  it('部屋・絵・予約: expiresAt/1000 以上、+ TTL_MARGIN_SECONDS + 1 以下', () => {
    fc.assert(
      fc.property(roomArb, (room) => {
        const seconds = room.expiresAt / 1000;
        const ttls = [roomToItem(room, 0).ttl, codeLockToItem(room).ttl, roomTtl(room.expiresAt)];
        for (const ttl of ttls) {
          expect(ttl).toBeGreaterThanOrEqual(seconds);
          expect(ttl).toBeLessThanOrEqual(seconds + TTL_MARGIN_SECONDS + 1);
          expect(Number.isInteger(ttl)).toBe(true);
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('接続状態: now/1000 より大きく、+ CONNECTION_TTL_SECONDS 以下', () => {
    fc.assert(
      fc.property(
        connectionStateArb,
        fc.integer({ min: 0, max: 4_000_000_000_000 }),
        (state, now) => {
          const ttl = connectionToItem(state, now).ttl;
          expect(ttl).toBeGreaterThan(now / 1000);
          expect(ttl).toBeLessThanOrEqual(now / 1000 + CONNECTION_TTL_SECONDS);
          expect(ttl).toBe(connectionTtl(now));
          expect(Number.isInteger(ttl)).toBe(true);
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  it('端数のある expiresAt は切り上げる', () => {
    expect(roomTtl(1_000_001)).toBe(1001 + TTL_MARGIN_SECONDS);
    expect(roomTtl(1_000_000)).toBe(1000 + TTL_MARGIN_SECONDS);
    expect(connectionTtl(1_999)).toBe(1 + CONNECTION_TTL_SECONDS);
  });
});

// ---------- 接続の GSI キー(スパース) ----------

describe('接続状態の GSI キー', () => {
  const now = 1_700_000_000_000;
  const cases: Array<{
    name: string;
    geohash: string | null;
    roomId: string | null;
    gsi: boolean;
  }> = [
    { name: 'geohash あり、roomId なし', geohash: 'xn774c', roomId: null, gsi: true },
    { name: 'geohash あり、roomId あり', geohash: 'xn774c', roomId: 'r1', gsi: false },
    { name: 'geohash なし、roomId なし', geohash: null, roomId: null, gsi: false },
    { name: 'geohash なし、roomId あり', geohash: null, roomId: 'r1', gsi: false },
  ];
  for (const c of cases) {
    it(c.name, () => {
      const item = connectionToItem(
        { connectionId: 'abc', geohash: c.geohash, roomId: c.roomId },
        now,
      );
      if (c.gsi) {
        expect(item.gsi1pk).toBe('GEO#xn774c');
        expect(item.gsi1sk).toBe('CONN#abc');
      } else {
        expect(item).not.toHaveProperty('gsi1pk');
        expect(item).not.toHaveProperty('gsi1sk');
      }
      expect(item.pk).toBe('CONN#abc');
      expect(item.sk).toBe('STATE');
      // null の属性は項目に含めない
      expect(item.geohash === undefined).toBe(c.geohash === null);
      expect(item.roomId === undefined).toBe(c.roomId === null);
      // undefined の属性が残っていれば、既定の marshall が投げる(index.ts は removeUndefinedValues を使わない)
      expect(() => marshall(item)).not.toThrow();
    });
  }
});

// ---------- 項目の形 ----------

describe('部屋の項目', () => {
  const base: Room = {
    roomId: 'room1',
    roomCode: '1234',
    geohash: 'xn774c',
    createdAt: 1000,
    expiresAt: 1000 + ROOM_RETENTION_MS,
    participants: [],
    game: null,
  };

  it('参加者が 0 人なら identities を省略し、participants は空の Map', () => {
    const item = roomToItem(base, 0);
    expect(item).not.toHaveProperty('identities');
    expect(item.participants).toEqual({});
    expect(item.nextSeq).toBe(0);
  });

  it('参加者がいれば identities は color:icon の Set', () => {
    const item = roomToItem(
      {
        ...base,
        participants: [
          { connectionId: 'a', identity: { color: 'red', icon: 'cat' }, joinedAt: 1 },
          { connectionId: 'b', identity: { color: 'blue', icon: 'dog' }, joinedAt: 2 },
        ],
      },
      0,
    );
    expect(item.identities).toEqual(new Set(['red:cat', 'blue:dog']));
  });

  it('geohash があれば GSI キーを付け、位置なしなら geohash と GSI キーを省略する', () => {
    const withGeo = roomToItem(base, 0);
    expect(withGeo.geohash).toBe('xn774c');
    expect(withGeo.gsi1pk).toBe('GEO#xn774c');
    expect(withGeo.gsi1sk).toBe('ROOM#room1');
    const noGeo = roomToItem({ ...base, geohash: null }, 0);
    expect(noGeo).not.toHaveProperty('geohash');
    expect(noGeo).not.toHaveProperty('gsi1pk');
    expect(noGeo).not.toHaveProperty('gsi1sk');
  });

  it('緯度経度・IP・名前の属性を持たない', () => {
    const keys = Object.keys(roomToItem(base, 0));
    for (const forbidden of ['lat', 'lng', 'latitude', 'longitude', 'ip', 'name']) {
      expect(keys).not.toContain(forbidden);
    }
  });

  it('キーは ROOM#<id> / META、予約は CODE#<code> / LOCK', () => {
    expect(roomKey('r')).toEqual({ pk: 'ROOM#r', sk: 'META' });
    expect(codeLockToItem(base)).toMatchObject({ pk: 'CODE#1234', sk: 'LOCK', roomId: 'room1' });
    expect(connectionKey('c')).toEqual({ pk: 'CONN#c', sk: 'STATE' });
  });

  it('同じ joinedAt の参加者は connectionId の昇順', () => {
    const room: Room = {
      ...base,
      participants: [
        { connectionId: 'b', identity: { color: 'red', icon: 'cat' }, joinedAt: 5 },
        { connectionId: 'a', identity: { color: 'blue', icon: 'dog' }, joinedAt: 5 },
        { connectionId: 'c', identity: { color: 'green', icon: 'bear' }, joinedAt: 1 },
      ],
    };
    expect(itemToRoom(roomToItem(room, 0)).participants.map((p) => p.connectionId)).toEqual([
      'c',
      'a',
      'b',
    ]);
  });
});

describe('padSeq と絵のキー', () => {
  it('10 桁のゼロ埋め', () => {
    expect(padSeq(1)).toBe('0000000001');
    expect(padSeq(0)).toBe('0000000000');
    expect(padSeq(9_999_999_999)).toBe('9999999999');
    expect(drawingKey('r', 12)).toEqual({ pk: 'ROOM#r', sk: 'DRAWING#0000000012' });
  });

  it('範囲外・整数でない値は RangeError', () => {
    expect(() => padSeq(-1)).toThrow(RangeError);
    expect(() => padSeq(1.5)).toThrow(RangeError);
    expect(() => padSeq(10_000_000_000)).toThrow(RangeError);
    expect(() => padSeq(Number.NaN)).toThrow(RangeError);
  });

  it('sk の辞書順は seq の順と一致する', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 9_999_999_999 }),
        fc.integer({ min: 0, max: 9_999_999_999 }),
        (a, b) => {
          expect(padSeq(a) < padSeq(b)).toBe(a < b);
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });
});

// ---------- UpdateItem の式 ----------

function usedNames(parts: UpdateParts): string[] {
  const text = `${parts.UpdateExpression} ${parts.ConditionExpression}`;
  return [...new Set(text.match(/#[A-Za-z]\w*/g) ?? [])].sort();
}

function usedValues(parts: UpdateParts): string[] {
  const text = `${parts.UpdateExpression} ${parts.ConditionExpression}`;
  return [...new Set(text.match(/:[A-Za-z]\w*/g) ?? [])].sort();
}

describe('UpdateItem の式', () => {
  const participant: Participant = {
    connectionId: 'abc123',
    identity: { color: 'red', icon: 'cat' },
    joinedAt: 42,
  };

  it('addParticipant: 式と属性名・値が過不足なく対応する', () => {
    const parts = buildAddParticipantUpdate(participant, 8);
    expect(Object.keys(parts.ExpressionAttributeNames).sort()).toEqual(usedNames(parts));
    expect(Object.keys(parts.ExpressionAttributeValues).sort()).toEqual(usedValues(parts));
    expect(parts.ExpressionAttributeNames).toEqual({
      '#pk': 'pk',
      '#participants': 'participants',
      '#identities': 'identities',
      '#c': 'abc123',
    });
    expect(parts.ExpressionAttributeValues).toEqual({
      ':p': { color: 'red', icon: 'cat', joinedAt: 42 },
      ':idset': new Set(['red:cat']),
      ':id': 'red:cat',
      ':max': 8,
    });
  });

  it('removeParticipant: 式と属性名・値が過不足なく対応する', () => {
    const parts = buildRemoveParticipantUpdate('abc123', { color: 'red', icon: 'cat' });
    expect(Object.keys(parts.ExpressionAttributeNames).sort()).toEqual(usedNames(parts));
    expect(Object.keys(parts.ExpressionAttributeValues).sort()).toEqual(usedValues(parts));
    expect(parts.ExpressionAttributeValues).toEqual({ ':idset': new Set(['red:cat']) });
    expect(parts.ConditionExpression).toBe('attribute_exists(#participants.#c)');
  });

  it('appendDrawing: 式と属性名・値が過不足なく対応する', () => {
    const parts = buildAppendDrawingUpdate();
    expect(Object.keys(parts.ExpressionAttributeNames).sort()).toEqual(usedNames(parts));
    expect(Object.keys(parts.ExpressionAttributeValues).sort()).toEqual(usedValues(parts));
    expect(parts.UpdateExpression).toBe('ADD #nextSeq :one');
    expect(parts.ExpressionAttributeValues).toEqual({ ':one': 1 });
  });

  it('接続 ID は式に現れず、#c の値としてだけ渡る', () => {
    fc.assert(
      fc.property(connectionIdArb, (connectionId) => {
        const add = buildAddParticipantUpdate({ ...participant, connectionId }, 8);
        const remove = buildRemoveParticipantUpdate(connectionId, participant.identity);
        for (const parts of [add, remove]) {
          expect(parts.ExpressionAttributeNames['#c']).toBe(connectionId);
          expect(
            Object.values(parts.ExpressionAttributeNames).filter((v) => v === connectionId),
          ).toHaveLength(1);
        }
      }),
      { numRuns: NUM_RUNS },
    );
    // 式の記号を含む接続 ID でも、式の文字列は変わらない
    const odd = buildAddParticipantUpdate({ ...participant, connectionId: 'a.b#c:d =' }, 8);
    const plain = buildAddParticipantUpdate(participant, 8);
    expect(odd.UpdateExpression).toBe(plain.UpdateExpression);
    expect(odd.ConditionExpression).toBe(plain.ConditionExpression);
  });

  it('予約語 ttl を式に直接書かない', () => {
    const all = [
      buildAddParticipantUpdate(participant, 8),
      buildRemoveParticipantUpdate('c', participant.identity),
      buildAppendDrawingUpdate(),
    ];
    for (const parts of all) {
      expect(`${parts.UpdateExpression} ${parts.ConditionExpression}`).not.toMatch(
        /(^|[^#\w])ttl\b/,
      );
    }
  });
});

// ---------- addParticipant の失敗理由 ----------

describe('classifyAddParticipantFailure', () => {
  const joined: Participant = {
    connectionId: 'a',
    identity: { color: 'red', icon: 'cat' },
    joinedAt: 1,
  };
  const room: Room = {
    roomId: 'room1',
    roomCode: '1234',
    geohash: null,
    createdAt: 0,
    expiresAt: ROOM_RETENTION_MS,
    participants: [joined],
    game: null,
  };
  const item = roomToItem(room, 0);

  it('項目がなければ not_found', () => {
    expect(classifyAddParticipantFailure(undefined, joined, 8)).toEqual({
      ok: false,
      reason: 'not_found',
    });
  });

  it('すでに参加していれば、変更なしで成功(added: false)', () => {
    expect(classifyAddParticipantFailure(item, joined, 8)).toEqual({
      ok: true,
      room,
      added: false,
    });
  });

  it('満員なら full', () => {
    const other: Participant = {
      connectionId: 'b',
      identity: { color: 'blue', icon: 'dog' },
      joinedAt: 2,
    };
    expect(classifyAddParticipantFailure(item, other, 1)).toEqual({ ok: false, reason: 'full' });
  });

  it('同じ識別がいれば identity_taken', () => {
    const other: Participant = {
      connectionId: 'b',
      identity: { color: 'red', icon: 'cat' },
      joinedAt: 2,
    };
    expect(classifyAddParticipantFailure(item, other, 8)).toEqual({
      ok: false,
      reason: 'identity_taken',
    });
  });

  it('すでに参加していて満員でも、added: false の成功が先', () => {
    expect(classifyAddParticipantFailure(item, joined, 1)).toMatchObject({
      ok: true,
      added: false,
    });
  });

  it('満員と識別の重複が重なれば full が先(MemoryRoomStore と同じ)', () => {
    const other: Participant = {
      connectionId: 'b',
      identity: { color: 'red', icon: 'cat' },
      joinedAt: 2,
    };
    expect(classifyAddParticipantFailure(item, other, 1)).toEqual({ ok: false, reason: 'full' });
  });
});

// ---------- createRoom / Query / Scan の式、collectPages ----------

function namesIn(text: string): string[] {
  return [...new Set(text.match(/#[A-Za-z]\w*/g) ?? [])].sort();
}

function valuesIn(text: string): string[] {
  return [...new Set(text.match(/:[A-Za-z]\w*/g) ?? [])].sort();
}

describe('createRoom / Query / Scan の式', () => {
  it('部屋 META の Put の条件', () => {
    const parts = buildRoomPutCondition();
    expect(parts.ConditionExpression).toBe('attribute_not_exists(#pk)');
    expect(Object.keys(parts.ExpressionAttributeNames).sort()).toEqual(
      namesIn(parts.ConditionExpression),
    );
  });

  it('空の部屋の削除の条件: 部屋があり、参加者が0人', () => {
    const parts = buildDeleteEmptyRoomCondition();
    expect(parts.ConditionExpression).toBe('attribute_exists(#pk) AND size(#participants) = :zero');
    expect(Object.keys(parts.ExpressionAttributeNames).sort()).toEqual(
      namesIn(parts.ConditionExpression),
    );
    expect(parts.ExpressionAttributeValues).toEqual({ ':zero': 0 });
  });
  it('空の部屋の削除で、予約は、ないか、この部屋のものだけ消す', () => {
    const parts = buildCodeLockDeleteCondition('room1');
    expect(parts.ConditionExpression).toBe('attribute_not_exists(#pk) OR #roomId = :roomId');
    expect(Object.keys(parts.ExpressionAttributeNames).sort()).toEqual(
      namesIn(parts.ConditionExpression),
    );
    expect(parts.ExpressionAttributeValues).toEqual({ ':roomId': 'room1' });
  });
  it('予約の Put の条件: 古い部屋がなければ attribute_not_exists だけ', () => {
    const parts = buildCodeLockPutCondition(1000);
    expect(parts.ConditionExpression).toBe('attribute_not_exists(#pk)');
    expect(parts.ExpressionAttributeNames).toEqual({ '#pk': 'pk' });
    expect(parts.ExpressionAttributeValues).toBeUndefined();
  });

  it('予約の Put の条件: 古い部屋があれば、期限切れで roomId が同じときだけ置き換える', () => {
    const parts = buildCodeLockPutCondition(1000, 'old1');
    expect(parts.ConditionExpression).toBe(
      'attribute_not_exists(#pk) OR (#expiresAt <= :now AND #roomId = :oldRoomId)',
    );
    expect(Object.keys(parts.ExpressionAttributeNames).sort()).toEqual(
      namesIn(parts.ConditionExpression),
    );
    expect(parts.ExpressionAttributeValues).toEqual({ ':now': 1000, ':oldRoomId': 'old1' });
    expect(Object.keys(parts.ExpressionAttributeValues ?? {}).sort()).toEqual(
      valuesIn(parts.ConditionExpression),
    );
  });

  it('絵の Query: pk と DRAWING# の接頭辞', () => {
    const q = buildDrawingsQuery('r1');
    expect(q.IndexName).toBeUndefined();
    expect(q.ExpressionAttributeValues).toEqual({ ':pk': 'ROOM#r1', ':drawing': 'DRAWING#' });
    expect(Object.keys(q.ExpressionAttributeNames).sort()).toEqual(
      namesIn(q.KeyConditionExpression),
    );
    expect(Object.keys(q.ExpressionAttributeValues).sort()).toEqual(
      valuesIn(q.KeyConditionExpression),
    );
  });

  it('GSI の Query: GEO# の geohash と ROOM# の接頭辞(接続は含めない)', () => {
    const q = buildGeoRoomsQuery('xn774c');
    expect(q.IndexName).toBe(GSI1_NAME);
    expect(q.ExpressionAttributeValues).toEqual({ ':g': 'GEO#xn774c', ':room': 'ROOM#' });
    expect(Object.keys(q.ExpressionAttributeNames).sort()).toEqual(
      namesIn(q.KeyConditionExpression),
    );
    expect(Object.keys(q.ExpressionAttributeValues).sort()).toEqual(
      valuesIn(q.KeyConditionExpression),
    );
  });

  it('GSI の Query(購読者): GEO# の geohash と CONN# の接頭辞(部屋は含めない)', () => {
    const q = buildGeoSubscribersQuery('xn774c');
    expect(q.IndexName).toBe(GSI1_NAME);
    expect(q.ExpressionAttributeValues).toEqual({ ':g': 'GEO#xn774c', ':conn': 'CONN#' });
    expect(Object.keys(q.ExpressionAttributeNames).sort()).toEqual(
      namesIn(q.KeyConditionExpression),
    );
    expect(Object.keys(q.ExpressionAttributeValues).sort()).toEqual(
      valuesIn(q.KeyConditionExpression),
    );
  });
  it('予約の Scan: CODE# で、期限切れでないものを pk だけ射影する', () => {
    const s = buildActiveCodesScan(5000);
    const text = `${s.FilterExpression} ${s.ProjectionExpression}`;
    expect(s.ExpressionAttributeValues).toEqual({ ':code': 'CODE#', ':now': 5000 });
    expect(Object.keys(s.ExpressionAttributeNames).sort()).toEqual(namesIn(text));
    expect(Object.keys(s.ExpressionAttributeValues).sort()).toEqual(valuesIn(text));
    expect(s.ProjectionExpression).toBe('#pk');
  });

  it('codeFromKey は CODE# を外す。接頭辞が違えば例外', () => {
    expect(codeFromKey('CODE#1234')).toBe('1234');
    expect(() => codeFromKey('ROOM#1234')).toThrow();
  });
});

describe('collectPages', () => {
  it('LastEvaluatedKey が返らなくなるまでたどり、全ページを連結する', async () => {
    const pages: Record<string, { items: number[]; lastKey?: Record<string, unknown> }> = {
      first: { items: [1, 2], lastKey: { k: 'a' } },
      a: { items: [3], lastKey: { k: 'b' } },
      b: { items: [4, 5] },
    };
    const seen: Array<Record<string, unknown> | undefined> = [];
    const result = await collectPages<number>((startKey) => {
      seen.push(startKey);
      const page = pages[startKey === undefined ? 'first' : String(startKey['k'])];
      if (page === undefined) throw new Error('想定外の startKey');
      return Promise.resolve(page);
    });
    expect(result).toEqual([1, 2, 3, 4, 5]);
    expect(seen).toEqual([undefined, { k: 'a' }, { k: 'b' }]);
  });

  it('1 ページだけなら 1 回しか呼ばない。空でもよい', async () => {
    let calls = 0;
    const result = await collectPages<number>(() => {
      calls += 1;
      return Promise.resolve({ items: [] });
    });
    expect(result).toEqual([]);
    expect(calls).toBe(1);
  });

  it('途中のページが空でも、LastEvaluatedKey があれば続ける', async () => {
    let calls = 0;
    const result = await collectPages<number>(() => {
      calls += 1;
      return Promise.resolve(calls < 3 ? { items: [], lastKey: { k: calls } } : { items: [calls] });
    });
    expect(result).toEqual([3]);
    expect(calls).toBe(3);
  });
});

// ---------- AI の枠(claimAiSlot) ----------

describe('AI の日次カウンター', () => {
  it('キーは AICAP#<UTC 日付> / COUNT。同じ UTC 日なら同じキー', () => {
    expect(aiCounterKey(Date.UTC(2030, 0, 15, 0, 0, 0, 0))).toEqual({
      pk: 'AICAP#2030-01-15',
      sk: 'COUNT',
    });
    expect(aiCounterKey(Date.UTC(2030, 0, 15, 23, 59, 59, 999)).pk).toBe('AICAP#2030-01-15');
    expect(aiCounterKey(Date.UTC(2030, 0, 16, 0, 0, 0, 0)).pk).toBe('AICAP#2030-01-16');
  });

  it('ttl はその UTC 日の終わり + 48 時間(秒)', () => {
    const nextDay = Date.UTC(2030, 0, 16) / 1000;
    expect(aiCounterTtl(Date.UTC(2030, 0, 15, 0, 0, 0, 0))).toBe(nextDay + 48 * 3600);
    expect(aiCounterTtl(Date.UTC(2030, 0, 15, 23, 59, 59, 999))).toBe(nextDay + 48 * 3600);
    expect(aiCounterTtl(Date.UTC(2030, 0, 16, 0, 0, 0, 0))).toBe(nextDay + 24 * 3600 + 48 * 3600);
  });

  it('ttl は now より後で、整数、同じ日なら同じ値(任意の now)', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 4_000_000_000_000 }), (now) => {
        const ttl = aiCounterTtl(now);
        expect(Number.isInteger(ttl)).toBe(true);
        expect(ttl).toBeGreaterThan(now / 1000 + AI_COUNTER_TTL_MARGIN_SECONDS);
        expect(ttl).toBeLessThanOrEqual(now / 1000 + 86_400 + AI_COUNTER_TTL_MARGIN_SECONDS);
        expect(aiCounterKey(now).pk).toBe(
          aiCounterKey(Math.floor(now / 86_400_000) * 86_400_000).pk,
        );
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it('部屋の更新: 式と属性名・値が過不足なく対応し、しきい値は now - windowMs', () => {
    const parts = buildClaimAiRoomUpdate('room1', 100_000, 20_000);
    expect(parts.Key).toEqual({ pk: 'ROOM#room1', sk: 'META' });
    expect(Object.keys(parts.ExpressionAttributeNames).sort()).toEqual(usedNames(parts));
    expect(Object.keys(parts.ExpressionAttributeValues).sort()).toEqual(usedValues(parts));
    expect(parts.ExpressionAttributeValues).toEqual({ ':now': 100_000, ':threshold': 80_000 });
    expect(parts.ConditionExpression).toContain('attribute_exists(#pk)');
  });

  it('カウンターの更新: 式と属性名・値が過不足なく対応する', () => {
    const parts = buildClaimAiCounterUpdate(Date.UTC(2030, 0, 15), 2);
    expect(Object.keys(parts.ExpressionAttributeNames).sort()).toEqual(usedNames(parts));
    expect(Object.keys(parts.ExpressionAttributeValues).sort()).toEqual(usedValues(parts));
    expect(parts.ConditionExpression).toBe('attribute_not_exists(#count) OR #count < :cap');
    expect(parts.ExpressionAttributeValues[':cap']).toBe(2);
    expect(`${parts.UpdateExpression} ${parts.ConditionExpression}`).not.toMatch(
      /(^|[^#:\w])(ttl|count)\b/,
    );
  });

  it('dailyCap が 0 以下なら、カウンターが未作成でも条件が失敗する式になる', () => {
    for (const cap of [0, -1]) {
      const parts = buildClaimAiCounterUpdate(0, cap);
      expect(parts.ConditionExpression).toBe('#count < :cap');
      expect(parts.ConditionExpression).not.toContain('attribute_not_exists');
    }
  });
});

describe('ゲームの状態の項目と式', () => {
  const lobby: GameData = { phase: 'lobby', version: 3, involved: [] };
  const room: Room = {
    roomId: 'room1',
    roomCode: '1234',
    geohash: null,
    createdAt: 0,
    expiresAt: ROOM_RETENTION_MS,
    participants: [],
    game: lobby,
  };

  it('game を game の名前の属性で保存する(roomMode は書かない)', () => {
    const item = roomToItem(room, 0);
    expect(item.game).toEqual(lobby);
    expect(item).not.toHaveProperty('roomMode');
    expect(item).not.toHaveProperty('mode');
  });
  it('playing の game が持つ mode を、game ごと保存して、そのまま読める', () => {
    const playing: GameData = {
      phase: 'playing',
      version: 1,
      involved: ['red:cat'],
      stepStartedAt: 5,
      order: ['red:cat'],
      mode: 'story',
      prompt: 'A cat goes on an adventure',
      cursor: 0,
      turn: 0,
      left: [],
      panels: [null],
    };
    const item = roomToItem({ ...room, game: playing }, 0);
    expect(item.game).toEqual(playing);
    expect(itemToRoom(item).game).toEqual(playing);
  });
  it('段階1の roomMode 属性を持つ項目も読める(roomMode は無視する)', () => {
    const legacy = { ...roomToItem(room, 0), roomMode: 'story' } as RoomItem;
    const read = itemToRoom(legacy);
    expect(read).not.toHaveProperty('roomMode');
    expect(read.game).toEqual(lobby);
  });

  it('game が null なら属性を省略し、読むと null になる(古い部屋)', () => {
    const item = roomToItem({ ...room, game: null }, 0);
    expect(item).not.toHaveProperty('game');
    const legacy: RoomItem = { ...item };
    expect(itemToRoom(legacy)).toMatchObject({ game: null });
  });

  it('接続: lastCommentAt を保存し、なければ省略する', () => {
    const base = { connectionId: 'abc', geohash: null, roomId: 'r1' };
    const withAt = connectionToItem({ ...base, lastCommentAt: 123 }, 0);
    expect(withAt.lastCommentAt).toBe(123);
    expect(itemToConnection(withAt).lastCommentAt).toBe(123);
    for (const state of [base, { ...base, lastCommentAt: null }]) {
      const item = connectionToItem(state, 0);
      expect(item).not.toHaveProperty('lastCommentAt');
      expect(itemToConnection(item).lastCommentAt).toBeUndefined();
    }
  });

  it('buildUpdateGameUpdate: 条件付きの 1 回の SET。名前はプレースホルダー', () => {
    const parts = buildUpdateGameUpdate(3, { ...lobby, version: 4 });
    expect(parts.UpdateExpression).toBe('SET #game = :next');
    expect(parts.ConditionExpression).toBe(
      'attribute_exists(#pk) AND (#game.#version = :expected' +
        ' OR (attribute_not_exists(#game) AND :expected = :legacy))',
    );
    expect(parts.ExpressionAttributeNames).toEqual({
      '#pk': 'pk',
      '#game': 'game',
      '#version': 'version',
    });
    expect(parts.ExpressionAttributeValues).toEqual({
      ':next': { ...lobby, version: 4 },
      ':expected': 3,
      ':legacy': -1,
    });
  });

  it('式で使ったプレースホルダーだけを渡す(余分があると DynamoDB が拒否する)', () => {
    const parts = buildUpdateGameUpdate(0, lobby);
    const expression = parts.UpdateExpression + ' ' + parts.ConditionExpression;
    for (const key of [
      ...Object.keys(parts.ExpressionAttributeNames),
      ...Object.keys(parts.ExpressionAttributeValues),
    ]) {
      expect(expression).toContain(key);
    }
  });

  it('classifyUpdateGameFailure: 項目なしは not_found、あれば conflict', () => {
    expect(classifyUpdateGameFailure(undefined)).toBe('not_found');
    expect(classifyUpdateGameFailure(roomToItem(room, 0))).toBe('conflict');
  });
});
