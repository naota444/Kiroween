import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// 段階 13: 拡大表示の中の答えの一覧は、指とホイールでスクロールできる。絵と背景はタッチを受けないまま(判断 48)
const gameCss = readFileSync(path.resolve(process.cwd(), 'apps/web/src/styles/game.css'), 'utf8');

function block(selector: string): string {
  const i = gameCss.indexOf(`\n${selector} {`);
  expect(i, selector).toBeGreaterThanOrEqual(0);
  return gameCss.slice(i, gameCss.indexOf('}', i));
}

describe('拡大表示の中の答えの一覧(要件 10.11)', () => {
  it('一覧はタッチとホイールを受けて、縦にスクロールする', () => {
    const footer = block('.enlarged__footer');
    expect(footer).toMatch(/overflow-y: auto/);
    expect(footer).toMatch(/pointer-events: auto/);
    expect(footer).toMatch(/touch-action: pan-y/);
    expect(footer).toMatch(/overscroll-behavior: contain/);
  });

  it('拡大表示そのもの(絵と背景)は、今までどおりタッチを受けない', () => {
    expect(block('.enlarged')).toMatch(/pointer-events: none/);
    expect(block('.enlarged__frame')).not.toMatch(/pointer-events/);
  });
});
