import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { format, resolveConfig } from 'prettier';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makePngBytes } from '../src/bot-test-support.js';
import type { AiHostSubject } from '../src/ai-host.js';
import {
  BOT_SUBJECTS,
  BotDrawingsError,
  generateBotDrawings,
  run,
} from './generate-bot-drawings.js';

let dir: string;

beforeEach(() => {
  // リポジトリの assets には何も足さず、テストごとの一時ディレクトリを使う
  dir = mkdtempSync(path.join(tmpdir(), 'bot-drawings-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

function put(name: string, bytes: Buffer): void {
  writeFileSync(path.join(dir, name), bytes);
}

function manifest(entries: Record<string, string>): void {
  writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(entries));
}

describe('generateBotDrawings', () => {
  it('turns PNGs and the manifest into BOT_DRAWINGS, in file name order', () => {
    const cat = makePngBytes(8, 8);
    const house = makePngBytes(16, 8);
    put('002.png', house);
    put('001.png', cat);
    manifest({ '002.png': 'house', '001.png': 'cat' }); // manifest の順序は結果に影響しない
    const { generatedTs, indexTs } = generateBotDrawings(dir);
    expect(indexTs).toBe("export { BOT_DRAWINGS } from './generated.js';\n");
    const first = generatedTs.indexOf(cat.toString('base64'));
    const second = generatedTs.indexOf(house.toString('base64'));
    expect(first).toBeGreaterThan(-1);
    expect(second).toBeGreaterThan(first);
    expect(generatedTs).toContain("subject: 'cat'");
    expect(generatedTs).toContain("subject: 'house'");
  });

  it('is deterministic', () => {
    put('001.png', makePngBytes(8, 8));
    put('002.png', makePngBytes(9, 9));
    manifest({ '001.png': 'sun', '002.png': 'star' });
    expect(generateBotDrawings(dir)).toEqual(generateBotDrawings(dir));
  });

  it('writes an empty list when there are no drawings yet', () => {
    manifest({});
    expect(generateBotDrawings(dir).generatedTs).toContain(
      'BOT_DRAWINGS: readonly BotDrawingAsset[] = [];',
    );
  });

  it('produces text that Prettier would not change (so npm run lint passes)', async () => {
    put('001.png', makePngBytes(8, 8));
    put('002.png', makePngBytes(40, 40, { noise: true }));
    manifest({ '001.png': 'cat', '002.png': 'fish' });
    const config = (await resolveConfig(path.join(process.cwd(), 'x.ts'))) ?? {};
    for (const source of [generateBotDrawings(dir).generatedTs, generateBotDrawings(dir).indexTs]) {
      expect(await format(source, { ...config, parser: 'typescript' })).toBe(source);
    }
    rmSync(path.join(dir, '002.png'));
    // 1 行の長さが 100 文字の前後になる大きさでも、書式が変わらない
    for (let width = 1; width <= 24; width += 1) {
      put('001.png', makePngBytes(width, 8));
      manifest({ '001.png': 'cat' });
      const text = generateBotDrawings(dir).generatedTs;
      expect(await format(text, { ...config, parser: 'typescript' })).toBe(text);
    }
    manifest({});
    rmSync(path.join(dir, '001.png'));
    const empty = generateBotDrawings(dir).generatedTs;
    expect(await format(empty, { ...config, parser: 'typescript' })).toBe(empty);
  });

  it('rejects a picture wider or taller than 512 px', () => {
    put('001.png', makePngBytes(513, 8));
    manifest({ '001.png': 'cat' });
    expect(() => generateBotDrawings(dir)).toThrow(/001\.png: 513x8 px/);
    put('001.png', makePngBytes(8, 513));
    expect(() => generateBotDrawings(dir)).toThrow(/001\.png: 8x513 px/);
  });

  it('accepts exactly 512 px', () => {
    put('001.png', makePngBytes(512, 512));
    manifest({ '001.png': 'cat' });
    expect(() => generateBotDrawings(dir)).not.toThrow();
  });

  it('rejects a picture whose base64 is longer than 30,000 characters', () => {
    put('001.png', makePngBytes(512, 512, { noise: true })); // 圧縮できず、約 32KB
    manifest({ '001.png': 'cat' });
    expect(() => generateBotDrawings(dir)).toThrow(
      /001\.png: \d+ base64 characters; the limit is 30000/,
    );
  });

  it('rejects a PNG that is not listed in the manifest', () => {
    put('001.png', makePngBytes());
    put('002.png', makePngBytes());
    manifest({ '001.png': 'cat' });
    expect(() => generateBotDrawings(dir)).toThrow(/not listed in manifest\.json: 002\.png/);
  });

  it('rejects a manifest entry that has no file', () => {
    put('001.png', makePngBytes());
    manifest({ '001.png': 'cat', '002.png': 'dog' });
    expect(() => generateBotDrawings(dir)).toThrow(/no such file: 002\.png/);
  });

  it('rejects a file that is not a PNG', () => {
    put('001.png', Buffer.from('this is not a png, just some text that is long enough'));
    manifest({ '001.png': 'cat' });
    expect(() => generateBotDrawings(dir)).toThrow(/001\.png: not a PNG file/);
  });

  it.each(['other', 'unicorn', ''])('rejects the subject %j', (subject) => {
    put('001.png', makePngBytes());
    manifest({ '001.png': subject });
    expect(() => generateBotDrawings(dir)).toThrow(/use one of cat, dog/);
  });

  it('rejects a missing or broken manifest', () => {
    expect(() => generateBotDrawings(dir)).toThrow(/manifest\.json cannot be read/);
    writeFileSync(path.join(dir, 'manifest.json'), '[1, 2]');
    expect(() => generateBotDrawings(dir)).toThrow(BotDrawingsError);
    writeFileSync(path.join(dir, 'manifest.json'), '{ not json');
    expect(() => generateBotDrawings(dir)).toThrow(/manifest\.json cannot be read/);
  });

  it('rejects a manifest key that is a path', () => {
    manifest({ '../001.png': 'cat' });
    expect(() => generateBotDrawings(dir)).toThrow(/not a PNG file name/);
  });
});

describe('run', () => {
  it('writes generated.ts and index.ts and returns 0', () => {
    put('001.png', makePngBytes());
    manifest({ '001.png': 'cat' });
    const out = path.join(dir, 'out', 'nested');
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    expect(run({ assetsDir: dir, outDir: out })).toBe(0);
    expect(readFileSync(path.join(out, 'generated.ts'), 'utf8')).toContain("subject: 'cat'");
    expect(readFileSync(path.join(out, 'index.ts'), 'utf8')).toContain("from './generated.js'");
  });

  it('returns 1, prints the reason and writes nothing when the input is invalid', () => {
    put('001.png', makePngBytes(513, 8));
    manifest({ '001.png': 'cat' });
    const out = path.join(dir, 'out');
    mkdirSync(out);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(run({ assetsDir: dir, outDir: out })).toBe(1);
    expect(error).toHaveBeenCalledWith(expect.stringContaining('513x8'));
    expect(() => readFileSync(path.join(out, 'generated.ts'))).toThrow();
  });
});

describe('BOT_SUBJECTS', () => {
  // AiHostSubject に主題を足すと、ここがコンパイルエラーになる(足し忘れを防ぐ)
  const ALL: Record<Exclude<AiHostSubject, 'other'>, true> = {
    cat: true,
    dog: true,
    house: true,
    tree: true,
    sun: true,
    flower: true,
    fish: true,
    car: true,
    star: true,
    heart: true,
    face: true,
    umbrella: true,
    balloon: true,
    apple: true,
    bird: true,
    rocket: true,
  };

  it('has every subject except "other"', () => {
    expect([...BOT_SUBJECTS].sort()).toEqual(Object.keys(ALL).sort());
  });

  it.each(['umbrella', 'balloon', 'apple', 'bird', 'rocket'])(
    'accepts the subject %s in manifest.json',
    (subject) => {
      put('001.png', makePngBytes());
      manifest({ '001.png': subject });
      expect(generateBotDrawings(dir).generatedTs).toContain(`subject: '${subject}'`);
    },
  );
});
