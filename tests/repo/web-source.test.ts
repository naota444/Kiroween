import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const WEB_SRC = join(import.meta.dirname, '../../apps/web/src');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

describe('apps/web のソース', () => {
  it('他人の文字を HTML として差し込む書き方(dangerouslySetInnerHTML、innerHTML)がない', () => {
    const files = sourceFiles(WEB_SRC);
    expect(files.length).toBeGreaterThan(10);
    for (const file of files) {
      expect(readFileSync(file, 'utf8'), file).not.toMatch(/dangerouslySetInnerHTML|\.innerHTML/);
    }
  });
  it('textarea と contenteditable を使わない', () => {
    for (const file of sourceFiles(WEB_SRC)) {
      expect(readFileSync(file, 'utf8'), file).not.toMatch(
        /<textarea|contenteditable\s*=|contentEditable\s*=/,
      );
    }
  });
});
