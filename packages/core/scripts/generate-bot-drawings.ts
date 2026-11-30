// ボットの事前の絵を、assets/bot-drawings/ の PNG と manifest.json から base64 の定数にする。
// 使い方: npm run gen:bot-drawings -w packages/core
// 出力(src/bot-drawings/generated.ts と index.ts)は手で編集せず、コミットする。
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { AiHostSubject } from '../src/ai-host.js';
import { MAX_IMAGE_DATA_CHARS, MAX_IMAGE_SIDE_PX } from '../src/messages.js';

/** manifest.json に書ける主題。AiHostSubject から 'other' を除いたもの */
export const BOT_SUBJECTS = [
  'cat',
  'dog',
  'house',
  'tree',
  'sun',
  'flower',
  'fish',
  'car',
  'star',
  'heart',
  'face',
  'umbrella',
  'balloon',
  'apple',
  'bird',
  'rocket',
] as const satisfies readonly Exclude<AiHostSubject, 'other'>[];

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** 入力が決まりに合わないとき(メッセージをそのまま利用者に見せる) */
export class BotDrawingsError extends Error {}

export type GeneratedFiles = { generatedTs: string; indexTs: string };

function readPngSize(bytes: Buffer, name: string): { width: number; height: number } {
  if (bytes.length < 24 || !bytes.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new BotDrawingsError(`${name}: not a PNG file`);
  }
  if (bytes.toString('ascii', 12, 16) !== 'IHDR') {
    throw new BotDrawingsError(`${name}: the PNG header (IHDR) is missing`);
  }
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

function readManifest(assetsDir: string): Map<string, string> {
  const file = path.join(assetsDir, 'manifest.json');
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new BotDrawingsError(`manifest.json cannot be read: ${reason}`);
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new BotDrawingsError('manifest.json must be an object like {"001.png": "cat"}');
  }
  const entries = new Map<string, string>();
  for (const [name, subject] of Object.entries(parsed)) {
    if (!name.endsWith('.png') || name !== path.basename(name)) {
      throw new BotDrawingsError(`manifest.json: "${name}" is not a PNG file name`);
    }
    if (typeof subject !== 'string' || !(BOT_SUBJECTS as readonly string[]).includes(subject)) {
      throw new BotDrawingsError(
        `manifest.json: "${name}" has the subject ${JSON.stringify(subject)}; use one of ${BOT_SUBJECTS.join(', ')}`,
      );
    }
    entries.set(name, subject);
  }
  return entries;
}

/** imageData の行。Prettier は、1 行が PRETTIER_PRINT_WIDTH を超えると、値を次の行に回す */
const PRETTIER_PRINT_WIDTH = 100;
function imageDataLine(imageData: string): string {
  const inline = `    imageData: '${imageData}',`;
  return inline.length <= PRETTIER_PRINT_WIDTH
    ? `${inline}\n`
    : `    imageData:\n      '${imageData}',\n`;
}
/** assets のディレクトリを検査して、生成するファイルの中身を返す。決まりに合わなければ BotDrawingsError */
export function generateBotDrawings(assetsDir: string): GeneratedFiles {
  const manifest = readManifest(assetsDir);
  const pngNames = readdirSync(assetsDir)
    .filter((name) => name.toLowerCase().endsWith('.png'))
    .sort();

  const notInManifest = pngNames.filter((name) => !manifest.has(name));
  if (notInManifest.length > 0) {
    throw new BotDrawingsError(`not listed in manifest.json: ${notInManifest.join(', ')}`);
  }
  const missingFiles = [...manifest.keys()].filter((name) => !pngNames.includes(name)).sort();
  if (missingFiles.length > 0) {
    throw new BotDrawingsError(
      `listed in manifest.json but no such file: ${missingFiles.join(', ')}`,
    );
  }

  const items = pngNames.map((name) => {
    const bytes = readFileSync(path.join(assetsDir, name));
    const { width, height } = readPngSize(bytes, name);
    if (width < 1 || height < 1 || width > MAX_IMAGE_SIDE_PX || height > MAX_IMAGE_SIDE_PX) {
      throw new BotDrawingsError(
        `${name}: ${width}x${height} px; each side must be 1 to ${MAX_IMAGE_SIDE_PX} px`,
      );
    }
    const imageData = bytes.toString('base64');
    if (imageData.length > MAX_IMAGE_DATA_CHARS) {
      throw new BotDrawingsError(
        `${name}: ${imageData.length} base64 characters; the limit is ${MAX_IMAGE_DATA_CHARS}`,
      );
    }
    return { imageData, subject: manifest.get(name) as string };
  });

  const body =
    items.length === 0
      ? '[]'
      : `[\n${items
          .map(
            (item) =>
              `  {\n${imageDataLine(item.imageData)}    subject: '${item.subject}',\n  },\n`,
          )
          .join('')}]`;
  // Prettier の書式に合わせて書く(生成物も npm run lint の対象のため)
  const generatedTs =
    '// 生成されたファイル。手で編集しない。`npm run gen:bot-drawings -w packages/core` で作る。\n' +
    "import type { BotDrawingAsset } from '../bot-drawing-picker.js';\n\n" +
    `export const BOT_DRAWINGS: readonly BotDrawingAsset[] = ${body};\n`;
  const indexTs = "export { BOT_DRAWINGS } from './generated.js';\n";
  return { generatedTs, indexTs };
}

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** 検査して書き出す。成功なら 0、入力が合わないなら理由を出して 1 */
export function run(options: { assetsDir?: string; outDir?: string } = {}): number {
  const assetsDir = options.assetsDir ?? path.join(packageRoot, 'assets', 'bot-drawings');
  const outDir = options.outDir ?? path.join(packageRoot, 'src', 'bot-drawings');
  try {
    const { generatedTs, indexTs } = generateBotDrawings(assetsDir);
    mkdirSync(outDir, { recursive: true });
    writeFileSync(path.join(outDir, 'generated.ts'), generatedTs, 'utf8');
    writeFileSync(path.join(outDir, 'index.ts'), indexTs, 'utf8');
    console.log(`Wrote ${path.join(outDir, 'generated.ts')}`);
    return 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = run();
}
