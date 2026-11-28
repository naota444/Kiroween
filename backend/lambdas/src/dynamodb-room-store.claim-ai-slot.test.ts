// claimAiSlot のスタブ試験。AWS は呼ばない(send を差し替えた疑似クライアント)。
// 契約(原子性・優先順)の検査は room-store-contract.ts。ここでは DynamoDB の応答の解釈だけを見る。
import { TransactionCanceledException, type CancellationReason } from '@aws-sdk/client-dynamodb';
import { TransactWriteCommand, type DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { describe, expect, it } from 'vitest';
import { DynamoDbRoomStore } from './dynamodb-room-store.js';

const NOW = Date.UTC(2030, 0, 15, 12, 0, 0);
const LIMITS = { windowMs: 20_000, dailyCap: 2_000 };

function canceled(...reasons: CancellationReason[]): TransactionCanceledException {
  return new TransactionCanceledException({
    message: 'Transaction cancelled',
    $metadata: {},
    CancellationReasons: reasons,
  });
}

const none: CancellationReason = { Code: 'None' };
const failed = (withItem: boolean): CancellationReason =>
  withItem
    ? { Code: 'ConditionalCheckFailed', Item: { pk: { S: 'x' } } }
    : { Code: 'ConditionalCheckFailed' };
const conflict: CancellationReason = { Code: 'TransactionConflict' };

/** 呼び出しごとに、順に結果(Error なら投げる)を返すスタブ */
function makeStore(outcomes: Array<Error | 'ok'>): {
  store: DynamoDbRoomStore;
  commands: TransactWriteCommand[];
  sleeps: number[];
} {
  const commands: TransactWriteCommand[] = [];
  const sleeps: number[] = [];
  const client = {
    send: (command: unknown): Promise<unknown> => {
      if (!(command instanceof TransactWriteCommand)) throw new Error('想定外のコマンド');
      commands.push(command);
      const outcome = outcomes.shift();
      if (outcome === undefined) throw new Error('結果が足りない');
      return outcome === 'ok' ? Promise.resolve({}) : Promise.reject(outcome);
    },
  } as unknown as DynamoDBDocumentClient;
  const store = new DynamoDbRoomStore({
    client,
    tableName: 'T',
    sleep: (ms) => {
      sleeps.push(ms);
      return Promise.resolve();
    },
    random: () => 0.5,
  });
  return { store, commands, sleeps };
}

describe('DynamoDbRoomStore.claimAiSlot(スタブ)', () => {
  it('成功: 1 回の TransactWriteItems に、部屋とカウンターの 2 つの Update が入る', async () => {
    const { store, commands } = makeStore(['ok']);
    expect(await store.claimAiSlot('room1', NOW, LIMITS)).toEqual({ ok: true });
    expect(commands).toHaveLength(1);
    const items = commands[0]?.input.TransactItems ?? [];
    expect(items).toHaveLength(2);
    const [room, counter] = items;
    expect(room?.Update?.TableName).toBe('T');
    expect(room?.Update?.Key).toEqual({ pk: 'ROOM#room1', sk: 'META' });
    expect(room?.Update?.ReturnValuesOnConditionCheckFailure).toBe('ALL_OLD');
    expect(room?.Update?.ExpressionAttributeValues).toEqual({
      ':now': NOW,
      ':threshold': NOW - LIMITS.windowMs,
    });
    expect(counter?.Update?.TableName).toBe('T');
    expect(counter?.Update?.Key).toEqual({ pk: 'AICAP#2030-01-15', sk: 'COUNT' });
    expect(counter?.Update?.ReturnValuesOnConditionCheckFailure).toBe('ALL_OLD');
  });

  it('ttl は、その UTC 日の終わり + 48 時間(秒)', async () => {
    const { store, commands } = makeStore(['ok']);
    await store.claimAiSlot('room1', NOW, LIMITS);
    const counter = commands[0]?.input.TransactItems?.[1]?.Update;
    expect(counter?.ExpressionAttributeValues?.[':ttl']).toBe(
      Date.UTC(2030, 0, 16) / 1000 + 48 * 3600,
    );
    expect(counter?.ExpressionAttributeValues?.[':cap']).toBe(2_000);
  });

  it('理由の振り分け: 部屋が失敗で Item なし → room_not_found', async () => {
    const { store, commands } = makeStore([canceled(failed(false), none)]);
    expect(await store.claimAiSlot('room1', NOW, LIMITS)).toEqual({
      ok: false,
      reason: 'room_not_found',
    });
    expect(commands).toHaveLength(1);
  });

  it('理由の振り分け: 部屋が失敗で Item あり → room_window(カウンターも失敗でも)', async () => {
    for (const counter of [none, failed(true)]) {
      const { store } = makeStore([canceled(failed(true), counter)]);
      expect(await store.claimAiSlot('room1', NOW, LIMITS)).toEqual({
        ok: false,
        reason: 'room_window',
      });
    }
  });

  it('理由の振り分け: カウンターだけが失敗 → daily_cap', async () => {
    const { store } = makeStore([canceled(none, failed(false))]);
    expect(await store.claimAiSlot('room1', NOW, LIMITS)).toEqual({
      ok: false,
      reason: 'daily_cap',
    });
  });

  it('TransactionConflict は 10〜50ms の待ちで再試行し、2 回目の再試行で成功すれば ok', async () => {
    const { store, commands, sleeps } = makeStore([
      canceled(conflict, none),
      canceled(none, conflict),
      'ok',
    ]);
    expect(await store.claimAiSlot('room1', NOW, LIMITS)).toEqual({ ok: true });
    expect(commands).toHaveLength(3);
    expect(sleeps).toHaveLength(2);
    for (const ms of sleeps) {
      expect(ms).toBeGreaterThanOrEqual(10);
      expect(ms).toBeLessThanOrEqual(50);
    }
  });

  it('TransactionConflict が続くと、最大 2 回の再試行(合計 3 回)のあと contention', async () => {
    const { store, commands, sleeps } = makeStore([
      canceled(conflict, conflict),
      canceled(conflict, conflict),
      canceled(conflict, conflict),
      'ok', // 呼ばれてはいけない
    ]);
    expect(await store.claimAiSlot('room1', NOW, LIMITS)).toEqual({
      ok: false,
      reason: 'contention',
    });
    expect(commands).toHaveLength(3);
    expect(sleeps).toHaveLength(2);
  });

  it('待ち時間の範囲の端: random が 0 なら 10ms、1 に近ければ 50ms', async () => {
    for (const [random, expected] of [
      [0, 10],
      [0.999999, 50],
    ] as const) {
      const sleeps: number[] = [];
      const outcomes: Array<Error | 'ok'> = [canceled(conflict, none), 'ok'];
      const client = {
        send: () => {
          const outcome = outcomes.shift();
          return outcome === 'ok' ? Promise.resolve({}) : Promise.reject(outcome);
        },
      } as unknown as DynamoDBDocumentClient;
      const store = new DynamoDbRoomStore({
        client,
        tableName: 'T',
        sleep: (ms) => {
          sleeps.push(ms);
          return Promise.resolve();
        },
        random: () => random,
      });
      await store.claimAiSlot('room1', NOW, LIMITS);
      expect(sleeps).toEqual([expected]);
    }
  });

  it('それ以外の例外と想定外の理由は、投げ直す', async () => {
    const boom = new Error('boom');
    await expect(makeStore([boom]).store.claimAiSlot('room1', NOW, LIMITS)).rejects.toBe(boom);
    const throttled = canceled({ Code: 'ThrottlingError' }, none);
    await expect(makeStore([throttled]).store.claimAiSlot('room1', NOW, LIMITS)).rejects.toBe(
      throttled,
    );
  });
});
