import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// ai-host の境界を、ソースの文字列で検査する(画面に絵のデータを入れない、RoomService を直接作らない、
// テストで本物の Bedrock を呼ばない、core に AWS SDK を入れない)。

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SKIP_DIRS = new Set(['node_modules', 'dist', 'cdk.out', 'coverage', '.git']);

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return SKIP_DIRS.has(entry.name) ? [] : walk(full);
    return [full];
  });
}

const rel = (file: string): string => path.relative(root, file).split(path.sep).join('/');
const read = (relative: string): string => readFileSync(path.join(root, relative), 'utf8');
const isTest = (file: string): boolean => /\.test\.(ts|tsx)$/.test(file);
const isSource = (file: string): boolean => /\.(ts|tsx)$/.test(file);

/** コメントを取り除く(コメントの中の言葉で、検査が間違えないように) */
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
}

const filesUnder = (dir: string): string[] => walk(path.join(root, dir)).filter(isSource);

describe('ai-host boundaries', () => {
  it('① the main entry of packages/core and apps/web do not reach bot-drawings (it stays out of the web bundle)', () => {
    expect(stripComments(read('packages/core/src/index.ts'))).not.toMatch(/bot-drawings/);
    const webFiles = filesUnder('apps/web/src');
    expect(webFiles.length).toBeGreaterThan(0);
    for (const file of webFiles) {
      expect(stripComments(readFileSync(file, 'utf8')), rel(file)).not.toMatch(/bot-drawings/);
    }
  });

  it('② packages/core exports ./bot-drawings (types, import, default) and keeps . and ./testing', () => {
    const pkg = JSON.parse(read('packages/core/package.json')) as {
      exports: Record<string, Record<string, string>>;
    };
    expect(pkg.exports['./bot-drawings']).toEqual({
      types: './dist/bot-drawings/index.d.ts',
      import: './dist/bot-drawings/index.js',
      default: './dist/bot-drawings/index.js',
    });
    expect(Object.keys(pkg.exports)).toEqual(expect.arrayContaining(['.', './testing']));
    // メインの入口の出力は、サブパスを指さない
    expect(JSON.stringify(pkg.exports['.'])).not.toMatch(/bot-drawings/);
  });

  it('③ the local server and the Lambda handler get their RoomService only from createBotRoomServices', () => {
    const sources = [...filesUnder('apps/local-server/src'), ...filesUnder('backend/lambdas/src')]
      .filter((file) => !isTest(file))
      .map((file) => ({ file: rel(file), code: stripComments(readFileSync(file, 'utf8')) }));
    expect(sources.length).toBeGreaterThan(0);
    for (const { file, code } of sources) {
      expect(code, file).not.toMatch(/new\s+RoomService\s*\(/);
      expect(code, file).not.toMatch(/new\s+BotService\s*\(/);
    }
    for (const entry of ['apps/local-server/src/server.ts', 'backend/lambdas/src/handler.ts']) {
      expect(stripComments(read(entry)), entry).toMatch(/createBotRoomServices\s*\(/);
    }
  });

  it('④ no test calls the real Amazon Bedrock (tests use a fake send, or only create a client)', () => {
    const testFiles = ['apps', 'packages', 'backend', 'infra', 'tests']
      .flatMap((dir) => filesUnder(dir))
      .filter(isTest)
      .filter((file) => rel(file) !== 'tests/repo/ai-host-boundaries.test.ts');
    expect(testFiles.length).toBeGreaterThan(10);
    // 本物のクライアントを作ってよいのは、設定(maxAttempts)を読むだけのこのテストだけ
    const MAY_CREATE_CLIENT = 'backend/lambdas/src/ai/create-bedrock-client.test.ts';
    const offenders: string[] = [];
    for (const file of testFiles) {
      const code = stripComments(readFileSync(file, 'utf8'));
      const where = rel(file);
      // 値としての import(型だけの import type は、実行時に何も読まない)
      const valueImport =
        /^import\s+(?!type\b)[^;]*from\s+['"]@aws-sdk\/client-bedrock-runtime['"]/m.test(code) ||
        /require\(\s*['"]@aws-sdk\/client-bedrock-runtime['"]/.test(code) ||
        /await\s+import\(\s*['"]@aws-sdk\/client-bedrock-runtime['"]/.test(code);
      if (valueImport && where !== MAY_CREATE_CLIENT) offenders.push(`${where}: value import`);
      if (/new\s+BedrockRuntimeClient\s*\(/.test(code) && where !== MAY_CREATE_CLIENT) {
        offenders.push(`${where}: new BedrockRuntimeClient`);
      }
      // 本物の createBedrockClient() の結果に send を呼ばない
      if (/createBedrockClient\s*\(\s*\)/.test(code) && /\.send\s*\(/.test(code)) {
        if (!/vi\.(doMock|mock)\(/.test(code))
          offenders.push(`${where}: createBedrockClient() and send`);
      }
    }
    // 例外のテストは、クライアントを作って設定を読むだけで、send を呼ばない
    expect(stripComments(read(MAY_CREATE_CLIENT))).not.toMatch(/\.send\s*\(/);
    expect(offenders).toEqual([]);
  });

  it('⑤ packages/core has no AWS SDK (not in package.json, not in the code)', () => {
    const pkg = JSON.parse(read('packages/core/package.json')) as Record<string, unknown>;
    const names = [
      'dependencies',
      'devDependencies',
      'peerDependencies',
      'optionalDependencies',
    ].flatMap((key) => Object.keys((pkg[key] as Record<string, string> | undefined) ?? {}));
    expect(names.filter((name) => name.startsWith('@aws-sdk/') || name.startsWith('aws-'))).toEqual(
      [],
    );
    for (const file of filesUnder('packages/core/src').concat(
      filesUnder('packages/core/scripts'),
    )) {
      expect(stripComments(readFileSync(file, 'utf8')), rel(file)).not.toMatch(/@aws-sdk\//);
    }
  });
});
