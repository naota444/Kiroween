import type { ConverseCommand, ConverseCommandOutput } from '@aws-sdk/client-bedrock-runtime';
import { MockAiWordReader } from '@doodle-nearby/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_MODEL_ID, type BedrockClientLike } from './bedrock-ai-host.js';
import {
  BedrockAiWordReader,
  WORD_READER_MAX_TOKENS,
  WORD_READER_SYSTEM_PROMPT,
  WORD_READER_TIMEOUT_MS,
  toReadResult,
} from './bedrock-ai-word-reader.js';
import { selectAiWordReader } from './select-ai-word-reader.js';

// AWS は呼ばない。BedrockRuntimeClient.send の代わりに、フェイクの send だけを使う。
const IMAGE = Buffer.from('fake png secret-image').toString('base64');
const INPUT = { roomId: 'room-secret-1', imageData: IMAGE };

function reply(text: string): ConverseCommandOutput {
  return {
    output: { message: { role: 'assistant', content: [{ text }] } },
    stopReason: 'end_turn',
    usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
    metrics: { latencyMs: 1 },
    $metadata: {},
  };
}

type Send = BedrockClientLike['send'];

function setup(send: Send, options: { timeoutMs?: number; modelId?: string } = {}) {
  const fake = vi.fn<Send>(send);
  const logs: string[] = [];
  const reader = new BedrockAiWordReader({
    client: { send: fake },
    log: (line) => logs.push(line),
    ...options,
  });
  return { reader, fake, logs };
}

const answering = (text: string) => setup(async () => reply(text));

afterEach(() => vi.useRealTimers());

describe('BedrockAiWordReader: a successful call', () => {
  it('returns up to three words in the model order', async () => {
    const { reader } = answering('{"words": ["cat", "kitten", "kitty", "pet"]}');
    expect(await reader.read(INPUT)).toEqual({ ok: true, words: ['cat', 'kitten', 'kitty'] });
  });

  it('accepts JSON inside a code block, and ignores non-string items', async () => {
    const { reader } = answering('```json\n{"words": [1, "apple", " ", null]}\n```');
    expect(await reader.read(INPUT)).toEqual({ ok: true, words: ['apple'] });
  });

  it('sends one Converse call with one PNG, maxTokens 40, and nothing but the picture', async () => {
    const { reader, fake } = answering('{"words": ["cat"]}');
    await reader.read(INPUT);
    expect(fake).toHaveBeenCalledTimes(1);
    const [command, options] = fake.mock.calls[0] as [
      ConverseCommand,
      { abortSignal?: AbortSignal },
    ];
    const input = command.input;
    expect(input.modelId).toBe(DEFAULT_MODEL_ID);
    expect(input.inferenceConfig?.maxTokens).toBe(WORD_READER_MAX_TOKENS);
    expect(WORD_READER_MAX_TOKENS).toBe(40);
    expect(input.system?.[0]?.text).toBe(WORD_READER_SYSTEM_PROMPT);
    const content = input.messages?.[0]?.content ?? [];
    const images = content.flatMap((block) => (block.image ? [block.image] : []));
    expect(images).toHaveLength(1);
    expect(images[0]?.format).toBe('png');
    expect(Buffer.from(images[0]?.source?.bytes as Uint8Array).toString('base64')).toBe(IMAGE);
    expect(JSON.stringify(input)).not.toContain('room-secret-1');
    expect(options.abortSignal).toBeInstanceOf(AbortSignal);
  });

  it('uses the model id it is given', async () => {
    const { reader, fake } = setup(async () => reply('{"words":["cat"]}'), {
      modelId: 'amazon.nova-pro-v1:0',
    });
    await reader.read(INPUT);
    expect((fake.mock.calls[0]?.[0] as ConverseCommand).input.modelId).toBe('amazon.nova-pro-v1:0');
  });
});

