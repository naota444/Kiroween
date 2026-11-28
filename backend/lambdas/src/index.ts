// Lambda の入口。実物(DynamoDB・API Gateway 管理 API)を組み立てて handler を公開する。
// 環境変数は TABLE_NAME だけ。Region は Lambda の実行環境から取る。
import {
  ApiGatewayManagementApiClient,
  PostToConnectionCommand,
} from '@aws-sdk/client-apigatewaymanagementapi';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { orderRoomSummaries, systemClock } from '@doodle-nearby/core';
import { DynamoDbConnectionStore } from './connection-store.js';
import { DynamoDbRoomStore } from './dynamodb-room-store.js';
import { createWsHandler } from './handler.js';
import type { ConnectionSender } from './ports.js';

const tableName = process.env['TABLE_NAME'];
if (tableName === undefined || tableName === '') {
  throw new Error('TABLE_NAME environment variable is required');
}

const client = DynamoDBDocumentClient.from(new DynamoDBClient({}), {
  marshallOptions: { removeUndefinedValues: true },
});
const store = new DynamoDbRoomStore({ client, tableName });
const connections = new DynamoDbConnectionStore({ client, tableName });

// 宛先(endpoint)ごとのクライアントを、ウォームな実行環境の間は使い回す
const apiClients = new Map<string, ApiGatewayManagementApiClient>();

const sender: ConnectionSender = (endpoint) => {
  let api = apiClients.get(endpoint);
  if (api === undefined) {
    api = new ApiGatewayManagementApiClient({ endpoint });
    apiClients.set(endpoint, api);
  }
  const target = api;
  return {
    async post(connectionId, data): Promise<void> {
      // 切れた接続は GoneException(410)で失敗する。ports.ts が name / 410 で判定する
      await target.send(new PostToConnectionCommand({ ConnectionId: connectionId, Data: data }));
    },
  };
};

export const handler = createWsHandler({
  store,
  connections,
  sender,
  orderRooms: orderRoomSummaries,
  clock: systemClock,
  log: (line) => console.log(line),
});
