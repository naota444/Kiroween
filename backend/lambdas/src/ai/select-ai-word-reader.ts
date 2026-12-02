import { MockAiWordReader, type AiWordReader } from '@doodle-nearby/core';
import { BedrockAiWordReader } from './bedrock-ai-word-reader.js';
import type { BedrockClientLike } from './bedrock-ai-host.js';

export type SelectAiWordReaderDeps = {
  /** Bedrock のクライアントを返す。AI_MODE が 'bedrock' のときだけ呼ぶ(呼び出し側が1回だけ作って返す関数) */
  getClient: () => BedrockClientLike;
  /** BedrockAiWordReader のログの1行 */
  log?: (line: string) => void;
};

/**
 * 環境変数から AiWordReader を選ぶ(selectAiJudge と同じ選び方)。AI_MODE が 'bedrock' のときだけ BedrockAiWordReader。
 * 未設定、'mock'、不正な値は、どれも MockAiWordReader(Bedrock を誤って呼ばない側に倒す)
 */
export function selectAiWordReader(
  env: Readonly<Record<string, string | undefined>>,
  deps: SelectAiWordReaderDeps,
): AiWordReader {
  if (env['AI_MODE'] !== 'bedrock') return new MockAiWordReader();
  const modelId = env['AI_MODEL_ID']?.trim();
  return new BedrockAiWordReader({
    client: deps.getClient(),
    ...(modelId ? { modelId } : {}),
    ...(deps.log ? { log: deps.log } : {}),
  });
}
