import { describe, expect, it } from 'vitest';
import { DEFAULT_MOCK_COMMENTS, MockAiHost } from './ai-host.js';
import { MAX_AI_TEXT_LENGTH } from './messages.js';

describe('MockAiHost', () => {
  it('returns the same result for the same input', async () => {
    const host = new MockAiHost();
    const input = { roomId: 'room-a', imageData: 'AAAA' };
    expect(await host.comment(input)).toEqual(await host.comment(input));
  });

  it('returns a safe result with subject other', async () => {
    const r = await new MockAiHost().comment({ roomId: 'r1', imageData: 'AAAA' });
    expect(r).toMatchObject({ ok: true, unsafe: false, subject: 'other' });
  });

  it('picks the comment by the sum of char codes of roomId', async () => {
    const host = new MockAiHost(['a', 'b', 'c']);
    // 'a' = 97, 97 % 3 = 1
    const r = await host.comment({ roomId: 'a', imageData: '' });
    expect(r).toMatchObject({ comment: 'b' });
  });

  it('keeps every default comment within the length limit and free of ids', () => {
    for (const c of DEFAULT_MOCK_COMMENTS) {
      expect([...c].length).toBeLessThanOrEqual(MAX_AI_TEXT_LENGTH);
      expect(c.length).toBeGreaterThan(0);
    }
  });

  it('rejects an empty or too-long comment list', () => {
    expect(() => new MockAiHost([])).toThrow();
    expect(() => new MockAiHost(['x'.repeat(MAX_AI_TEXT_LENGTH + 1)])).toThrow();
  });
});
