import { MockAiHost, type AiHost } from '@doodle-nearby/core';
import { BedrockAiHost, type BedrockClientLike } from './bedrock-ai-host.js';

export type SelectAiHostDeps = {
  /**
   * Bedrock のクライアントを作る。AI_MODE が 'bedrock' のときだけ、1 回だけ呼ぶ
   * (mock のときは、クライアントを作らず、AWS も呼ばない)。
   * 呼び出し側は、結果をモジュールのスコープで使い回す。Region は実行環境(AWS_REGION)から取る
   */
  createClient: () => BedrockClientLike;
  /** BedrockAiHost のログの1行(roomId、エラー名、時間だけ) */
  log?: (line: string) => void;
};

/**
 * 環境変数から AiHost を選ぶ。AI_MODE が 'bedrock' のときだけ BedrockAiHost。
 * 未設定、'mock'、不正な値は、どれも MockAiHost(Bedrock を誤って呼ばない側に倒す。
 * AI_MODE を mock にして再デプロイするだけで、Bedrock を止められる)。
 */
export function selectAiHost(
  env: Readonly<Record<string, string | undefined>>,
  deps: SelectAiHostDeps,
): AiHost {
  if (env['AI_MODE'] !== 'bedrock') return new MockAiHost();
  const modelId = env['AI_MODEL_ID']?.trim();
  return new BedrockAiHost({
    client: deps.createClient(),
    // 空なら既定のモデル(amazon.nova-lite-v1:0)
    ...(modelId ? { modelId } : {}),
    ...(deps.log ? { log: deps.log } : {}),
  });
}
