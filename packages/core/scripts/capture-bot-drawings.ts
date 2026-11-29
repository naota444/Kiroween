// アプリで描いた絵を、ボットの事前の絵として assets/bot-drawings/ に保存する。
// 使い方: npm run capture:bot-drawings -w packages/core -- <部屋コード> [--url ws://localhost:8787/ws]
//          [--skip <color>:<icon> ...] [--out <dir>]
// local-server の部屋に部屋コードで参加し、届いた drawing_added の画像を <連番>.png に保存する。
// manifest.json は書き換えない(主題は人が書く)。Ctrl+C で終わる。
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PARTICIPANT_COLORS, PARTICIPANT_ICONS } from '../src/messages.js';

export type Identity = { color: string; icon: string };

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
export const DEFAULT_URL = 'ws://localhost:8787/ws';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_OUT_DIR = path.join(packageRoot, 'assets', 'bot-drawings');

// ---- 引数 ----

export const USAGE =
  'Usage: npm run capture:bot-drawings -w packages/core -- <room code> ' +
  '[--url ws://localhost:8787/ws] [--skip <color>:<icon> ...] [--out <dir>]';

export type CaptureArgs = {
  roomCode: string;
  url: string;
  skip: Identity[];
  outDir: string;
};

export function parseCaptureArgs(
  argv: readonly string[],
): { ok: true; args: CaptureArgs } | { ok: false; error: string } {
  let roomCode: string | null = null;
  let url = DEFAULT_URL;
  let outDir = DEFAULT_OUT_DIR;
  const skip: Identity[] = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] as string;
    if (arg === '--url' || arg === '--skip' || arg === '--out') {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith('--')) {
        return { ok: false, error: `${arg} needs a value` };
      }
      i += 1;
      if (arg === '--url') {
        if (!/^wss?:\/\//.test(value))
          return { ok: false, error: '--url must start with ws:// or wss://' };
        url = value;
      } else if (arg === '--out') {
        outDir = path.resolve(value);
      } else {
        const [color, icon, ...rest] = value.split(':');
        if (
          rest.length > 0 ||
          !(PARTICIPANT_COLORS as readonly (string | undefined)[]).includes(color) ||
          !(PARTICIPANT_ICONS as readonly (string | undefined)[]).includes(icon)
        ) {
          return {
            ok: false,
            error: `--skip must be <color>:<icon>, for example red:cat (got "${value}")`,
          };
        }
        skip.push({ color: color as string, icon: icon as string });
      }
    } else if (arg.startsWith('--')) {
      return { ok: false, error: `unknown option ${arg}` };
    } else if (roomCode === null) {
      roomCode = arg;
    } else {
      return { ok: false, error: `unexpected argument "${arg}"` };
    }
  }
  if (roomCode === null || !/^\d{4}$/.test(roomCode)) {
    return { ok: false, error: 'the room code must be 4 digits' };
  }
  return { ok: true, args: { roomCode, url, skip, outDir } };
}

// ---- 保存先の状態 ----

/** 保存先にある PNG の中身(base64)と、数字だけの名前の最大の番号 */
export function scanOutDir(dir: string): { known: Set<string>; maxNumber: number } {
  const known = new Set<string>();
  let maxNumber = 0;
  if (!existsSync(dir)) return { known, maxNumber };
  for (const name of readdirSync(dir)) {
    if (!name.toLowerCase().endsWith('.png')) continue;
    known.add(readFileSync(path.join(dir, name)).toString('base64'));
    const match = /^(\d+)\.png$/.exec(name);
    if (match) maxNumber = Math.max(maxNumber, Number(match[1]));
  }
  return { known, maxNumber };
}

export const captureFileName = (n: number): string => `${String(n).padStart(3, '0')}.png`;

// ---- メッセージの処理(純関数。サーバーには触れない)----

export type CaptureState = {
  joined: boolean;
  roomId: string | null;
  you: Identity | null;
  skip: readonly Identity[];
  /** すでにある、または保存した絵の中身(base64) */
  known: Set<string>;
  nextNumber: number;
};

export function createCaptureState(options: {
  skip?: readonly Identity[];
  known?: Set<string>;
  maxNumber?: number;
}): CaptureState {
  return {
    joined: false,
    roomId: null,
    you: null,
    skip: options.skip ?? [],
    known: options.known ?? new Set(),
    nextNumber: (options.maxNumber ?? 0) + 1,
  };
}

export type CaptureAction =
  | { kind: 'ignore' }
  | { kind: 'joined'; roomId: string }
  | { kind: 'save'; fileName: string; imageData: string }
  | {
      kind: 'skip';
      reason: 'image_key' | 'own' | 'skipped_identity' | 'known' | 'not_png';
      sender: Identity | null;
    }
  | { kind: 'fail'; reason: string };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

function readIdentity(v: unknown): Identity | null {
  if (!isObject(v) || typeof v['color'] !== 'string' || typeof v['icon'] !== 'string') return null;
  return { color: v['color'], icon: v['icon'] };
}

const same = (a: Identity, b: Identity): boolean => a.color === b.color && a.icon === b.icon;

/**
 * サーバーからの1通を処理して、してほしいことを返す。state を更新する(番号、保存済みの中身)。
 * ボットは配信上、人と区別できない(要件 1.8)ので、ボットの絵は「すでにある PNG と同じ中身」で除く
 * (ボットが送るのは事前の絵のコピーだけ)。
 */
