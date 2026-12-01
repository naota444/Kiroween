import fc from 'fast-check';
import type { ConverseCommand, ConverseCommandOutput } from '@aws-sdk/client-bedrock-runtime';
import { MAX_AI_TEXT_LENGTH } from '@doodle-nearby/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_MODEL_ID, type BedrockClientLike } from './bedrock-ai-host.js';
import {
  BedrockAiJudge,
  JUDGE_MAX_TOKENS,
  JUDGE_SYSTEM_PROMPT,
  JUDGE_TIMEOUT_MS,
  toJudgeResult,
} from './bedrock-ai-judge.js';

// AWS は呼ばない。BedrockRuntimeClient.send の代わりに、フェイクの send だけを使う。
const png = (s: string) => Buffer.from(`fake png ${s}`).toString('base64');
const IMAGES = [
  { id: 'd-a', imageData: png('a') },
  { id: 'd-b', imageData: png('b') },
  { id: 'd-c', imageData: png('c') },
];
const INPUT = { roomId: 'room-secret-1', prompt: 'a lovely cat', images: IMAGES };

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
  const judge = new BedrockAiJudge({
    client: { send: fake },
    log: (line) => logs.push(line),
    ...options,
  });
  return { judge, fake, logs };
}
const answering = (text: string) => setup(async () => reply(text));

afterEach(() => vi.useRealTimers());

describe('BedrockAiJudge: a successful call', () => {
  it('picks the picture by its number (from 1) and returns the id and a one-line reason', async () => {
    const { judge } = answering('{"pick": 2, "reason": "Nice\\n  colors!"}');
    expect(await judge.judge(INPUT)).toEqual({ ok: true, winnerId: 'd-b', reason: 'Nice colors!' });
  });
  it('accepts JSON inside a code block', async () => {
    const { judge } = answering('```json\n{"pick": 3, "reason": "Fun!"}\n```');
    expect(await judge.judge(INPUT)).toEqual({ ok: true, winnerId: 'd-c', reason: 'Fun!' });
  });
  it('sends one Converse call: model, maxTokens 200, the theme and the numbered PNG bytes in order', async () => {
    const { judge, fake } = answering('{"pick": 1, "reason": "ok"}');
    await judge.judge(INPUT);
    expect(fake).toHaveBeenCalledTimes(1);
    const [command, options] = fake.mock.calls[0] as [
      ConverseCommand,
      { abortSignal?: AbortSignal },
    ];
    const input = command.input;
    expect(input.modelId).toBe(DEFAULT_MODEL_ID);
    expect(input.inferenceConfig?.maxTokens).toBe(JUDGE_MAX_TOKENS);
    expect(JUDGE_MAX_TOKENS).toBe(200);
    expect(input.system?.[0]?.text).toBe(JUDGE_SYSTEM_PROMPT);
    const content = input.messages?.[0]?.content ?? [];
    expect(content[0]?.text).toContain('a lovely cat');
    const images = content.flatMap((block) => (block.image ? [block.image] : []));
    expect(images).toHaveLength(3);
    for (const [i, image] of images.entries()) {
      expect(image.format).toBe('png');
      expect(Buffer.from(image.source?.bytes as Uint8Array).toString('base64')).toBe(
        (IMAGES[i] as { imageData: string }).imageData,
      );
    }
    expect(content.filter((b) => b.text?.startsWith('Picture ')).map((b) => b.text)).toEqual([
      'Picture 1:',
      'Picture 2:',
      'Picture 3:',
    ]);
    // ids and roomId are not given to the model
    expect(JSON.stringify(input.messages)).not.toContain('d-a');
    expect(JSON.stringify(input)).not.toContain('room-secret-1');
    expect(options.abortSignal).toBeInstanceOf(AbortSignal);
  });
  it('uses the model id it is given', async () => {
    const { judge, fake } = setup(async () => reply('{"pick":1,"reason":"x"}'), {
      modelId: 'amazon.nova-pro-v1:0',
    });
    await judge.judge(INPUT);
    expect((fake.mock.calls[0]?.[0] as ConverseCommand).input.modelId).toBe('amazon.nova-pro-v1:0');
  });
});

