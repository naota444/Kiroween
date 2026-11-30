import { describe, expect, it } from 'vitest';
import { AI_DAILY_CAP, AI_MODE, AI_MODEL_ID } from './constants.js';
import {
  REGION_NAME_PATTERN,
  buildTestStacks,
  hasWildcardActionAndResource,
  policyStatements,
} from './test-app.js';

// aws-deploy の要件 12(AI 司会者を受け入れるインフラ)の確認。IAM、環境変数、テーブルの権限、タイムアウト。
// バンドルは省略している(esbuild を走らせず、テンプレートだけを検査する)。

type Statement = { Effect?: string; Action?: unknown; Resource?: unknown };

describe('DoodleNearbyApiStack for the AI host', () => {
  const { templates } = buildTestStacks();
  const template = templates.api;
  const statements = policyStatements(template) as Statement[];
  const asList = (value: unknown): unknown[] => (Array.isArray(value) ? value : [value]);
  const bedrock = statements.filter((s) =>
    asList(s.Action).some((a) => typeof a === 'string' && a.toLowerCase().startsWith('bedrock:')),
  );

  it('uses the model id without an inference-profile prefix', () => {
    expect(AI_MODEL_ID).toBe('amazon.nova-lite-v1:0');
    expect(AI_MODEL_ID).not.toMatch(/^(global|us|eu|apac|jp|au|ca|us-gov)\./);
  });

  it('allows bedrock:InvokeModel on exactly one foundation-model ARN, and nothing else of Bedrock', () => {
    expect(bedrock).toHaveLength(1);
    const statement = bedrock[0] as Statement;
    expect(statement.Effect).toBe('Allow');
    expect(statement.Action).toBe('bedrock:InvokeModel');
    // Region と partition はスタックの値(トークン)で、コードに書かれていない
    expect(statement.Resource).toEqual({
      'Fn::Join': [
        '',
        [
          'arn:',
          { Ref: 'AWS::Partition' },
          ':bedrock:',
          { Ref: 'AWS::Region' },
          `::foundation-model/${AI_MODEL_ID}`,
        ],
      ],
    });
  });

  it('has no * and no inference profile in any Bedrock statement', () => {
    const text = JSON.stringify(bedrock);
    expect(text).not.toContain('*');
    expect(text).not.toMatch(
      /inference-profile|application-inference|provisioned-model|custom-model/,
    );
    expect(text).not.toContain('InvokeModelWithResponseStream');
    expect(text).not.toContain('Converse'); // Converse 用の別のアクションは、InvokeModel で足りる
  });

  it('has no statement whose action and resource are both *', () => {
    expect(hasWildcardActionAndResource(statements)).toBe(false);
  });

  it('sets AI_MODE, AI_MODEL_ID and AI_DAILY_CAP from constants.ts', () => {
    expect(AI_MODE).toBe('bedrock');
    expect(AI_DAILY_CAP).toBe(2000);
    template.hasResourceProperties('AWS::Lambda::Function', {
      Environment: {
        Variables: {
          AI_MODE: 'bedrock',
          AI_MODEL_ID: 'amazon.nova-lite-v1:0',
          AI_DAILY_CAP: '2000',
        },
      },
    });
  });

  it('creates no Bedrock resource (guardrail, provisioned throughput, custom model, inference profile)', () => {
    for (const stackTemplate of Object.values(templates)) {
      const types = Object.values(
        stackTemplate.toJSON().Resources as Record<string, { Type: string }>,
      )
        .map((r) => r.Type)
        .filter((type) => type.startsWith('AWS::Bedrock'));
      expect(types).toEqual([]);
    }
  });

  it('lets the handler use UpdateItem and ConditionCheckItem on the table (claimAiSlot, TransactWriteItems)', () => {
    const actions = statements
      .filter((s) => JSON.stringify(s.Resource).includes('DoodleNearbyDataStack'))
      .flatMap((s) => asList(s.Action));
    expect(actions).toEqual(
      expect.arrayContaining(['dynamodb:UpdateItem', 'dynamodb:ConditionCheckItem']),
    );
  });

  it('keeps the timeout at 15 seconds or less (the bot wait and the Bedrock call fit in one invocation)', () => {
    const functions = Object.values(template.findResources('AWS::Lambda::Function')) as {
      Properties: { Handler?: string; Timeout?: number };
    }[];
    const handler = functions.find((f) => f.Properties.Handler === 'index.handler');
    expect(handler?.Properties.Timeout).toBeLessThanOrEqual(15);
  });

  it('does not write a Region in the template', () => {
    expect(JSON.stringify(template.toJSON())).not.toMatch(REGION_NAME_PATTERN);
  });
});
