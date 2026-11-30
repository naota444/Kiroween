import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { generateBotDrawings } from './generate-bot-drawings.js';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

describe('src/bot-drawings (generated files)', () => {
  // PNG や manifest.json だけを直して、npm run gen:bot-drawings -w packages/core を忘れると落ちる
  it('equals what the generator makes from assets/bot-drawings now', () => {
    const { generatedTs, indexTs } = generateBotDrawings(
      path.join(packageRoot, 'assets', 'bot-drawings'),
    );
    const committed = (name: string): string =>
      readFileSync(path.join(packageRoot, 'src', 'bot-drawings', name), 'utf8');
    expect(committed('generated.ts')).toBe(generatedTs);
    expect(committed('index.ts')).toBe(indexTs);
  });
});
