import { BedrockRuntimeClient } from '@aws-sdk/client-bedrock-runtime';

/**
 * Bedrock のクライアントを作る(AI_MODE が bedrock のときだけ、index.ts が1回呼ぶ)。
 *
 * - maxAttempts: 1 … SDK の既定のリトライ(最大 3 回)を使わない(要件 6.2)。リトライは、
 *   20 リクエスト/分のクオータを余計に使い、claimAiSlot で数える日次の上限にも数えられない。
 * - Region は渡さない … Lambda の実行環境の AWS_REGION に従う(コードに Region を書かない)。
 */
export function createBedrockClient(): BedrockRuntimeClient {
  return new BedrockRuntimeClient({ maxAttempts: 1 });
}
