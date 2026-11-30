import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HandlerDeps } from './handler.js';

describe('lambdas 入口', () => {
  const original = process.env['TABLE_NAME'];
  beforeEach(() => {
    vi.resetModules();
  });
  afterEach(() => {
    vi.doUnmock('./handler.js');
    vi.doUnmock('./ai/create-bedrock-client.js');
    vi.unstubAllEnvs();
    if (original === undefined) delete process.env['TABLE_NAME'];
    else process.env['TABLE_NAME'] = original;
  });

  it('TABLE_NAME が未設定なら、起動時に名前入りのエラーで失敗する', async () => {
    delete process.env['TABLE_NAME'];
    await expect(import('./index.js')).rejects.toThrow(/TABLE_NAME/);
  });

  it('TABLE_NAME があれば handler 関数を公開する', async () => {
    process.env['TABLE_NAME'] = 'test-table';
    const mod = await import('./index.js');
    expect(typeof mod.handler).toBe('function');
  });
});

describe('lambdas 入口: AI 司会者の組み立て', () => {
  const original = process.env['TABLE_NAME'];
  beforeEach(() => {
    vi.resetModules();
    process.env['TABLE_NAME'] = 'test-table';
  });
  afterEach(() => {
    vi.doUnmock('./handler.js');
    vi.doUnmock('./ai/create-bedrock-client.js');
    vi.unstubAllEnvs();
    if (original === undefined) delete process.env['TABLE_NAME'];
    else process.env['TABLE_NAME'] = original;
  });

  /** ハンドラーの組み立てを横取りして、渡された deps と、Bedrock のクライアントを作った回数を返す */
  async function load(env: Record<string, string | undefined>) {
    // undefined を渡すと、その環境変数は未設定になる
    for (const key of ['AI_MODE', 'AI_MODEL_ID', 'AI_DAILY_CAP']) vi.stubEnv(key, env[key]);
    const createWsHandler = vi.fn<(deps: HandlerDeps) => () => Promise<{ statusCode: number }>>(
      () => async () => ({
        statusCode: 200,
      }),
    );
    // AWS は呼ばない。クライアントは send を持つだけの偽物
    const createBedrockClient = vi.fn(() => ({ send: vi.fn() }));
    vi.doMock('./handler.js', () => ({ createWsHandler }));
    vi.doMock('./ai/create-bedrock-client.js', () => ({ createBedrockClient }));
    await import('./index.js');
    const deps = createWsHandler.mock.calls[0]?.[0] as HandlerDeps;
    // vi.resetModules のあとなので、クラスとデータは、index.ts と同じモジュールの世代から取る
    const { MockAiHost } = await import('@doodle-nearby/core');
    const { BOT_DRAWINGS } = await import('@doodle-nearby/core/bot-drawings');
    const { BedrockAiHost } = await import('./ai/bedrock-ai-host.js');
    return { deps, createBedrockClient, createWsHandler, MockAiHost, BedrockAiHost, BOT_DRAWINGS };
  }

  it('AI_MODE が未設定なら MockAiHost で、Bedrock のクライアントを作らない', async () => {
    const { deps, createBedrockClient, MockAiHost } = await load({});
    expect(deps.aiHost).toBeInstanceOf(MockAiHost);
    expect(createBedrockClient).not.toHaveBeenCalled();
  });

  it.each(['mock', '', 'Bedrock', 'bedrock ', 'true'])(
    'AI_MODE が %j なら MockAiHost で、Bedrock のクライアントを作らない',
    async (mode) => {
      const { deps, createBedrockClient, MockAiHost } = await load({ AI_MODE: mode });
      expect(deps.aiHost).toBeInstanceOf(MockAiHost);
      expect(createBedrockClient).not.toHaveBeenCalled();
    },
  );

  it('AI_MODE が bedrock なら BedrockAiHost で、クライアントを起動時に1回だけ作る', async () => {
    const { deps, createBedrockClient, createWsHandler, BedrockAiHost } = await load({
      AI_MODE: 'bedrock',
    });
    expect(deps.aiHost).toBeInstanceOf(BedrockAiHost);
    expect(createBedrockClient).toHaveBeenCalledTimes(1);
    expect(createWsHandler).toHaveBeenCalledTimes(1); // イベントごとには作らない
  });

  it('日次の上限は AI_DAILY_CAP から読み、不正な値なら既定の 2,000 にする。間隔は 20 秒', async () => {
    expect((await load({})).deps.aiLimits).toEqual({ windowMs: 20_000, dailyCap: 2000 });
    vi.resetModules();
    expect((await load({ AI_DAILY_CAP: '5' })).deps.aiLimits).toEqual({
      windowMs: 20_000,
      dailyCap: 5,
    });
    vi.resetModules();
    expect((await load({ AI_DAILY_CAP: '0' })).deps.aiLimits?.dailyCap).toBe(0);
    for (const bad of ['abc', '-1', '1.5', '100001', '']) {
      vi.resetModules();
      expect((await load({ AI_DAILY_CAP: bad })).deps.aiLimits?.dailyCap).toBe(2000);
    }
  });

  it('ボットの事前の絵は @doodle-nearby/core/bot-drawings の BOT_DRAWINGS を渡す', async () => {
    const { deps, BOT_DRAWINGS } = await load({});
    expect(deps.preparedDrawings).toBe(BOT_DRAWINGS);
    expect(deps.preparedDrawings.length).toBeGreaterThanOrEqual(8);
  });
});