describe('BedrockAiJudge: answers that make it fail (ok: false, no exception)', () => {
  it.each([
    ['not JSON', 'I think the second one.'],
    ['empty', ''],
    ['pick 0', '{"pick": 0, "reason": "x"}'],
    ['pick over the range', '{"pick": 4, "reason": "x"}'],
    ['pick negative', '{"pick": -1, "reason": "x"}'],
    ['pick not an integer', '{"pick": 1.5, "reason": "x"}'],
    ['pick as a string', '{"pick": "1", "reason": "x"}'],
    ['pick missing', '{"reason": "x"}'],
    ['reason missing', '{"pick": 1}'],
    ['reason empty', '{"pick": 1, "reason": ""}'],
    ['reason blank', '{"pick": 1, "reason": " \\n "}'],
    ['reason not a string', '{"pick": 1, "reason": 3}'],
    ['unsafe', '{"unsafe": true}'],
    ['unsafe with a pick', '{"unsafe": true, "pick": 1, "reason": "x"}'],
    ['an array', '[1, 2]'],
  ])('%s', async (_name, text) => {
    const { judge } = answering(text);
    expect(await judge.judge(INPUT)).toEqual({ ok: false });
  });
  it('a response without text', async () => {
    const { judge } = setup(async () => ({
      output: { message: { role: 'assistant', content: [] } },
      $metadata: {},
      stopReason: 'end_turn',
      usage: { inputTokens: 1, outputTokens: 0, totalTokens: 1 },
      metrics: { latencyMs: 1 },
    }));
    expect(await judge.judge(INPUT)).toEqual({ ok: false });
  });
  it('no images: does not call the model', async () => {
    const { judge, fake } = answering('{"pick":1,"reason":"x"}');
    expect(await judge.judge({ ...INPUT, images: [] })).toEqual({ ok: false });
    expect(fake).not.toHaveBeenCalled();
  });
  it('an error from the client', async () => {
    const { judge } = setup(async () => {
      throw Object.assign(new Error('boom'), { name: 'ThrottlingException' });
    });
    expect(await judge.judge(INPUT)).toEqual({ ok: false });
  });
});

describe('BedrockAiJudge: reason', () => {
  it('is cut to MAX_AI_TEXT_LENGTH characters on one line', async () => {
    const { judge } = answering(JSON.stringify({ pick: 1, reason: `${'a'.repeat(80)}` }));
    const result = await judge.judge(INPUT);
    expect(result.ok && [...result.reason].length).toBe(MAX_AI_TEXT_LENGTH);
  });
  it('Property 22: ok is true only for an integer pick in range and a non-empty reason', () => {
    fc.assert(
      fc.property(
        fc.oneof(fc.integer({ min: -3, max: 6 }), fc.double(), fc.string(), fc.constant(null)),
        fc.oneof(fc.string(), fc.integer(), fc.constant(null)),
        fc.boolean(),
        (pick, reason, unsafe) => {
          const result = toJudgeResult(
            { pick, reason, ...(unsafe ? { unsafe: true } : {}) },
            IMAGES,
          );
          const valid =
            !unsafe &&
            typeof pick === 'number' &&
            Number.isInteger(pick) &&
            pick >= 1 &&
            pick <= 3 &&
            typeof reason === 'string' &&
            reason.replace(/\s+/g, ' ').trim() !== '';
          if (!result.ok) return !valid;
          return (
            valid &&
            !result.reason.includes('\n') &&
            [...result.reason].length <= MAX_AI_TEXT_LENGTH &&
            result.winnerId === (IMAGES[(pick as number) - 1] as { id: string }).id
          );
        },
      ),
      { numRuns: 300 },
    );
  });
});

describe('BedrockAiJudge: time limit and retries', () => {
  it('the default limit is 8 seconds; a call that does not return fails at 8 seconds, once', async () => {
    expect(JUDGE_TIMEOUT_MS).toBe(8000);
    vi.useFakeTimers();
    let signal: AbortSignal | undefined;
    const { judge, fake, logs } = setup((_command, options) => {
      signal = options?.abortSignal;
      return new Promise<ConverseCommandOutput>(() => undefined);
    });
    const pending = judge.judge(INPUT);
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
    const { judge, fake } = setup(async () => {
      throw new Error('fail');
    });
    await judge.judge(INPUT);
    expect(fake).toHaveBeenCalledTimes(1);
  });
});

describe('BedrockAiJudge: logs', () => {
  it('writes one ai_judge_call line with ok, latencyMs and roomId; never the images, theme or reason', async () => {
    const { judge, logs } = answering('{"pick": 2, "reason": "Super secret reason"}');
    await judge.judge(INPUT);
    expect(logs).toHaveLength(1);
    const line = JSON.parse(logs[0] as string) as Record<string, unknown>;
    expect(line).toMatchObject({ type: 'ai_judge_call', ok: true, roomId: 'room-secret-1' });
    expect(typeof line['latencyMs']).toBe('number');
    for (const secret of [
      IMAGES[0]?.imageData,
      IMAGES[1]?.imageData,
      'lovely cat',
      'secret reason',
    ]) {
      expect(logs.join('\n')).not.toContain(secret as string);
    }
  });
  it('a failed call logs the error name only', async () => {
    const { judge, logs } = setup(async () => {
      throw Object.assign(new Error('has a lovely cat inside'), { name: 'AccessDeniedException' });
    });
    await judge.judge(INPUT);
    expect(JSON.parse(logs[0] as string)).toMatchObject({
      type: 'ai_judge_call',
      ok: false,
      level: 'error',
      errorName: 'AccessDeniedException',
    });
    expect(logs[0]).not.toContain('lovely cat');
  });
  it('a failing logger does not change the result', async () => {
    const judge = new BedrockAiJudge({
      client: { send: async () => reply('{"pick":1,"reason":"ok"}') },
      log: () => {
        throw new Error('log failed');
      },
    });
    expect(await judge.judge(INPUT)).toMatchObject({ ok: true });
  });
});
