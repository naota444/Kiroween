import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// jsdom はメディアクエリもレイアウトも計算しないので、styles.css の文字列を検査する。
// 見た目の確認(PC の横長の画面、スマホの縦・横)は、ブラウザで目視する(tasks.md 6.5)。
const css = readFileSync(
  path.join(path.dirname(fileURLToPath(import.meta.url)), 'styles.css'),
  'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');

type Block = { prelude: string; body: string };

/** 波括弧の対応を見て、最上位の `前置き { 本体 }` を取り出す */
function topLevelBlocks(source: string): Block[] {
  const blocks: Block[] = [];
  let depth = 0;
  let preludeStart = 0;
  let bodyStart = 0;
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === '{') {
      if (depth === 0) {
        bodyStart = i + 1;
      }
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        blocks.push({
          prelude: source.slice(preludeStart, bodyStart - 1).trim(),
          body: source.slice(bodyStart, i),
        });
        preludeStart = i + 1;
      }
    } else if (ch === ';' && depth === 0) {
      preludeStart = i + 1; // @import など
    }
  }
  return blocks;
}

const blocks = topLevelBlocks(css);
const mediaBlocks = blocks.filter((b) => b.prelude.startsWith('@media'));
const plainRules = blocks.filter((b) => !b.prelude.startsWith('@'));
const ruleFor = (selector: string): Block | undefined =>
  plainRules.find((b) => b.prelude.replace(/\s+/g, ' ') === selector);

describe('styles.css: landscape message and PC layout', () => {
  it('shows the landscape message only for touch devices in landscape', () => {
    const landscape = mediaBlocks.filter((b) => b.prelude.includes('orientation: landscape'));
    expect(landscape).toHaveLength(1);
    expect(landscape[0]?.prelude).toBe('@media (orientation: landscape) and (pointer: coarse)');
    expect(landscape[0]?.body).toMatch(/\.landscape-warning\s*\{[^}]*display:\s*flex/);
  });

  it('hides the landscape message by default, and nowhere else turns it on', () => {
    expect(ruleFor('.landscape-warning')?.body).toMatch(/display:\s*none/);
    const outside = plainRules.filter((b) => b.prelude.includes('landscape-warning'));
    expect(outside).toHaveLength(1);
    for (const block of mediaBlocks) {
      if (block.prelude.includes('pointer: coarse')) continue;
      expect(block.body).not.toContain('landscape-warning');
    }
  });

  it('keeps the screen portrait-shaped (up to 430px) and centered on a wide screen', () => {
    const app = ruleFor('.app');
    expect(app?.body).toMatch(/max-width:\s*430px/);
    expect(app?.body).toMatch(/margin:\s*0 auto/);
    expect(app?.body).toMatch(/width:\s*100%/);
  });

  it('keeps the themed color around the screen', () => {
    const page = plainRules.find((b) => b.prelude.replace(/\s+/g, ' ') === 'html, body');
    expect(page?.body).toMatch(/background:\s*var\(--shell\)/);
  });
});
