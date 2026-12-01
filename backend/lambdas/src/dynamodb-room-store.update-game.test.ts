// updateGame のスタブ試験。AWS は呼ばない(send を差し替えた疑似クライアント)。
// 契約(原子性・Version の規則)は room-store-contract.ts。ここでは DynamoDB の応答の解釈だけを見る。
import { ConditionalCheckFailedException } from '@aws-sdk/client-dynamodb';
import { UpdateCommand, type DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import type { GameData } from '@doodle-nearby/core';
import { describe, expect, it } from 'vitest';
import { roomKey } from './dynamo-keys.js';
import { DynamoDbRoomStore } from './dynamodb-room-store.js';

const lobby = (version: number): GameData => ({ phase: 'lobby', version, involved: [] });

function makeStore(outcome: unknown): { store: DynamoDbRoomStore; commands: UpdateCommand[] } {
  const commands: UpdateCommand[] = [];
  const client = {
    send: (command: unknown): Promise<unknown> => {
      if (!(command instanceof UpdateCommand)) throw new Error('想定外のコマンド');
      commands.push(command);
      return outcome instanceof Error ? Promise.reject(outcome) : Promise.resolve(outcome);
    },
  } as unknown as DynamoDBDocumentClient;
  return { store: new DynamoDbRoomStore({ client, tableName: 'T' }), commands };
}

const conditionFailed = (item?: Record<string, unknown>): ConditionalCheckFailedException =>
  new ConditionalCheckFailedException({
    message: 'The conditional request failed',
    $metadata: {},
    ...(item === undefined ? {} : { Item: item as never }),
  });

describe('DynamoDbRoomStore.updateGame(スタブ)', () => {
  it('成功: 1 回の UpdateItem を条件付きで送り、更新後の部屋を返す', async () => {
    const attributes = {
      ...roomKey('room1'),
      roomCode: '1234',
      createdAt: 0,
      expiresAt: 1000,
      participants: {},
      nextSeq: 0,
      ttl: 1,
      roomMode: 'story',
      game: lobby(1),
    };
    const { store, commands } = makeStore({ Attributes: attributes });
    const result = await store.updateGame('room1', 0, lobby(1));
    expect(result.ok && result.room.game).toEqual(lobby(1));
    expect(result.ok && result.room.roomMode).toBe('story');
    expect(commands).toHaveLength(1);
    const input = commands[0]?.input;
    expect(input?.TableName).toBe('T');
    expect(input?.Key).toEqual(roomKey('room1'));
    expect(input?.ReturnValues).toBe('ALL_NEW');
    expect(input?.ReturnValuesOnConditionCheckFailure).toBe('ALL_OLD');
    expect(input?.ExpressionAttributeValues).toMatchObject({ ':expected': 0, ':legacy': -1 });
  });

  it('条件の失敗で項目がなければ not_found', async () => {
    const { store } = makeStore(conditionFailed());
    expect(await store.updateGame('room1', 0, lobby(1))).toEqual({
      ok: false,
      reason: 'not_found',
    });
  });

  it('条件の失敗で項目があれば conflict', async () => {
    const { store } = makeStore(conditionFailed({ pk: { S: 'ROOM#room1' }, sk: { S: 'META' } }));
    expect(await store.updateGame('room1', 0, lobby(1))).toEqual({
      ok: false,
      reason: 'conflict',
    });
  });

  it('条件の失敗以外のエラーはそのまま投げる', async () => {
    const { store } = makeStore(new Error('network'));
    await expect(store.updateGame('room1', 0, lobby(1))).rejects.toThrow('network');
  });
});
