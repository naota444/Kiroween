// deleteRoomIfEmpty のスタブ試験。AWS は呼ばない(send を差し替えた疑似クライアント)。
// 契約(0人のときだけ消す、番号の再利用)は room-store-contract.ts。ここでは DynamoDB の要求と応答の解釈だけを見る。
import { TransactionCanceledException, type CancellationReason } from '@aws-sdk/client-dynamodb';
import {
  BatchWriteCommand,
  GetCommand,
  QueryCommand,
  TransactWriteCommand,
  type DynamoDBDocumentClient,
} from '@aws-sdk/lib-dynamodb';
import { describe, expect, it } from 'vitest';
import { codeKey, roomKey } from './dynamo-keys.js';
import { DynamoDbRoomStore } from './dynamodb-room-store.js';

const META = {
  ...roomKey('room1'),
  roomCode: '1234',
  geohash: 'xn76ur',
  createdAt: 0,
  expiresAt: 1000,
  participants: {},
  nextSeq: 2,
  ttl: 1,
};

function canceled(...reasons: CancellationReason[]): TransactionCanceledException {
  return new TransactionCanceledException({
    message: 'Transaction cancelled',
    $metadata: {},
    CancellationReasons: reasons,
  });
}

/** transactions: TransactWrite ごとの結果(undefined は成功)。item: GetItem で返す部屋 */
function makeStore(options: {
  item?: Record<string, unknown>;
  transactions?: (Error | undefined)[];
  drawings?: Record<string, unknown>[];
}) {
  const sent: unknown[] = [];
  const waits: number[] = [];
  const outcomes = [...(options.transactions ?? [])];
  const client = {
    send: (command: unknown): Promise<unknown> => {
      sent.push(command);
      if (command instanceof GetCommand) return Promise.resolve({ Item: options.item });
      if (command instanceof TransactWriteCommand) {
        const outcome = outcomes.shift();
        return outcome === undefined ? Promise.resolve({}) : Promise.reject(outcome);
      }
      if (command instanceof QueryCommand)
        return Promise.resolve({ Items: options.drawings ?? [] });
      if (command instanceof BatchWriteCommand) return Promise.resolve({});
      throw new Error('想定外のコマンド');
    },
  } as unknown as DynamoDBDocumentClient;
  const store = new DynamoDbRoomStore({
    client,
    tableName: 'T',
    sleep: (ms) => {
      waits.push(ms);
      return Promise.resolve();
    },
  });
  const of = <T>(type: new (...args: never[]) => T): T[] =>
    sent.filter((c): c is T => c instanceof type);
  return { store, of, waits };
}

describe('DynamoDbRoomStore.deleteRoomIfEmpty(スタブ)', () => {
  it('0人なら、部屋 META と予約を1つのトランザクションで条件付きで消し、絵も消して、消した部屋を返す', async () => {
    const { store, of } = makeStore({
      item: META,
      drawings: [{ pk: 'ROOM#room1', sk: 'DRAWING#0000000001' }],
    });
    expect(await store.deleteRoomIfEmpty('room1')).toEqual({ roomId: 'room1', geohash: 'xn76ur' });
    const [transaction] = of(TransactWriteCommand);
    const items = transaction?.input.TransactItems ?? [];
    expect(items).toHaveLength(2);
    expect(items[0]?.Delete?.Key).toEqual(roomKey('room1'));
    expect(items[0]?.Delete?.ConditionExpression).toBe(
      'attribute_exists(#pk) AND size(#participants) = :zero',
    );
    expect(items[1]?.Delete?.Key).toEqual(codeKey('1234'));
    expect(items[1]?.Delete?.ConditionExpression).toBe(
      'attribute_not_exists(#pk) OR #roomId = :roomId',
    );
    expect(items[1]?.Delete?.ExpressionAttributeValues).toEqual({ ':roomId': 'room1' });
    expect(of(BatchWriteCommand)).toHaveLength(1);
  });

  it('部屋がなければ null で、何も消さない', async () => {
    const { store, of } = makeStore({});
    expect(await store.deleteRoomIfEmpty('room1')).toBeNull();
    expect(of(TransactWriteCommand)).toHaveLength(0);
  });

  it('参加者がいれば null で、何も消さない', async () => {
    const item = {
      ...META,
      participants: { c0: { color: 'red', icon: 'cat', joinedAt: 1 } },
      identities: new Set(['red:cat']),
    };
    const { store, of } = makeStore({ item });
    expect(await store.deleteRoomIfEmpty('room1')).toBeNull();
    expect(of(TransactWriteCommand)).toHaveLength(0);
  });

  it('読み取りのあとでだれかが入った(META の条件の失敗)なら null で、絵を消さない', async () => {
    const { store, of } = makeStore({
      item: META,
      transactions: [canceled({ Code: 'ConditionalCheckFailed' }, { Code: 'None' })],
    });
    expect(await store.deleteRoomIfEmpty('room1')).toBeNull();
    expect(of(QueryCommand)).toHaveLength(0);
  });

  it('予約がほかの部屋のものなら null(消さない)', async () => {
    const { store } = makeStore({
      item: META,
      transactions: [canceled({ Code: 'None' }, { Code: 'ConditionalCheckFailed' })],
    });
    expect(await store.deleteRoomIfEmpty('room1')).toBeNull();
  });

  it('TransactionConflict は待ってやり直し、成功すれば消した部屋を返す', async () => {
    const { store, of, waits } = makeStore({
      item: META,
      transactions: [canceled({ Code: 'TransactionConflict' }, { Code: 'None' }), undefined],
    });
    expect(await store.deleteRoomIfEmpty('room1')).toEqual({ roomId: 'room1', geohash: 'xn76ur' });
    expect(of(TransactWriteCommand)).toHaveLength(2);
    expect(waits).toHaveLength(1);
  });

  it('競合が3回続けば、あきらめて null(TTL に任せる)', async () => {
    const conflict = () => canceled({ Code: 'TransactionConflict' }, { Code: 'None' });
    const { store, of } = makeStore({
      item: META,
      transactions: [conflict(), conflict(), conflict()],
    });
    expect(await store.deleteRoomIfEmpty('room1')).toBeNull();
    expect(of(TransactWriteCommand)).toHaveLength(3);
  });

  it('取り消し以外のエラーはそのまま投げる', async () => {
    const { store } = makeStore({ item: META, transactions: [new Error('network')] });
    await expect(store.deleteRoomIfEmpty('room1')).rejects.toThrow('network');
  });
});