describe('BedrockAiWordReader: answers that make it fail (ok: false, no exception)', () => {
  it.each([
    ['not JSON', 'It looks like a cat.'],
    ['empty', ''],
    ['unsafe', '{"unsafe": true}'],
    ['unsafe with words', '{"unsafe": true, "words": ["cat"]}'],
    ['words missing', '{"word": "cat"}'],
    ['words as a string', '{"words": "cat"}'],
    ['words empty', '{"words": []}'],
    ['words all blank', '{"words": ["", "  "]}'],
    ['an array', '["cat"]'],
  ])('%s', async (_name, text) => {
    const { reader } = answering(text);
    expect(await reader.read(INPUT)).toEqual({ ok: false });
  });

  it('a response without text, an error from the client, and an empty image', async () => {
    const empty = setup(async () => ({
      output: { message: { role: 'assistant', content: [] } },
      $metadata: {},
      stopReason: 'end_turn',
      usage: { inputTokens: 1, outputTokens: 0, totalTokens: 1 },
      metrics: { latencyMs: 1 },
    }));
    expect(await empty.reader.read(INPUT)).toEqual({ ok: false });
    const failing = setup(async () => {
      throw Object.assign(new Error('boom'), { name: 'ThrottlingException' });
    });
    expect(await failing.reader.read(INPUT)).toEqual({ ok: false });
    const none = answering('{"words":["cat"]}');
    expect(await none.reader.read({ roomId: 'r', imageData: '' })).toEqual({ ok: false });
    expect(none.fake).not.toHaveBeenCalled();
  });

  it('toReadResult never throws on odd input', () => {
    for (const v of [null, undefined, 1, 'x', [], {}, { words: null }]) {
      expect(toReadResult(v)).toEqual({ ok: false });
    }
  });
});

describe('BedrockAiWordReader: time limit, retries and logs', () => {
  it('the limit is 8 seconds; a call that does not return fails at 8 seconds, once', async () => {
    expect(WORD_READER_TIMEOUT_MS).toBe(8000);
    vi.useFakeTimers();
    let signal: AbortSignal | undefined;
    const { reader, fake, logs } = setup((_command, options) => {
      signal = options?.abortSignal;
      return new Promise<ConverseCommandOutput>(() => undefined);
    });
    const pending = reader.read(INPUT);
    await vi.advanceTimersByTimeAsync(7999);
    expect(signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await pending).toEqual({ ok: false });
    expect(signal?.aborted).toBe(true);
    expect(fake).toHaveBeenCalledTimes(1);
    expect(JSON.parse(logs[0] as string)).toMatchObject({
      errorName: 'TimeoutError',
      level: 'warn',
    });
  });

  it('does not retry after a failure', async () => {
    const { reader, fake } = setup(async () => {
      throw new Error('fail');
    });
    await reader.read(INPUT);
    expect(fake).toHaveBeenCalledTimes(1);
  });

  it('writes one ai_word_read_call line; never the image or the words', async () => {
    const { reader, logs } = answering('{"words": ["supersecretword"]}');
    await reader.read(INPUT);
    expect(logs).toHaveLength(1);
    const line = JSON.parse(logs[0] as string) as Record<string, unknown>;
    expect(line).toMatchObject({ type: 'ai_word_read_call', ok: true, roomId: 'room-secret-1' });
    expect(typeof line['latencyMs']).toBe('number');
    expect(logs.join('\n')).not.toContain(IMAGE);
    expect(logs.join('\n')).not.toContain('supersecretword');
  });
});

describe('selectAiWordReader', () => {
  const fakeClient = () => {
    const send = vi.fn<Send>(async () => reply('{"words":["cat"]}'));
    const getClient = vi.fn((): BedrockClientLike => ({ send }));
    return { send, getClient };
  };

  it('selects BedrockAiWordReader only when AI_MODE is exactly "bedrock"', () => {
    const { getClient, send } = fakeClient();
    expect(selectAiWordReader({ AI_MODE: 'bedrock' }, { getClient })).toBeInstanceOf(
      BedrockAiWordReader,
    );
    expect(getClient).toHaveBeenCalledTimes(1);
    expect(send).not.toHaveBeenCalled();
  });

  it.each([
    ['unset', {}],
    ['"mock"', { AI_MODE: 'mock' }],
    ['"Bedrock"', { AI_MODE: 'Bedrock' }],
    ['"bedrock "', { AI_MODE: 'bedrock ' }],
  ])('selects MockAiWordReader and never creates a client when AI_MODE is %s', (_n, env) => {
    const { getClient } = fakeClient();
    expect(selectAiWordReader(env, { getClient })).toBeInstanceOf(MockAiWordReader);
    expect(getClient).not.toHaveBeenCalled();
  });

  it('uses AI_MODEL_ID', async () => {
    const { getClient, send } = fakeClient();
    const reader = selectAiWordReader(
      { AI_MODE: 'bedrock', AI_MODEL_ID: ' amazon.nova-pro-v1:0 ' },
      { getClient },
    );
    await reader.read(INPUT);
    expect((send.mock.calls[0]?.[0] as ConverseCommand).input.modelId).toBe('amazon.nova-pro-v1:0');
  });
});
