import type { ConverseCommandOutput } from '@aws-sdk/client-bedrock-runtime';
import { MockAiJudge } from '@doodle-nearby/core';
import { describe, expect, it, vi } from 'vitest';
import type { BedrockClientLike } from './bedrock-ai-host.js';
import { BedrockAiJudge } from './bedrock-ai-judge.js';
import { selectAiJudge } from './select-ai-judge.js';

// AWS は呼ばない。クライアントはフェイクの send だけを持つ。
function fakeClient() {
  const send = vi.fn<BedrockClientLike['send']>(
    async () => ({ $metadata: {} }) as ConverseCommandOutput,
  );
  const getClient = vi.fn((): BedrockClientLike => ({ send }));
  return { send, getClient };
}

describe('selectAiJudge', () => {
  it('selects BedrockAiJudge only when AI_MODE is exactly "bedrock", and asks for the client once', () => {
    const { getClient, send } = fakeClient();
    const judge = selectAiJudge({ AI_MODE: 'bedrock' }, { getClient });
    expect(judge).toBeInstanceOf(BedrockAiJudge);
    expect(getClient).toHaveBeenCalledTimes(1);
    expect(send).not.toHaveBeenCalled();
  });
  it.each([
    ['unset', {}],
    ['"mock"', { AI_MODE: 'mock' }],
    ['empty', { AI_MODE: '' }],
    ['"Bedrock" (wrong case)', { AI_MODE: 'Bedrock' }],
    ['"bedrock " (a trailing space)', { AI_MODE: 'bedrock ' }],
  ])('selects MockAiJudge and never creates a client when AI_MODE is %s', (_name, env) => {
    const { getClient } = fakeClient();
    expect(selectAiJudge(env, { getClient })).toBeInstanceOf(MockAiJudge);
    expect(getClient).not.toHaveBeenCalled();
  });
  it('uses AI_MODEL_ID like the AI host', async () => {
    const { getClient, send } = fakeClient();
    const judge = selectAiJudge(
      { AI_MODE: 'bedrock', AI_MODEL_ID: ' amazon.nova-pro-v1:0 ' },
      { getClient },
    );
    await judge.judge({ roomId: 'r', prompt: 'p', images: [{ id: 'a', imageData: 'AAAA' }] });
    const command = send.mock.calls[0]?.[0];
    expect(command?.input.modelId).toBe('amazon.nova-pro-v1:0');
  });
  it('passes the log function to the judge', async () => {
    const { getClient } = fakeClient();
    const log = vi.fn();
    const judge = selectAiJudge({ AI_MODE: 'bedrock' }, { getClient, log });
    await judge.judge({ roomId: 'r', prompt: 'p', images: [{ id: 'a', imageData: 'AAAA' }] });
    expect(log).toHaveBeenCalledTimes(1);
  });
});
