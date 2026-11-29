import type { ConverseCommand, ConverseCommandOutput } from '@aws-sdk/client-bedrock-runtime';
import { DEFAULT_MOCK_COMMENTS, MockAiHost } from '@doodle-nearby/core';
import { describe, expect, it, vi } from 'vitest';
import { BedrockAiHost, type BedrockClientLike } from './bedrock-ai-host.js';
import { selectAiHost } from './select-ai-host.js';

// AWS は呼ばない。クライアントはフェイクの send だけを持つ。
const IMAGE = Buffer.from('fake png body').toString('base64');

function fakeClient() {
  const send = vi.fn<BedrockClientLike['send']>(
    async () =>
      ({
        output: {
          message: {
            role: 'assistant',
            content: [{ text: '{"safe":true,"subject":"cat","comment":"Nice cat!"}' }],
          },
        },
        $metadata: {},
      }) as ConverseCommandOutput,
  );
  const createClient = vi.fn((): BedrockClientLike => ({ send }));
  return { send, createClient };
}

describe('selectAiHost', () => {
  it('selects BedrockAiHost only when AI_MODE is exactly "bedrock", and creates the client once', () => {
    const { createClient } = fakeClient();
    const host = selectAiHost({ AI_MODE: 'bedrock' }, { createClient });
    expect(host).toBeInstanceOf(BedrockAiHost);
    expect(createClient).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['unset', {}],
    ['"mock"', { AI_MODE: 'mock' }],
    ['empty', { AI_MODE: '' }],
    ['"Bedrock" (wrong case)', { AI_MODE: 'Bedrock' }],
    ['"bedrock " (a trailing space)', { AI_MODE: 'bedrock ' }],
    ['"true"', { AI_MODE: 'true' }],
    ['"bedrock,mock"', { AI_MODE: 'bedrock,mock' }],
  ])(
    'selects MockAiHost, with no client and no AWS call, when AI_MODE is %s',
    async (_name, env) => {
      const { send, createClient } = fakeClient();
      const host = selectAiHost(env, { createClient });
      expect(host).toBeInstanceOf(MockAiHost);
      expect(createClient).not.toHaveBeenCalled();
      const result = await host.comment({ roomId: 'room-1', imageData: IMAGE });
      if (!result.ok || result.unsafe) throw new Error('the mock host should give a comment');
      expect(DEFAULT_MOCK_COMMENTS).toContain(result.comment);
      expect(send).not.toHaveBeenCalled();
    },
  );

  it('gives MockAiHost deterministic comments for the same room', async () => {
    const host = selectAiHost({ AI_MODE: 'mock' }, { createClient: fakeClient().createClient });
    const a = await host.comment({ roomId: 'room-9', imageData: IMAGE });
    const b = await host.comment({ roomId: 'room-9', imageData: IMAGE });
    expect(a).toEqual(b);
  });

  it('passes AI_MODEL_ID to BedrockAiHost, and uses the default model when it is unset or empty', async () => {
    for (const [env, expected] of [
      [{ AI_MODE: 'bedrock', AI_MODEL_ID: 'amazon.nova-micro-v1:0' }, 'amazon.nova-micro-v1:0'],
      [{ AI_MODE: 'bedrock' }, 'amazon.nova-lite-v1:0'],
      [{ AI_MODE: 'bedrock', AI_MODEL_ID: '' }, 'amazon.nova-lite-v1:0'],
      [{ AI_MODE: 'bedrock', AI_MODEL_ID: '  ' }, 'amazon.nova-lite-v1:0'],
    ] as const) {
      const { send, createClient } = fakeClient();
      const host = selectAiHost(env, { createClient });
      await host.comment({ roomId: 'room-1', imageData: IMAGE });
      const command = (send.mock.calls[0] as [ConverseCommand])[0];
      expect(command.input.modelId).toBe(expected);
    }
  });

  it('gives the log function to BedrockAiHost', async () => {
    const logs: string[] = [];
    const host = selectAiHost(
      { AI_MODE: 'bedrock' },
      {
        createClient: () => ({
          send: async () => {
            throw new Error('down');
          },
        }),
        log: (line) => logs.push(line),
      },
    );
    await host.comment({ roomId: 'room-1', imageData: IMAGE });
    expect(logs).toHaveLength(1);
    expect(logs[0]).toContain('"roomId":"room-1"');
  });

  it('a real BedrockRuntimeClient fits the client type (compile-time check)', () => {
    // BedrockRuntimeClient を作らず、型だけを確かめる(AWS にも設定にも触れない)
    type Real = import('@aws-sdk/client-bedrock-runtime').BedrockRuntimeClient;
    const assign = (client: Real): BedrockClientLike => client;
    expect(typeof assign).toBe('function');
  });
});
