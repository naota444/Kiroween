import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

describe('lambdas 入口', () => {
  const original = process.env['TABLE_NAME'];

  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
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
