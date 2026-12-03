import { App } from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { beforeAll, describe, expect, it } from 'vitest';
import { GithubOidcStack } from './github-oidc-stack.js';

// 定数を使わずに、GitHub が発行する sub をそのまま書く
// (このリポジトリは immutable subject が有効: gh api repos/naota444/doodle-nearby/actions/oidc/customization/sub。
//  2026-12-03 にリポジトリ名を Kiroween から doodle-nearby に変えた。ID は同じだが、sub は名前も含む)
const EXPECTED_SUB = 'repo:naota444@332404299/doodle-nearby@1455173037:ref:refs/heads/main';
const OIDC_HOST = 'token.actions.githubusercontent.com';

type TrustPolicy = {
  Statement: {
    Effect: string;
    Action: string;
    Principal: unknown;
    Condition: Record<string, Record<string, string>>;
  }[];
};

function roleProperties(): { AssumeRolePolicyDocument: TrustPolicy; MaxSessionDuration?: number } {
  const template = Template.fromStack(new GithubOidcStack(new App(), 'GithubOidcStack'));
  const roles = Object.values(template.findResources('AWS::IAM::Role'));
  expect(roles).toHaveLength(1);
  return (roles[0] as { Properties: ReturnType<typeof roleProperties> }).Properties;
}
describe('GithubOidcStack trust policy', () => {
  // CDK の読み込みと synth は、最初の1回が重い(全体のテストを並行で動かすと 5 秒を超えうる)ので、1回だけ行う
  let role: ReturnType<typeof roleProperties>;
  beforeAll(() => {
    role = roleProperties();
  }, 60_000);

  it('requires the exact immutable-subject sub and the AWS audience (StringEquals only)', () => {
    const statements = role.AssumeRolePolicyDocument.Statement;
    expect(statements).toHaveLength(1);
    const statement = statements[0] as TrustPolicy['Statement'][number];
    expect(statement.Effect).toBe('Allow');
    expect(statement.Action).toBe('sts:AssumeRoleWithWebIdentity');
    expect(Object.keys(statement.Condition)).toEqual(['StringEquals']);
    expect(statement.Condition.StringEquals).toEqual({
      [`${OIDC_HOST}:aud`]: 'sts.amazonaws.com',
      [`${OIDC_HOST}:sub`]: EXPECTED_SUB,
    });
  });

  it('does not accept the old owner/repo form, and has no wildcard in the sub', () => {
    const condition = role.AssumeRolePolicyDocument.Statement[0]?.Condition;
    const sub = condition?.['StringEquals']?.[`${OIDC_HOST}:sub`] ?? '';
    expect(sub).not.toBe('repo:naota444/doodle-nearby:ref:refs/heads/main');
    expect(sub).not.toMatch(/[*?]/);
    expect(sub).toMatch(/^repo:[^@/]+@\d+\/[^@/]+@\d+:ref:refs\/heads\/main$/);
  });

  it('keeps the session at one hour', () => {
    expect(role.MaxSessionDuration).toBe(3600);
  });

  it('trust policy snapshot', () => {
    expect(role.AssumeRolePolicyDocument).toMatchInlineSnapshot(`
      {
        "Statement": [
          {
            "Action": "sts:AssumeRoleWithWebIdentity",
            "Condition": {
              "StringEquals": {
                "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
                "token.actions.githubusercontent.com:sub": "repo:naota444@332404299/doodle-nearby@1455173037:ref:refs/heads/main",
              },
            },
            "Effect": "Allow",
            "Principal": {
              "Federated": {
                "Ref": "GithubOidc86785739",
              },
            },
          },
        ],
        "Version": "2012-10-17",
      }
    `);
  });
});
