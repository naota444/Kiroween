import path from 'node:path';
import { CfnOutput, Duration, RemovalPolicy, Stack, type StackProps } from 'aws-cdk-lib';
import * as apigwv2 from 'aws-cdk-lib/aws-apigatewayv2';
import { WebSocketLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import type * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import { LogGroup, RetentionDays } from 'aws-cdk-lib/aws-logs';
import type { Construct } from 'constructs';
import { AI_DAILY_CAP, AI_MODE, AI_MODEL_ID, WS_STAGE_NAME } from './constants.js';
import { findRepoRoot } from './repo-root.js';

export type ApiStackProps = StackProps & {
  table: dynamodb.ITable;
};

/** WebSocket API(ステージ `ws`)と、3つのルートを受ける Lambda。参照は DataStack だけ */
export class ApiStack extends Stack {
  readonly webSocketApi: apigwv2.WebSocketApi;
  readonly handler: NodejsFunction;

  constructor(scope: Construct, id: string, props: ApiStackProps) {
    super(scope, id, props);
    const repoRoot = findRepoRoot();

    // 環境変数: TABLE_NAME と、AI 司会者の AI_MODE、AI_MODEL_ID、AI_DAILY_CAP(値は constants.ts)。
    // 管理 API の宛先はイベントの domainName と stage から作る
    this.handler = new NodejsFunction(this, 'WsHandler', {
      entry: path.join(repoRoot, 'backend/lambdas/src/index.ts'),
      handler: 'handler',
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      memorySize: 256,
      timeout: Duration.seconds(15),
      environment: {
        TABLE_NAME: props.table.tableName,
        AI_MODE,
        AI_MODEL_ID,
        AI_DAILY_CAP: String(AI_DAILY_CAP),
      },
      // API Gateway のアクセスログ・実行ログは有効にしない。予約同時実行も設定しない
      logGroup: new LogGroup(this, 'WsHandlerLogs', {
        retention: RetentionDays.TWO_WEEKS,
        removalPolicy: RemovalPolicy.DESTROY,
      }),
      projectRoot: repoRoot,
      depsLockFilePath: path.join(repoRoot, 'package-lock.json'),
      bundling: {
        minify: true,
        target: 'node22',
        // Lambda のランタイムに入っている SDK はバンドルしない
        externalModules: ['@aws-sdk/*'],
        // esbuild が入っていないと CDK は Docker に切り替える。常にローカルの esbuild を使う
        forceDockerBundling: false,
        // core は dist ではなくソースから読む(cdk deploy の前にビルドを要求しない)
        esbuildArgs: {
          '--alias:@doodle-nearby/core': path.join(repoRoot, 'packages/core/src/index.ts'),
          // ボットの事前の絵のサブパス。上の別名だけだと src/index.ts/bot-drawings になり、解決できない
          '--alias:@doodle-nearby/core/bot-drawings': path.join(
            repoRoot,
            'packages/core/src/bot-drawings/index.ts',
          ),
        },
      },
    });
    props.table.grantReadWriteData(this.handler); // UpdateItem と ConditionCheckItem を含むので、claimAiSlot の TransactWriteItems に足りる

    // Bedrock は、このモデルの foundation-model の ARN だけに InvokeModel を許可する。
    // ワイルドカード、推論プロファイル、ほかの Bedrock のアクション(InvokeModelWithResponseStream を含む)は許可しない。
    // Region はスタックの Region(トークン)から作り、コードに書かない
    this.handler.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['bedrock:InvokeModel'],
        resources: [
          this.formatArn({
            service: 'bedrock',
            account: '',
            resource: 'foundation-model',
            resourceName: AI_MODEL_ID,
          }),
        ],
      }),
    );

    const integration = new WebSocketLambdaIntegration('WsIntegration', this.handler);
    this.webSocketApi = new apigwv2.WebSocketApi(this, 'WebSocketApi', {
      connectRouteOptions: { integration },
      disconnectRouteOptions: { integration },
      defaultRouteOptions: { integration },
    });
    const stage = new apigwv2.WebSocketStage(this, 'WsStage', {
      webSocketApi: this.webSocketApi,
      stageName: WS_STAGE_NAME,
      autoDeploy: true,
      throttle: { rateLimit: 20, burstLimit: 40 },
    });

    // execute-api:ManageConnections を、この API の @connections だけに許可する
    this.webSocketApi.grantManageConnections(this.handler);

    new CfnOutput(this, 'WebSocketUrl', { value: stage.url });
  }
}
