import { Match } from 'aws-cdk-lib/assertions';
import { describe, expect, it } from 'vitest';
import {
  REGION_NAME_PATTERN,
  buildTestStacks,
  hasWildcardActionAndResource,
  policyStatements,
} from './test-app.js';

describe('DoodleNearbyApiStack', () => {
  const { templates } = buildTestStacks();
  const template = templates.api;

  it('WebSocket のステージ名は ws で、スロットリングは 20 / 40', () => {
    template.hasResourceProperties('AWS::ApiGatewayV2::Api', { ProtocolType: 'WEBSOCKET' });
    template.hasResourceProperties('AWS::ApiGatewayV2::Stage', {
      StageName: 'ws',
      AutoDeploy: true,
      DefaultRouteSettings: { ThrottlingRateLimit: 20, ThrottlingBurstLimit: 40 },
      // アクセスログは有効にしない
      AccessLogSettings: Match.absent(),
    });
  });

  it('3つのルート($connect、$disconnect、$default)が作られる', () => {
    const routes = Object.values(template.findResources('AWS::ApiGatewayV2::Route')).map(
      (r) => (r as { Properties: { RouteKey: string } }).Properties.RouteKey,
    );
    expect(routes.sort()).toEqual(['$connect', '$default', '$disconnect']);
  });

  it('Lambda は Node.js 22、arm64、タイムアウト 15 秒で、環境変数は TABLE_NAME と AI の3つだけ', () => {
    template.hasResourceProperties('AWS::Lambda::Function', {
      Runtime: 'nodejs22.x',
      Architectures: ['arm64'],
      MemorySize: 256,
      Timeout: 15,
      Handler: 'index.handler',
      Environment: { Variables: { TABLE_NAME: Match.anyValue() } },
    });
    const fn = Object.values(template.findResources('AWS::Lambda::Function'))[0] as {
      Properties: { Environment: { Variables: Record<string, unknown> } };
    };
    expect(Object.keys(fn.Properties.Environment.Variables).sort()).toEqual([
      'AI_DAILY_CAP',
      'AI_MODE',
      'AI_MODEL_ID',
      'TABLE_NAME',
    ]);
  });

  it('ログの保持は 2 週間で、予約同時実行は設定しない', () => {
    template.hasResourceProperties('AWS::Logs::LogGroup', { RetentionInDays: 14 });
    template.hasResourceProperties('AWS::Lambda::Function', {
      ReservedConcurrentExecutions: Match.absent(),
    });
  });

  it('ManageConnections は、この API の @connections だけに許可される', () => {
    const statements = policyStatements(template).filter(
      (s) => JSON.stringify(s.Action) === '"execute-api:ManageConnections"',
    );
    expect(statements).toHaveLength(1);
    const resource = JSON.stringify(statements[0]?.Resource);
    expect(resource).toContain('@connections/*');
    expect(resource).toContain('"Ref":"WebSocketApi'); // この API の ID で絞られている
    expect(resource).not.toBe('"*"');
  });

  it('テーブルへの権限は読み書きで、Action と Resource がどちらも * の許可がない', () => {
    const statements = policyStatements(template);
    expect(hasWildcardActionAndResource(statements)).toBe(false);
    expect(JSON.stringify(statements)).toContain('dynamodb:UpdateItem');
  });

  it('WebSocketUrl を出力する', () => {
    // ExportsOutput* は、スタックをまたぐ参照のために CDK が足す出力
    const outputs = Object.keys(template.toJSON().Outputs as object).filter(
      (k) => !k.startsWith('ExportsOutput'),
    );
    expect(outputs).toEqual(['WebSocketUrl']);
  });

  it('Region 名がテンプレートに固定されていない。Lambda@Edge を使わない', () => {
    const json = JSON.stringify(template.toJSON());
    expect(json).not.toMatch(REGION_NAME_PATTERN);
    expect(template.findResources('AWS::Lambda::Version')).toEqual({});
  });
});
