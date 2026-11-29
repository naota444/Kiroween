import { Match } from 'aws-cdk-lib/assertions';
import { describe, expect, it } from 'vitest';
import { buildTestStacks } from './test-app.js';

describe('DoodleNearbyDataStack', () => {
  const { data, templates } = buildTestStacks();
  const template = templates.data;

  it('テーブルはオンデマンドで、キー・TTL・GSI が設計どおり', () => {
    template.resourceCountIs('AWS::DynamoDB::Table', 1);
    template.hasResourceProperties('AWS::DynamoDB::Table', {
      BillingMode: 'PAY_PER_REQUEST',
      KeySchema: [
        { AttributeName: 'pk', KeyType: 'HASH' },
        { AttributeName: 'sk', KeyType: 'RANGE' },
      ],
      TimeToLiveSpecification: { AttributeName: 'ttl', Enabled: true },
      GlobalSecondaryIndexes: [
        {
          IndexName: 'gsi1',
          KeySchema: [
            { AttributeName: 'gsi1pk', KeyType: 'HASH' },
            { AttributeName: 'gsi1sk', KeyType: 'RANGE' },
          ],
          Projection: { ProjectionType: 'ALL' },
        },
      ],
    });
  });

  it('削除保護があり、スタックを消しても残る(RETAIN)。PITR と物理名はない', () => {
    template.hasResource('AWS::DynamoDB::Table', {
      DeletionPolicy: 'Retain',
      UpdateReplacePolicy: 'Retain',
      Properties: { DeletionProtectionEnabled: true },
    });
    template.hasResourceProperties('AWS::DynamoDB::Table', {
      PointInTimeRecoverySpecification: Match.absent(),
      TableName: Match.absent(),
    });
  });

  it('スタックの終了保護が有効で、TableName を出力する', () => {
    expect(data.terminationProtection).toBe(true);
    // ExportsOutput* は、スタックをまたぐ参照のために CDK が足す出力
    const outputs = Object.keys(template.toJSON().Outputs as object).filter(
      (k) => !k.startsWith('ExportsOutput'),
    );
    expect(outputs).toEqual(['TableName']);
  });
});