export function handleCaptureMessage(state: CaptureState, message: unknown): CaptureAction {
  if (!isObject(message) || typeof message['type'] !== 'string') return { kind: 'ignore' };
  switch (message['type']) {
    case 'error': {
      const code = typeof message['code'] === 'string' ? message['code'] : 'unknown';
      const text = typeof message['message'] === 'string' ? `: ${message['message']}` : '';
      return { kind: 'fail', reason: `the server returned an error (${code})${text}` };
    }
    case 'room_joined': {
      state.joined = true;
      state.roomId = typeof message['roomId'] === 'string' ? message['roomId'] : null;
      state.you = readIdentity(message['you']);
      return { kind: 'joined', roomId: state.roomId ?? '' };
    }
    case 'drawing_added': {
      // room_joined より前の絵や、ほかの部屋の絵は扱わない
      if (!state.joined || message['roomId'] !== state.roomId) return { kind: 'ignore' };
      const sender = readIdentity(message['sender']);
      const imageData = message['imageData'];
      if (typeof imageData !== 'string' || imageData === '') {
        return { kind: 'skip', reason: 'image_key', sender };
      }
      if (sender !== null && state.you !== null && same(sender, state.you)) {
        return { kind: 'skip', reason: 'own', sender };
      }
      if (sender !== null && state.skip.some((s) => same(s, sender))) {
        return { kind: 'skip', reason: 'skipped_identity', sender };
      }
      if (!Buffer.from(imageData, 'base64').subarray(0, 8).equals(PNG_SIGNATURE)) {
        return { kind: 'skip', reason: 'not_png', sender };
      }
      if (state.known.has(imageData)) return { kind: 'skip', reason: 'known', sender };
      state.known.add(imageData);
      const fileName = captureFileName(state.nextNumber);
      state.nextNumber += 1;
      return { kind: 'save', fileName, imageData };
    }
    default:
      return { kind: 'ignore' };
  }
}

// ---- 接続と保存 ----

/** WebSocket の、ここで使う部分だけ(テストでは偽物を渡す) */
export type SocketLike = {
  send(data: string): void;
  close(): void;
  addEventListener(
    type: 'open' | 'message' | 'close' | 'error',
    listener: (event: { data?: unknown }) => void,
  ): void;
};

export type CaptureOptions = CaptureArgs & {
  /** 中止の合図(Ctrl+C)。受け取ると、接続を閉じて 0 で終わる */
  signal: AbortSignal;
  createSocket?: (url: string) => SocketLike;
  log?: (line: string) => void;
  logError?: (line: string) => void;
};

/** 部屋に参加して、届いた絵を保存し続ける。終了コードを返す(中止で 0、失敗で 1) */
export function capture(options: CaptureOptions): Promise<number> {
  const log = options.log ?? ((line: string) => console.log(line));
  const logError = options.logError ?? ((line: string) => console.error(line));
  const createSocket =
    options.createSocket ?? ((url: string) => new WebSocket(url) as unknown as SocketLike);
  const { known, maxNumber } = scanOutDir(options.outDir);
  const state = createCaptureState({ skip: options.skip, known, maxNumber });
  const saved: string[] = [];

  return new Promise<number>((resolve) => {
    let finished = false;
    const socket = createSocket(options.url);
    const finish = (code: number): void => {
      if (finished) return;
      finished = true;
      try {
        socket.close();
      } catch {
        // すでに閉じている
      }
      if (code === 0 && saved.length > 0) {
        log('Add a subject for each new file to manifest.json, for example:');
        for (const name of saved) log(`  "${name}": "<subject>"`);
      }
      resolve(code);
    };

    options.signal.addEventListener('abort', () => finish(0), { once: true });
    socket.addEventListener('open', () => {
      socket.send(JSON.stringify({ type: 'join_by_code', roomCode: options.roomCode }));
    });
    socket.addEventListener('error', () => {
      logError(`Cannot connect to ${options.url}. Is the local server running?`);
      finish(1);
    });
    socket.addEventListener('close', () => {
      if (!finished) logError('The connection was closed.');
      finish(1);
    });
    socket.addEventListener('message', (event) => {
      if (finished || typeof event.data !== 'string') return;
      let message: unknown;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }
      const action = handleCaptureMessage(state, message);
      if (action.kind === 'fail') {
        logError(action.reason);
        finish(1);
      } else if (action.kind === 'joined') {
        log('Joined the room. Draw in the app; press Ctrl+C to stop.');
      } else if (action.kind === 'save') {
        try {
          mkdirSync(options.outDir, { recursive: true });
          writeFileSync(
            path.join(options.outDir, action.fileName),
            Buffer.from(action.imageData, 'base64'),
            {
              flag: 'wx', // すでにあるファイルを上書きしない
            },
          );
        } catch (error) {
          logError(
            `Cannot save ${action.fileName}: ${error instanceof Error ? error.message : String(error)}`,
          );
          finish(1);
          return;
        }
        saved.push(action.fileName);
        log(`Saved ${action.fileName}`);
      }
    });
  });
}

async function main(): Promise<number> {
  const parsed = parseCaptureArgs(process.argv.slice(2));
  if (!parsed.ok) {
    console.error(`${parsed.error}\n${USAGE}`);
    return 1;
  }
  const controller = new AbortController();
  process.once('SIGINT', () => controller.abort());
  return capture({ ...parsed.args, signal: controller.signal });
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main();
}
