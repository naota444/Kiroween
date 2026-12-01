import { MockAiJudge, type AiJudge } from '@doodle-nearby/core';
import { BedrockAiJudge } from './bedrock-ai-judge.js';
import type { BedrockClientLike } from './bedrock-ai-host.js';

export type SelectAiJudgeDeps = {
  /**
   * Bedrock のクライアントを返す。AI_MODE が 'bedrock' のときだけ呼ぶ。
   * AI 司会者と同じクライアントを使い回すため、呼び出し側が1回だけ作って返す関数を渡す
   */
  getClient: () => BedrockClientLike;
  /** BedrockAiJudge のログの1行 */
  log?: (line: string) => void;
};

/**
 * 環境変数から AiJudge を選ぶ(selectAiHost と同じ選び方)。AI_MODE が 'bedrock' のときだけ BedrockAiJudge。
 * 未設定、'mock'、不正な値は、どれも MockAiJudge(Bedrock を誤って呼ばない側に倒す)
 */
export function selectAiJudge(
  env: Readonly<Record<string, string | undefined>>,
  deps: SelectAiJudgeDeps,
): AiJudge {
  if (env['AI_MODE'] !== 'bedrock') return new MockAiJudge();
  const modelId = env['AI_MODEL_ID']?.trim();
  return new BedrockAiJudge({
    client: deps.getClient(),
    ...(modelId ? { modelId } : {}),
    ...(deps.log ? { log: deps.log } : {}),
  });
}
