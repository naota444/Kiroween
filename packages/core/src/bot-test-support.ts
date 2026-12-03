// BotService と createBotRoomServices のテスト用の部品。本体の index.ts からは export しない。
import { deflateSync } from 'node:zlib';
import type { AiHost, AiHostInput, AiHostResult, AiHostSubject } from './ai-host.js';
import type { AiSlotLimits } from './room-store.js';
import { isBotConnectionId, guardBotPorts } from './bot-ports.js';
import type { BotDrawingAsset } from './bot-drawing-picker.js';
import { BotService } from './bot-service.js';
import { createManualClock } from './clock.js';
import { GameService } from './game-service.js';
import { MemoryRoomStore } from './memory-room-store.js';
import type { ClientMessage, ServerMessage } from './messages.js';
import { RoomService } from './room-service.js';
import type { RoomMode } from './room-modes.js';
import type { ConnectionState } from './room-types.js';
import {
  createFakePorts,
  createSeededRandom,
  createSequentialIds,
  simpleOrderRooms,
  type FakePorts,
} from './testing/room-service-fixture.js';

export const START = 1_700_000_000_000;

// ---- 小さな PNG(テストの中で作る仮の絵。本物のボットの絵ではない)----

const CRC_TABLE = (() => {
  const table: number[] = [];
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table.push(c >>> 0);
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = (CRC_TABLE[(c ^ b) & 0xff] as number) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

/**
 * 幅×高さの白黒(1 ビット)の PNG のバイト列。
 * 既定は空白で、とても小さい。noise を指定すると、圧縮できない中身にして大きくする
 */
export function makePngBytes(width = 8, height = 8, options: { noise?: boolean } = {}): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 1; // ビット深度
  ihdr[9] = 0; // グレースケール
  const rowBytes = 1 + Math.ceil(width / 8); // フィルター 1 バイト + 画素
  const raw = Buffer.alloc(rowBytes * height);
  if (options.noise) {
    let seed = 12345;
    for (let i = 0; i < raw.length; i += 1) {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
      if (i % rowBytes !== 0) raw[i] = seed >>> 24; // 行の先頭(フィルター)は 0 のまま
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** makePngBytes を base64 にしたもの */
export function makePngBase64(width = 8, height = 8): string {
  return makePngBytes(width, height).toString('base64');
}
/** 主題ごとに少し違う仮の絵(幅を変えて区別する) */
export function makeAssets(subjects: readonly AiHostSubject[]): BotDrawingAsset[] {
  return subjects.map((subject, i) => ({ imageData: makePngBase64(8 + i, 8), subject }));
}

// ---- 偽の AiHost ----

export class FakeAiHost implements AiHost {
  readonly calls: AiHostInput[] = [];
  constructor(
    public result: AiHostResult = {
      ok: true,
      unsafe: false,
      comment: 'Nice cat!',
      subject: 'cat',
    },
  ) {}
  async comment(input: AiHostInput): Promise<AiHostResult> {
    this.calls.push(input);
    return this.result;
  }
}

// ---- ハーネス ----

export type TestClient = {
  readonly id: string;
  state: ConnectionState;
  send(message: ClientMessage): Promise<void>;
  disconnect(): Promise<void>;
  /** この接続宛てに送られたメッセージ */
  received(): ServerMessage[];
};

export type Harness = {
  store: MemoryRoomStore;
  /** 実際に送ったメッセージの記録(ボット宛ての送信が混ざっていれば、ここに出る) */
  ports: FakePorts;
  roomService: RoomService;
  botService: BotService;
  aiHost: FakeAiHost;
  clock: ReturnType<typeof createManualClock>;
  logs: string[];
  /** scheduleDelay に渡された処理(実行は runScheduled で行う) */
  scheduled: { fn: () => void | Promise<void>; ms: number }[];
  runScheduled(): Promise<void>;
  client(id: string): TestClient;
};

export type HarnessOptions = {
  aiHost?: FakeAiHost;
  /** true なら、BotService に AI 司会者を渡さない(プレイテスト 4 の本番と同じ)。aiHost は呼ばれたかの確認だけに使う */
  noAiHost?: boolean;
  preparedDrawings?: BotDrawingAsset[];
  aiLimits?: AiSlotLimits;
  seed?: number;
  /** true なら、scheduleDelay を渡さず BotService の既定(setTimeout)を使う */
  defaultScheduler?: boolean;
  botDelayMs?: { min: number; max: number };
  /** true なら、RoomService に GameService をつなぐ(ゲームの Start と進行が使える) */
  withGame?: boolean;
  enabledModes?: readonly RoomMode[];
  /** 人の参加でボットを加えるか。既定は真(ボットを使う既存のテストのため。本番の既定は偽) */
  botJoinsRooms?: boolean;
};

export function createBotHarness(options: HarnessOptions = {}): Harness {
  const store = new MemoryRoomStore();
  const ports = createFakePorts();
  const clock = createManualClock(START);
  const aiHost = options.aiHost ?? new FakeAiHost();
  const logs: string[] = [];
  const scheduled: Harness['scheduled'] = [];
  const random = createSeededRandom(options.seed ?? 7);
  const gameService = options.withGame
    ? new GameService({
        store,
        ports: guardBotPorts(ports),
        clock,
        random,
        newId: createSequentialIds('drawing'),
        enabledModes: options.enabledModes ?? ['story'], // 既定は story
      })
    : undefined;
  const roomService = new RoomService({
    store,
    ports: guardBotPorts(ports),
    orderRooms: simpleOrderRooms,
    clock,
    random,
    newId: createSequentialIds('room'),
    ...(gameService === undefined ? {} : { gameService }),
  });
  const botService = new BotService({
    roomService,
    store,
    ports,
    ...(options.noAiHost ? {} : { aiHost }),
    preparedDrawings: options.preparedDrawings ?? makeAssets(['cat', 'house', 'sun']),
    ...(options.aiLimits ? { aiLimits: options.aiLimits } : {}),
    clock,
    random,
    ...(options.defaultScheduler
      ? {}
      : {
          scheduleDelay: (fn: () => void | Promise<void>, ms: number) => {
            scheduled.push({ fn, ms });
          },
        }),
    ...(options.botDelayMs ? { botDelayMs: options.botDelayMs } : {}),
    log: (line) => logs.push(line),
    botJoinsRooms: options.botJoinsRooms ?? true,
  });
  return {
    store,
    ports,
    roomService,
    botService,
    aiHost,
    clock,
    logs,
    scheduled,
    async runScheduled() {
      while (scheduled.length > 0) {
        const next = scheduled.shift();
        await next?.fn();
      }
    },
    client(id) {
      const client: TestClient = {
        id,
        state: { connectionId: id, geohash: null, roomId: null },
        async send(message) {
          client.state = await botService.handleMessageWithBot(client.state, message);
        },
        async disconnect() {
          await botService.handleDisconnectWithBot(client.state);
        },
        received: () => ports.messagesTo(id),
      };
      return client;
    },
  };
}

/** 送信の記録に、bot: で始まる宛先が混ざっていないこと */
export function sentToBots(ports: FakePorts): string[] {
  return ports.sent.filter((s) => isBotConnectionId(s.to)).map((s) => s.to);
}
