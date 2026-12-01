// 実際の DynamoDB に対する統合テスト(opt-in)。
// RUN_AWS_INTEGRATION=1 のときだけ、一時テーブルを作って実行し、終わったら必ず削除する。
// 実行: $env:RUN_AWS_INTEGRATION='1'; $env:AWS_REGION='ap-southeast-2'
//       npx vitest run --project lambdas backend/lambdas/src/dynamodb-room-store.integration.test.ts
import { randomUUID } from 'node:crypto';
import {
  CreateTableCommand,
  DeleteTableCommand,
  DescribeTableCommand,
  DynamoDBClient,
  ListTablesCommand,
  ResourceNotFoundException,
  UpdateTimeToLiveCommand,
  waitUntilTableExists,
  waitUntilTableNotExists,
} from '@aws-sdk/client-dynamodb';
import {
  BatchWriteCommand,
  DynamoDBDocumentClient,
  QueryCommand,
  ScanCommand,
} from '@aws-sdk/lib-dynamodb';
import {
  PARTICIPANT_COLORS,
  PARTICIPANT_ICONS,
  ROOM_RETENTION_MS,
  type NewDrawing,
  type Participant,
  type ParticipantIdentity,
  type Room,
} from '@doodle-nearby/core';
import { runRoomStoreContract } from '@doodle-nearby/core/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DynamoDbConnectionStore } from './connection-store.js';
import { collectPages } from './dynamo-keys.js';
import { DynamoDbRoomStore } from './dynamodb-room-store.js';

// 契約テストの model equivalence(100 回)は、実際の DynamoDB では数分かかる。このファイルだけ待ち時間を延ばす
vi.setConfig({ testTimeout: 20 * 60_000, hookTimeout: 3 * 60_000 });

const enabled = process.env.RUN_AWS_INTEGRATION === '1';
const TABLE_PREFIX = 'doodle-nearby-it-';
const GSI_NAME = 'gsi1';
const GSI_WAIT_MS = 10_000;
const GSI_POLL_MS = 200;
const CONFLICT_ROUNDS = 5;

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** 条件が成り立つまで繰り返す(GSI は結果整合)。時間切れなら最後のエラーで失敗する */
async function eventually(
  check: () => Promise<void>,
  timeoutMs = GSI_WAIT_MS,
  intervalMs = GSI_POLL_MS,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      await check();
      return;
    } catch (error) {
      if (Date.now() >= deadline) throw error;
      await sleep(intervalMs);
    }
  }
}

