// 接続ごとの状態(ConnectionState)の保存と、一覧の購読者の検索。
// 項目の形・キー・式は dynamo-keys.ts の純関数に任せ、このファイルは DynamoDB の呼び出しだけを持つ。
import {
  DeleteCommand,
  GetCommand,
  PutCommand,
  QueryCommand,
  type DynamoDBDocumentClient,
} from '@aws-sdk/lib-dynamodb';
import type { ConnectionState } from '@doodle-nearby/core';
import {
  buildGeoSubscribersQuery,
  collectPages,
  connectionKey,
  connectionToItem,
  itemToConnection,
  type ConnectionItem,
} from './dynamo-keys.js';

export interface ConnectionStore {
  get(connectionId: string): Promise<ConnectionState | null>;
  /** 項目全体を置き換え、ttl を更新する。GSI キーは geohash あり && roomId なし のときだけ付く */
  put(state: ConnectionState, nowMs: number): Promise<void>;
  /** 項目がなくても成功する */
  delete(connectionId: string): Promise<void>;
  /** 部屋に入っていない、この geohash の接続。GSI は結果整合 */
  listSubscribers(geohash: string): Promise<ConnectionState[]>;
}

export type DynamoDbConnectionStoreOptions = {
  client: DynamoDBDocumentClient;
  tableName: string;
};

export class DynamoDbConnectionStore implements ConnectionStore {
  private readonly client: DynamoDBDocumentClient;
  private readonly tableName: string;

  constructor(options: DynamoDbConnectionStoreOptions) {
    this.client = options.client;
    this.tableName = options.tableName;
  }

  async get(connectionId: string): Promise<ConnectionState | null> {
    const out = await this.client.send(
      new GetCommand({
        TableName: this.tableName,
        Key: connectionKey(connectionId),
        ConsistentRead: true,
      }),
    );
    return out.Item === undefined ? null : itemToConnection(out.Item as ConnectionItem);
  }

  async put(state: ConnectionState, nowMs: number): Promise<void> {
    await this.client.send(
      new PutCommand({ TableName: this.tableName, Item: connectionToItem(state, nowMs) }),
    );
  }

  async delete(connectionId: string): Promise<void> {
    await this.client.send(
      new DeleteCommand({ TableName: this.tableName, Key: connectionKey(connectionId) }),
    );
  }

  async listSubscribers(geohash: string): Promise<ConnectionState[]> {
    const query = buildGeoSubscribersQuery(geohash);
    const items = await collectPages(async (startKey) => {
      const out = await this.client.send(
        new QueryCommand({
          TableName: this.tableName,
          ...query,
          ExclusiveStartKey: startKey,
        }),
      );
      return { items: (out.Items ?? []) as ConnectionItem[], lastKey: out.LastEvaluatedKey };
    });
    return items.map(itemToConnection);
  }
}
