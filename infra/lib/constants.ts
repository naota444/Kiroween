// OIDC の sub に使う。このリポジトリは GitHub の immutable subject が有効なので、名前に加えて不変の ID が入る
export const GITHUB_OWNER = 'naota444';
export const GITHUB_OWNER_ID = '332404299';
// 2026-12-03 に Kiroween から名前を変えた(ID は同じ)。immutable subject は名前も含むので、変えたら GithubOidcStack をデプロイし直す
export const GITHUB_REPO_NAME = 'doodle-nearby';
export const GITHUB_REPO_ID = '1455173037';
export const GITHUB_REPO = `${GITHUB_OWNER}/${GITHUB_REPO_NAME}`;
export const GITHUB_BRANCH = 'main';
export const WEB_BUCKET_PREFIX = 'doodle-nearby-web-';
export const WS_STAGE_NAME = 'ws';
export const TTL_MARGIN_SECONDS = 3600;
export const CONNECTION_TTL_SECONDS = 10800;
export const DATA_STACK_NAME = 'DoodleNearbyDataStack';
export const API_STACK_NAME = 'DoodleNearbyApiStack';
export const WEB_STACK_NAME = 'DoodleNearbyWebStack';
// AI 司会者(Spec「ai-host」。aws-deploy の要件 12)。ハンドラーの環境変数と、IAM の許可するモデルの両方が、この定数から作られる
// (別のモデルへ切り替えるときは、ここを変えてデプロイする。環境変数だけ変えても、IAM が許可しないので AccessDeniedException になる)
export const AI_MODEL_ID = 'amazon.nova-lite-v1:0';
// 'mock' にすると、Bedrock を呼ばない(固定の仮コメント。ボットは動く)。止めるときの手順は docs/deploy.md
export const AI_MODE = 'bedrock';
// 1 日(UTC)あたりの AI 呼び出しの上限(システム全体)
export const AI_DAILY_CAP = 2000;
