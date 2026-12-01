import { readFileSync } from 'node:fs';
import { BedrockRuntimeClient } from '@aws-sdk/client-bedrock-runtime';
import { describe, expect, it } from 'vitest';
import { createBedrockClient } from './create-bedrock-client.js';

// AWS は呼ばない。クライアントを作って、設定を読むだけ。
describe('createBedrockClient', () => {
  it('turns off the SDK retries (maxAttempts is 1)', async () => {
    const client = createBedrockClient();
    try {
      expect(client).toBeInstanceOf(BedrockRuntimeClient);
      expect(await client.config.maxAttempts()).toBe(1);
    } finally {
      client.destroy();
    }
  });

  it('would retry without that setting: the SDK default is 3 attempts', async () => {
    const client = new BedrockRuntimeClient({});
    try {
      expect(await client.config.maxAttempts()).toBe(3);
    } finally {
      client.destroy();
    }
  });

  it('does not put a Region in the code (the Region comes from the environment)', () => {
    const source = readFileSync(new URL('./create-bedrock-client.ts', import.meta.url), 'utf8');
    const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    expect(code).not.toMatch(/region/i);
    expect(code).not.toMatch(/\b(?:af|ap|ca|eu|il|me|mx|sa|us)-[a-z]+-\d\b/);
  });
});
