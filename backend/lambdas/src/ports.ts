// RoomService 用の ServicePorts の Lambda 実装。
// send は API Gateway の @connections へ送り、roomsChanged は geohash を記録するだけ。
// 一覧の再送は、ハンドラーが接続状態を保存したあとに flusher.flush() で行う。
// ログには type・バイト数・エラーコード・接続 ID の先頭 8 文字だけを出す
// (geohash、部屋番号、imageData、IP は出さない)。
import {
  MAX_MESSAGE_BYTES,
  neighborCells,
  type ConnectionState,
  type RoomList,
  type ServerMessage,
  type ServicePorts,
} from '@doodle-nearby/core';
import type { ConnectionStore } from './connection-store.js';

/** 管理 API(postToConnection)への送信口。宛先(endpoint)ごとに作る */
export type ConnectionSender = (endpoint: string) => {
  post(connectionId: string, data: string): Promise<void>;
};

export type RoomListFlusher = {
  /** 変わった geohash の一覧(重複なし) */
  changed: Set<string>;
  /** 記録した geohash の近傍にいる購読者へ一覧を送る。接続状態の保存のあとに呼ぶ */
  flush(): Promise<void>;
};

/** 一斉送信の並行数 */
export const BROADCAST_CONCURRENCY = 10;

function shortId(connectionId: string): string {
  return connectionId.slice(0, 8);
}

function errorCode(err: unknown): string {
  if (typeof err === 'object' && err !== null) {
    const e = err as { name?: unknown; $metadata?: { httpStatusCode?: unknown } };
    if (typeof e.name === 'string') return e.name;
    if (typeof e.$metadata?.httpStatusCode === 'number') return String(e.$metadata.httpStatusCode);
  }
  return 'unknown';
}

function isGone(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const e = err as { name?: unknown; $metadata?: { httpStatusCode?: unknown } };
  return e.name === 'GoneException' || e.$metadata?.httpStatusCode === 410;
}

export function createPorts(args: {
  endpoint: string;
  sender: ConnectionSender;
  connections: ConnectionStore;
  buildRoomList: (geohash: string) => Promise<RoomList>;
  pending: Promise<unknown>[];
  log?: (line: string) => void;
}): { ports: ServicePorts; flusher: RoomListFlusher } {
  const { endpoint, sender, connections, buildRoomList, pending } = args;
  const log = args.log ?? ((): void => undefined);
  const changed = new Set<string>();
  let client: ReturnType<ConnectionSender> | undefined;

  const doSend = async (connectionId: string, message: ServerMessage): Promise<void> => {
    try {
      const data = JSON.stringify(message);
      const bytes = Buffer.byteLength(data);
      if (bytes > MAX_MESSAGE_BYTES) {
        log(`send skipped: too large type=${message.type} bytes=${bytes}`);
        return;
      }
      client ??= sender(endpoint);
      await client.post(connectionId, data);
    } catch (err) {
      const code = errorCode(err);
      log(`send failed type=${message.type} code=${code} conn=${shortId(connectionId)}`);
      if (isGone(err)) {
        try {
          await connections.delete(connectionId);
        } catch (delErr) {
          log(`connection delete failed code=${errorCode(delErr)} conn=${shortId(connectionId)}`);
        }
      }
    }
  };

  /** 失敗しない Promise を返し、pending にも積む */
  const send = (connectionId: string, message: ServerMessage): Promise<void> => {
    const p = doSend(connectionId, message);
    pending.push(p);
    return p;
  };

  const ports: ServicePorts = {
    send,
    roomsChanged(geohash: string): void {
      changed.add(geohash);
    },
  };

  const flush = async (): Promise<void> => {
    const geohashes = [...changed];
    changed.clear();
    if (geohashes.length === 0) return;

    // 近傍マスの購読者を集め、connectionId で重複を除く
    const cells = new Set<string>();
    for (const g of geohashes) {
      try {
        for (const cell of neighborCells(g)) cells.add(cell);
      } catch {
        log('flush skipped: invalid geohash');
      }
    }
    const subscribers = new Map<string, ConnectionState>();
    await Promise.all(
      [...cells].map(async (cell) => {
        try {
          for (const s of await connections.listSubscribers(cell)) {
            // GSI は結果整合なので、部屋の中・位置なしの接続は念のため除く
            if (s.roomId === null && s.geohash !== null) subscribers.set(s.connectionId, s);
          }
        } catch (err) {
          log(`listSubscribers failed code=${errorCode(err)}`);
        }
      }),
    );
    if (subscribers.size === 0) return;

    // 購読者の geohash ごとに一覧を1回だけ作る
    const lists = new Map<string, RoomList | null>();
    const distinct = new Set<string>();
    for (const s of subscribers.values()) if (s.geohash !== null) distinct.add(s.geohash);
    await Promise.all(
      [...distinct].map(async (g) => {
        try {
          lists.set(g, await buildRoomList(g));
        } catch (err) {
          lists.set(g, null);
          log(`buildRoomList failed code=${errorCode(err)}`);
        }
      }),
    );

    // 最大 BROADCAST_CONCURRENCY 接続ずつ並行して送る
    const queue = [...subscribers.values()];
    const worker = async (): Promise<void> => {
      for (let s = queue.shift(); s !== undefined; s = queue.shift()) {
        const list = s.geohash === null ? null : (lists.get(s.geohash) ?? null);
        if (list !== null) await send(s.connectionId, list);
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(BROADCAST_CONCURRENCY, queue.length) }, () => worker()),
    );
  };

  return { ports, flusher: { changed, flush } };
}