describe.skipIf(!enabled)('DynamoDB integration (temporary table)', () => {
  let raw: DynamoDBClient | undefined;
  let doc: DynamoDBDocumentClient | undefined;
  let tableName: string | undefined;

  const table = (): string => {
    if (tableName === undefined) throw new Error('テーブルがまだない');
    return tableName;
  };
  const client = (): DynamoDBDocumentClient => {
    if (doc === undefined) throw new Error('クライアントがまだない');
    return doc;
  };

  // ---------- 一時テーブル ----------

  beforeAll(async () => {
    const region = process.env.AWS_REGION;
    if (!region) throw new Error('AWS_REGION を設定してください(例: ap-southeast-2)');
    raw = new DynamoDBClient({ region });
    doc = DynamoDBDocumentClient.from(raw);

    // 前回の残りがあれば警告する(他人のテーブルの可能性があるので、消さない)
    const listed = await raw.send(new ListTablesCommand({}));
    const leftovers = (listed.TableNames ?? []).filter((name) => name.startsWith(TABLE_PREFIX));
    if (leftovers.length > 0) {
      console.warn(
        `[integration] ${TABLE_PREFIX} で始まるテーブルが残っている: ${leftovers.join(', ')}`,
      );
    }

    // 作成の呼び出しより前に名前を持つ。afterAll は、途中で失敗しても必ず削除を試みる
    tableName = `${TABLE_PREFIX}${randomUUID().slice(0, 8)}`;
    console.log(`[integration] 一時テーブル: ${tableName}(接頭辞 ${TABLE_PREFIX})`);

    await raw.send(
      new CreateTableCommand({
        TableName: tableName,
        BillingMode: 'PAY_PER_REQUEST',
        AttributeDefinitions: [
          { AttributeName: 'pk', AttributeType: 'S' },
          { AttributeName: 'sk', AttributeType: 'S' },
          { AttributeName: 'gsi1pk', AttributeType: 'S' },
          { AttributeName: 'gsi1sk', AttributeType: 'S' },
        ],
        KeySchema: [
          { AttributeName: 'pk', KeyType: 'HASH' },
          { AttributeName: 'sk', KeyType: 'RANGE' },
        ],
        GlobalSecondaryIndexes: [
          {
            IndexName: GSI_NAME,
            KeySchema: [
              { AttributeName: 'gsi1pk', KeyType: 'HASH' },
              { AttributeName: 'gsi1sk', KeyType: 'RANGE' },
            ],
            Projection: { ProjectionType: 'ALL' },
          },
        ],
        Tags: [{ Key: 'purpose', Value: 'doodle-nearby-integration-test' }],
      }),
    );
    await waitUntilTableExists({ client: raw, maxWaitTime: 120 }, { TableName: tableName });
    await eventually(
      async () => {
        const out = await raw?.send(new DescribeTableCommand({ TableName: tableName }));
        const indexes = out?.Table?.GlobalSecondaryIndexes ?? [];
        if (indexes.length === 0 || !indexes.every((index) => index.IndexStatus === 'ACTIVE')) {
          throw new Error('GSI がまだ ACTIVE ではない');
        }
      },
      60_000,
      1000,
    );
    await raw.send(
      new UpdateTimeToLiveCommand({
        TableName: tableName,
        TimeToLiveSpecification: { AttributeName: 'ttl', Enabled: true },
      }),
    );
  });

  afterAll(async () => {
    if (raw === undefined || tableName === undefined) return;
    try {
      await raw.send(new DeleteTableCommand({ TableName: tableName }));
      await waitUntilTableNotExists({ client: raw, maxWaitTime: 120 }, { TableName: tableName });
      console.log(`[integration] 一時テーブルを削除した: ${tableName}`);
    } catch (error) {
      if (error instanceof ResourceNotFoundException) return; // すでにない
      console.error(`[integration] 一時テーブルの削除に失敗した。手動で削除すること: ${tableName}`);
      throw error;
    } finally {
      raw.destroy();
    }
  });

  // ---------- 後始末(全項目を消し、GSI が空になるまで待つ) ----------

  async function clearTable(): Promise<void> {
    const keys = await collectPages(async (startKey) => {
      const out = await client().send(
        new ScanCommand({
          TableName: table(),
          ProjectionExpression: '#pk, #sk',
          ExpressionAttributeNames: { '#pk': 'pk', '#sk': 'sk' },
          ConsistentRead: true,
          ExclusiveStartKey: startKey,
        }),
      );
      return {
        items: (out.Items ?? []) as Array<{ pk: string; sk: string }>,
        lastKey: out.LastEvaluatedKey,
      };
    });
    for (let i = 0; i < keys.length; i += 25) {
      let pending = keys
        .slice(i, i + 25)
        .map((key) => ({ DeleteRequest: { Key: { pk: key.pk, sk: key.sk } } }));
      for (let attempt = 0; pending.length > 0; attempt += 1) {
        if (attempt > 5) throw new Error('テーブルの後始末が完了しなかった');
        if (attempt > 0) await sleep(100 * 2 ** attempt);
        const out = await client().send(
          new BatchWriteCommand({ RequestItems: { [table()]: pending } }),
        );
        pending = (out.UnprocessedItems?.[table()] ?? []) as typeof pending;
      }
    }
    // 本体の削除は GSI に遅れて届く。前のテストの項目が一覧に残らないよう、GSI が空になるまで待つ
    await eventually(async () => {
      const left = await collectPages(async (startKey) => {
        const out = await client().send(
          new ScanCommand({
            TableName: table(),
            IndexName: GSI_NAME,
            ProjectionExpression: '#pk',
            ExpressionAttributeNames: { '#pk': 'pk' },
            ExclusiveStartKey: startKey,
          }),
        );
        return { items: out.Items ?? [], lastKey: out.LastEvaluatedKey };
      });
      if (left.length > 0) throw new Error(`GSI にまだ ${left.length} 件ある`);
    });
  }

  /** Query の呼び出し回数を数えるクライアント(ページをたどったことの証明用) */
  function countingClient(): { client: DynamoDBDocumentClient; queries: () => number } {
    let count = 0;
    const send = client().send.bind(client()) as (
      command: unknown,
      ...rest: unknown[]
    ) => Promise<unknown>;
    const wrapped = Object.create(client()) as DynamoDBDocumentClient;
    Object.defineProperty(wrapped, 'send', {
      value: (command: unknown, ...rest: unknown[]) => {
        if (command instanceof QueryCommand) count += 1;
        return send(command, ...rest);
      },
    });
    return { client: wrapped, queries: () => count };
  }

  // ---------- 契約テスト(S 側のスイート) ----------

  runRoomStoreContract(
    'DynamoDbRoomStore',
    async () => {
      await clearTable();
      return new DynamoDbRoomStore({ client: client(), tableName: table() });
    },
    { deletesImmediately: false },
  );

  // ---------- 追加のケース ----------

  const identityAt = (n: number): ParticipantIdentity => ({
    color: PARTICIPANT_COLORS[n % PARTICIPANT_COLORS.length] as ParticipantIdentity['color'],
    icon: PARTICIPANT_ICONS[
      Math.floor(n / PARTICIPANT_COLORS.length) % PARTICIPANT_ICONS.length
    ] as ParticipantIdentity['icon'],
  });
  const person = (n: number, identity = identityAt(n)): Participant => ({
    connectionId: `c${n}`,
    identity,
    joinedAt: n,
  });
  const newRoom = (roomId: string, roomCode: string, now: number): Room => ({
    roomId,
    roomCode,
    geohash: 'xn76ur',
    createdAt: now,
    expiresAt: now + ROOM_RETENTION_MS, // TTL を有効にしたテーブルで、実際の時刻から 3 時間後
    participants: [],
    roomMode: null,
    game: null,
  });
  /** 30,000 文字で、n ごとに内容が違う */
  const imageFor = (n: number): string =>
    String.fromCharCode(65 + (n % 26)).repeat(30_000 - 4) + String(n).padStart(4, '0');
  const bigDrawing = (n: number): NewDrawing => ({
    drawingId: `d${n}`,
    sender: { color: 'red', icon: 'cat' },
    image: { imageData: imageFor(n), imageKey: null },
    createdAt: n,
  });

  describe('大きい絵(1 回の Query の上限 1MB を超える)', () => {
    it('50 枚 × 30,000 文字を全ページたどって返し、51 枚目で seq 1 が消える', async () => {
      await clearTable();
      const counting = countingClient();
      const store = new DynamoDbRoomStore({ client: counting.client, tableName: table() });
      const now = Date.now();
      expect(await store.createRoom(newRoom('big1', '4321', now), now)).toEqual({ ok: true });
      for (let n = 1; n <= 50; n += 1) {
        const result = await store.appendDrawing('big1', bigDrawing(n), 50);
        expect(result.ok && result.drawing.seq).toBe(n);
      }

      const before = counting.queries();
      const drawings = await store.listDrawings('big1');
      const queryCalls = counting.queries() - before;
      expect(drawings.map((d) => d.seq)).toEqual(Array.from({ length: 50 }, (_, i) => i + 1));
      for (const d of drawings)
        expect(d.image).toEqual({ imageData: imageFor(d.seq), imageKey: null });
      // 合計約 1.5MB は 1 回の Query(最大 1MB)に収まらない。2 回以上たどったことを確かめる
      expect(queryCalls).toBeGreaterThanOrEqual(2);

      const next = await store.appendDrawing('big1', bigDrawing(51), 50);
      expect(next.ok && next.drawing.seq).toBe(51);
      const after = await store.listDrawings('big1');
      expect(after.map((d) => d.seq)).toEqual(Array.from({ length: 50 }, (_, i) => i + 2));
      expect(after.some((d) => d.seq === 1)).toBe(false);
    });
  });

  describe('同時実行の競合(成功がちょうど 1 回)', () => {
    const makeStore = async (): Promise<DynamoDbRoomStore> => {
      await clearTable();
      return new DynamoDbRoomStore({ client: client(), tableName: table() });
    };

    it('最後の 1 席に同時に 2 人: 1 人が入り、もう 1 人は full', async () => {
      const store = await makeStore();
      const now = Date.now();
      for (let round = 0; round < CONFLICT_ROUNDS; round += 1) {
        const roomId = `seat${round}`;
        await store.createRoom(newRoom(roomId, String(1000 + round), now), now);
        expect((await store.addParticipant(roomId, person(0), 2)).ok).toBe(true);
        const results = await Promise.all([
          store.addParticipant(roomId, person(1), 2),
          store.addParticipant(roomId, person(2), 2),
        ]);
        expect(results.filter((r) => r.ok)).toHaveLength(1);
        expect(results.filter((r) => !r.ok)).toEqual([{ ok: false, reason: 'full' }]);
        expect((await store.getRoomById(roomId))?.participants).toHaveLength(2);
      }
    });

    it('同じ識別で同時に 2 人: 1 人が入り、もう 1 人は identity_taken', async () => {
      const store = await makeStore();
      const now = Date.now();
      for (let round = 0; round < CONFLICT_ROUNDS; round += 1) {
        const roomId = `ident${round}`;
        await store.createRoom(newRoom(roomId, String(1100 + round), now), now);
        const same = identityAt(round);
        const results = await Promise.all([
          store.addParticipant(roomId, { connectionId: 'a', identity: same, joinedAt: 1 }, 8),
          store.addParticipant(roomId, { connectionId: 'b', identity: same, joinedAt: 2 }, 8),
        ]);
        expect(results.filter((r) => r.ok)).toHaveLength(1);
        expect(results.filter((r) => !r.ok)).toEqual([{ ok: false, reason: 'identity_taken' }]);
        expect((await store.getRoomById(roomId))?.participants).toHaveLength(1);
      }
    });

    it('同じ roomCode で同時に createRoom: 1 つが成功し、もう 1 つは code_taken', async () => {
      const store = await makeStore();
      const now = Date.now();
      for (let round = 0; round < CONFLICT_ROUNDS; round += 1) {
        const code = String(2000 + round);
        const results = await Promise.all([
          store.createRoom(newRoom(`ra${round}`, code, now), now),
          store.createRoom(newRoom(`rb${round}`, code, now), now),
        ]);
        expect(results.filter((r) => r.ok)).toHaveLength(1);
        expect(results.filter((r) => !r.ok)).toEqual([{ ok: false, reason: 'code_taken' }]);
        const winner = results[0]?.ok ? `ra${round}` : `rb${round}`;
        expect((await store.getRoomByCode(code))?.roomId).toBe(winner);
        // 負けた部屋は作られていない
        const loser = winner === `ra${round}` ? `rb${round}` : `ra${round}`;
        expect(await store.getRoomById(loser)).toBeNull();
      }
    });
  });

  // ---------- ConnectionStore(最小限) ----------

  describe('DynamoDbConnectionStore', () => {
    const geohash = 'xn76ur';

    it('put → get → delete', async () => {
      await clearTable();
      const store = new DynamoDbConnectionStore({ client: client(), tableName: table() });
      const now = Date.now();
      const state = { connectionId: 'x1', geohash, roomId: null };
      await store.put(state, now);
      expect(await store.get('x1')).toEqual(state);
      const inRoom = { ...state, roomId: 'r1' };
      await store.put(inRoom, now);
      expect(await store.get('x1')).toEqual(inRoom);
      await store.delete('x1');
      expect(await store.get('x1')).toBeNull();
      await expect(store.delete('x1')).resolves.toBeUndefined();
    });

    it('listSubscribers: roomId を入れると消え、外すと戻る。geohash なしは出ない', async () => {
      await clearTable();
      const store = new DynamoDbConnectionStore({ client: client(), tableName: table() });
      const now = Date.now();
      const noGeo = { connectionId: 'bNoGeo', geohash: null, roomId: null };
      const sub = { connectionId: 'aSub', geohash, roomId: null };
      const ids = async (cell: string): Promise<string[]> =>
        (await store.listSubscribers(cell)).map((s) => s.connectionId).sort();

      await store.put(noGeo, now);
      await store.put(sub, now);
      await eventually(async () => expect(await ids(geohash)).toEqual(['aSub']));
      expect(await store.listSubscribers(geohash)).toEqual([sub]);
      expect(await ids('xn76uq')).toEqual([]); // 別のマス
      expect(await store.get('bNoGeo')).toEqual(noGeo); // geohash なしは、読めるが一覧には出ない

      await store.put({ ...sub, roomId: 'r1' }, now);
      await eventually(async () => expect(await ids(geohash)).toEqual([]));

      await store.put(sub, now);
      await eventually(async () => expect(await ids(geohash)).toEqual(['aSub']));
    });
  });
});
