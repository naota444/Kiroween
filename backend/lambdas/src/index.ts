// Lambda の入口。実物(DynamoDB・API Gateway 管理 API)を組み立てて handler を公開する。
// 環境変数: TABLE_NAME(必須)。AI_MODE、AI_MODEL_ID、AI_DAILY_CAP(AI 司会者。省略できる)。
// AI_MODE が bedrock でなければ、AI 司会者は固定の仮コメント(Bedrock は呼ばない)。Region は Lambda の実行環境から取る。
import {
  ApiGatewayManagementApiClient,
  PostToConnectionCommand,
} from '@aws-sdk/client-apigatewaymanagementapi';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import {
  AI_CALL_WINDOW_MS,
  orderRoomSummaries,
  parseAiDailyCap,
  systemClock,
} from '@doodle-nearby/core';
import { BOT_DRAWINGS } from '@doodle-nearby/core/bot-drawings';
import { createBedrockClient } from './ai/create-bedrock-client.js';
import type { BedrockClientLike } from './ai/bedrock-ai-host.js';
import { selectAiHost } from './ai/select-ai-host.js';
import { selectAiJudge } from './ai/select-ai-judge.js';
import { selectAiWordReader } from './ai/select-ai-word-reader.js';
import { DynamoDbConnectionStore } from './connection-store.js';
import { DynamoDbRoomStore } from './dynamodb-room-store.js';
import { createWsHandler } from './handler.js';
import type { ConnectionSender } from './ports.js';

const tableName = process.env['TABLE_NAME'];
if (tableName === undefined || tableName === '') {
  throw new Error('TABLE_NAME environment variable is required');
}

const client = DynamoDBDocumentClient.from(new DynamoDBClient({}));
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

const log = (line: string): void => console.log(line);
// AI 司会者は、モジュールのスコープで1回だけ作る(ウォームな実行環境の間は使い回す)。
// AI_MODE が bedrock のときだけ Bedrock のクライアントを作る。未設定・不正な値は MockAiHost
// AI 審査員(描いて投票の同点)も、同じ Bedrock のクライアントを使い回す(クライアントは最初に必要になったとき1回だけ作る)。
let bedrockClient: BedrockClientLike | undefined;
const sharedClient = (): BedrockClientLike => (bedrockClient ??= createBedrockClient());
const aiHost = selectAiHost(process.env, { createClient: sharedClient, log });
const aiJudge = selectAiJudge(process.env, { getClient: sharedClient, log });
const aiWordReader = selectAiWordReader(process.env, { getClient: sharedClient, log });
const aiLimits = {
  windowMs: AI_CALL_WINDOW_MS,
  dailyCap: parseAiDailyCap(process.env['AI_DAILY_CAP']),
};
export const handler = createWsHandler({
  store,
  connections,
  sender,
  orderRooms: orderRoomSummaries,
  clock: systemClock,
  log,
  aiHost,
  aiJudge,
  aiWordReader,
  preparedDrawings: BOT_DRAWINGS,
  aiLimits,
});
