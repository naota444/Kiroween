import { App } from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { ApiStack } from './api-stack.js';
import { API_STACK_NAME, DATA_STACK_NAME, WEB_STACK_NAME } from './constants.js';
import { DataStack } from './data-stack.js';
import { WebStack } from './web-stack.js';

/**
 * テスト用に3スタックを組み立てる(env なし。環境非依存)。
 * バンドルは空の一覧で省略する(esbuild を走らせず、テンプレートだけを検査する)。
 */
export function buildTestStacks(): {
  data: DataStack;
  api: ApiStack;
  web: WebStack;
  templates: { data: Template; api: Template; web: Template };
} {
  const app = new App({ context: { 'aws:cdk:bundling-stacks': [] } });
  const data = new DataStack(app, DATA_STACK_NAME);
  const api = new ApiStack(app, API_STACK_NAME, { table: data.table });
  const web = new WebStack(app, WEB_STACK_NAME, { webSocketApi: api.webSocketApi });
  return {
    data,
    api,
    web,
    templates: {
      data: Template.fromStack(data),
      api: Template.fromStack(api),
      web: Template.fromStack(web),
    },
  };
}

/** AWS の Region 名(例: ap-southeast-2、us-east-1)に一致する文字列 */
export const REGION_NAME_PATTERN =
  /\b(?:af|ap|ca|eu|il|me|mx|sa|us)-(?:north|south|east|west|central|northeast|southeast|northwest|southwest)-\d\b/;

type Statement = { Effect?: string; Action?: unknown; Resource?: unknown };

/** テンプレートの IAM ポリシーのステートメントをすべて集める */
export function policyStatements(template: Template): Statement[] {
  const policies = template.findResources('AWS::IAM::Policy');
  const out: Statement[] = [];
  for (const policy of Object.values(policies)) {
    const doc = (
      policy as { Properties: { PolicyDocument: { Statement: Statement | Statement[] } } }
    ).Properties.PolicyDocument;
    out.push(...(Array.isArray(doc.Statement) ? doc.Statement : [doc.Statement]));
  }
  return out;
}

const asList = (v: unknown): unknown[] => (Array.isArray(v) ? v : [v]);

/** Action が "*" で、かつ Resource が "*" のステートメントがあるか */
export function hasWildcardActionAndResource(statements: Statement[]): boolean {
  return statements.some((s) => asList(s.Action).includes('*') && asList(s.Resource).includes('*'));
}
