import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (relative: string): string =>
  readFileSync(new URL(`../../${relative}`, import.meta.url), 'utf8');

describe('スモークテストのスクリプト', () => {
  it('ルートの scripts に smoke がある', () => {
    const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
    expect(pkg.scripts['smoke']).toBe('tsx tests/smoke/run.ts');
  });

  it('npm test(Vitest)の対象に入らない', () => {
    const config = read('tests/vitest.config.ts');
    expect(config).toContain("include: ['repo/**/*.test.ts']");
    expect(config).not.toContain('smoke');
  });

  it('CI と CD のワークフローから呼ばれない', () => {
    for (const file of ['.github/workflows/ci.yml', '.github/workflows/cd.yml']) {
      expect(read(file), file).not.toMatch(/smoke/i);
    }
  });
});
