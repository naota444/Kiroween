import { App } from 'aws-cdk-lib';
import { ApiStack } from '../lib/api-stack.js';
import { API_STACK_NAME, DATA_STACK_NAME, WEB_STACK_NAME } from '../lib/constants.js';
import { DataStack } from '../lib/data-stack.js';
import { GithubOidcStack } from '../lib/github-oidc-stack.js';
import { WebStack } from '../lib/web-stack.js';

const app = new App();

// アカウントと Region の両方があるときだけ env を渡す。
// 未設定なら環境非依存のスタックになり、認証なしで synth できる。
const account = process.env.CDK_DEFAULT_ACCOUNT;
const region = process.env.CDK_DEFAULT_REGION;
const env = account && region ? { account, region } : undefined;

new GithubOidcStack(app, 'GithubOidcStack', { env });

// 参照は Web -> Api -> Data の一方向だけ。Region はコードに書かない(env か、デプロイ先の Region に従う)
const data = new DataStack(app, DATA_STACK_NAME, { env });
const api = new ApiStack(app, API_STACK_NAME, { env, table: data.table });
new WebStack(app, WEB_STACK_NAME, { env, webSocketApi: api.webSocketApi });

app.synth();
