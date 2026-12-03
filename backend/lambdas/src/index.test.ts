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

describe('lambdas 入口: AI の組み立て', () => {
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
    const { MockAiJudge, MockAiWordReader } = await import('@doodle-nearby/core');
    const { BOT_DRAWINGS } = await import('@doodle-nearby/core/bot-drawings');
    const { BedrockAiJudge } = await import('./ai/bedrock-ai-judge.js');
    const { BedrockAiWordReader } = await import('./ai/bedrock-ai-word-reader.js');
    return {
      deps,
      createBedrockClient,
      createWsHandler,
      MockAiJudge,
      MockAiWordReader,
      BedrockAiJudge,
      BedrockAiWordReader,
      BOT_DRAWINGS,
    };
  }

  it('AI 司会者は渡さない(プレイテスト 4)。AI_MODE が bedrock でも、ほかの値でも', async () => {
    for (const mode of [undefined, 'mock', '', 'Bedrock', 'bedrock ', 'true', 'bedrock']) {
      vi.resetModules();
      const { deps } = await load({ AI_MODE: mode });
      expect(deps.aiHost, String(mode)).toBeUndefined();
    }
  });
  it('AI_MODE が bedrock でなければ、Bedrock のクライアントを作らない。審査員と読み取りは Mock', async () => {
    for (const mode of [undefined, 'mock', '', 'Bedrock', 'bedrock ', 'true']) {
      vi.resetModules();
      const { deps, createBedrockClient, MockAiJudge, MockAiWordReader } = await load({
        AI_MODE: mode,
      });
      expect(createBedrockClient, String(mode)).not.toHaveBeenCalled();
      expect(deps.aiJudge).toBeInstanceOf(MockAiJudge);
      expect(deps.aiWordReader).toBeInstanceOf(MockAiWordReader);
    }
  });
  it('AI_MODE が bedrock なら、審査員と読み取りが Bedrock で、クライアントは1回だけ作る', async () => {
    const { deps, createBedrockClient, createWsHandler, BedrockAiJudge, BedrockAiWordReader } =
      await load({ AI_MODE: 'bedrock' });
    expect(deps.aiJudge).toBeInstanceOf(BedrockAiJudge);
    expect(deps.aiWordReader).toBeInstanceOf(BedrockAiWordReader);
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
