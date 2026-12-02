// AI 審査員を、本物の Amazon Bedrock で確かめる手動のスクリプト。CI でも `npm test` でも動かさない。
// 使い方(自分の AWS 認証情報と Region を設定したうえで):
//   CONFIRM_BEDROCK=yes AWS_REGION=<選択した Region> npx tsx tests/smoke/bedrock-judge.ts
// 環境変数 AI_MODEL_ID でモデルを変えられる(省略すると amazon.nova-lite-v1:0)。
// CONFIRM_BEDROCK=yes がないと、何もせずに終わる。Bedrock を呼ぶのは最大 2 回(2回目は絵の順番を入れ替える)。
// 画面に出すのは、選んだ番号、reason、時間だけ(絵のデータは出さない)。
import { deflateSync } from 'node:zlib';
import type { ConverseCommand } from '@aws-sdk/client-bedrock-runtime';
import { BedrockAiJudge } from '../../backend/lambdas/src/ai/bedrock-ai-judge.js';
import { createBedrockClient } from '../../backend/lambdas/src/ai/create-bedrock-client.js';

const MAX_CALLS = 2;

if (process.env['CONFIRM_BEDROCK'] !== 'yes') {
  console.error(
    'Not run. Set CONFIRM_BEDROCK=yes to call the real Amazon Bedrock (at most 2 calls).',
  );
  process.exit(1);
}
if (!process.env['AWS_REGION'] && !process.env['AWS_DEFAULT_REGION']) {
  console.error('Set AWS_REGION to the Region of your project first.');
  process.exit(1);
}

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of buf) {
    crc ^= byte;
    for (let i = 0; i < 8; i += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}
/** 64x64 の単色の PNG(base64)。絵の代わりの見本 */
function solidPng(r: number, g: number, b: number): string {
  const size = 64;
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // 8 bit
  header[9] = 2; // RGB
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array(size).fill([r, g, b]).flat())]);
  const raw = Buffer.concat(Array.from({ length: size }, () => row));
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  return png.toString('base64');
}

let calls = 0;
const real = createBedrockClient();
const client = {
  send(command: ConverseCommand, options?: { abortSignal?: AbortSignal }) {
    calls += 1;
    if (calls > MAX_CALLS) throw new Error('refusing a third Bedrock call');
    return real.send(command, options);
  },
};
const modelId = process.env['AI_MODEL_ID']?.trim();
const judge = new BedrockAiJudge({
  client,
  ...(modelId ? { modelId } : {}),
  log: (line) => console.log(line),
});

const red = { id: 'red', imageData: solidPng(220, 30, 30) };
const blue = { id: 'blue', imageData: solidPng(30, 60, 220) };

for (const [label, images] of [
  ['red first', [red, blue]],
  ['blue first', [blue, red]],
] as const) {
  const result = await judge.judge({
    roomId: 'manual-check',
    prompt: 'something red',
    images: [...images],
  });
  console.log(
    label,
    result.ok ? `pick=${result.winnerId} reason=${JSON.stringify(result.reason)}` : 'ok=false',
  );
}
console.log(`Bedrock calls: ${calls} (limit ${MAX_CALLS})`);
