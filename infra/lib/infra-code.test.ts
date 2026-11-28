import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { REGION_NAME_PATTERN } from './test-app.js';

const infraDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return sourceFiles(full);
    return e.name.endsWith('.ts') && !e.name.endsWith('.test.ts') && e.name !== 'test-app.ts'
      ? [full]
      : [];
  });
}

describe('インフラのコード', () => {
  const files = [
    ...sourceFiles(path.join(infraDir, 'lib')),
    ...sourceFiles(path.join(infraDir, 'bin')),
  ];

  it('Region 名をコードに書いていない', () => {
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      expect(readFileSync(file, 'utf8'), file).not.toMatch(REGION_NAME_PATTERN);
    }
  });

  it('Lambda@Edge と StackSets を使っていない', () => {
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      expect(text, file).not.toMatch(/EdgeFunction|edgeLambdas|StackSet/);
    }
  });
});
