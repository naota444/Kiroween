// API Gateway WebSocket 用の Lambda ハンドラー。RoomService を呼ぶだけの薄い層。
// 呼び出し順(要件 3.3〜3.9):
//   接続状態を読む → handleMessage → 新しい状態を保存 → flusher.flush() → pending を待つ → return
// ログには type・バイト数・エラーコード・接続 ID の先頭 8 文字だけを出す
// (geohash、部屋番号、imageData、IP は出さない。送信元 IP は読まない)。
import {
  MAX_MESSAGE_BYTES,
  RoomService,
  parseClientMessage,
  type Clock,
  type ConnectionState,
  type ErrorCode,
  type OrderRoomSummaries,
  type RoomStore,
} from '@doodle-nearby/core';
import type { ConnectionStore } from './connection-store.js';
import { createPorts, type ConnectionSender } from './ports.js';

export type WsEvent = {
  requestContext: { routeKey: string; connectionId: string; domainName: string; stage: string };
  body?: string | null;
  isBase64Encoded?: boolean;
};

export type HandlerDeps = {
  /** 部屋の保存先(DynamoDB / メモリ)。RoomService は 1 イベントごとに作る */
  store: RoomStore;
  connections: ConnectionStore;
  sender: ConnectionSender;
  orderRooms: OrderRoomSummaries;
  clock: Clock;
  random?: () => number;
  newId?: () => string;
  log: (line: string) => void;
};

const ERROR_TEXT: Partial<Record<ErrorCode, string>> = {
  invalid_json: 'The message is not valid JSON.',
  message_too_large: 'The message is too large.',
  internal_error: 'Internal error.',
};

function shortId(connectionId: string): string {
  return connectionId.slice(0, 8);
}

function errorName(err: unknown): string {
  if (typeof err === 'object' && err !== null) {
    const name = (err as { name?: unknown }).name;
    if (typeof name === 'string') return name;
  }
  return 'unknown';
}

export function createWsHandler(
  deps: HandlerDeps,
): (event: WsEvent) => Promise<{ statusCode: number }> {
  const { store, connections, sender, orderRooms, clock, random, newId, log } = deps;

  return async (event) => {
    const { routeKey, connectionId, domainName, stage } = event.requestContext;
    const id = shortId(connectionId);
    const pending: Promise<unknown>[] = [];
    const endpoint = `https://${domainName}/${stage}`;

    // RoomService は宛先・pending がイベントごとに変わるので、イベントごとに作る
    // (ports の buildRoomList は flush 時に呼ばれるので、作成後の service を参照できる)
    const ref: { service?: RoomService } = {};
    const { ports, flusher } = createPorts({
      endpoint,
      sender,
      connections,
      buildRoomList: (g) => {
        if (ref.service === undefined) throw new Error('service not ready');
        return ref.service.buildRoomList(g);
      },
      pending,
      log,
    });
    const roomService = new RoomService({
      store,
      ports,
      orderRooms,
      clock,
      ...(random !== undefined ? { random } : {}),
      ...(newId !== undefined ? { newId } : {}),
    });
    ref.service = roomService;

    const sendError = async (code: ErrorCode): Promise<void> => {
      await ports.send(connectionId, {
        type: 'error',
        code,
        message: ERROR_TEXT[code] ?? 'Error.',
      });
    };

    try {
      if (routeKey === '$connect') {
        log(`connect conn=${id}`);
        await connections.put({ connectionId, geohash: null, roomId: null }, clock.now());
      } else if (routeKey === '$disconnect') {
        log(`disconnect conn=${id}`);
        const state = await connections.get(connectionId);
        if (state !== null) {
          try {
            await roomService.handleDisconnect(state);
          } finally {
            // handleDisconnect が投げても、接続状態は必ず消す
            await connections.delete(connectionId);
          }
        }
      } else if (routeKey === '$default') {
        const body = event.body ?? '';
        if (event.isBase64Encoded === true || event.body == null) {
          log(`reject invalid_json conn=${id}`);
          await sendError('invalid_json');
        } else {
          const bytes = Buffer.byteLength(body);
          if (bytes > MAX_MESSAGE_BYTES) {
            log(`reject message_too_large bytes=${bytes} conn=${id}`);
            await sendError('message_too_large');
          } else {
            const parsed = parseClientMessage(body);
            if (!parsed.ok) {
              log(`reject ${parsed.error.code} bytes=${bytes} conn=${id}`);
              await sendError(parsed.error.code);
            } else {
              log(`message type=${parsed.value.type} bytes=${bytes} conn=${id}`);
              // 1. 接続状態を読む(なければ空)
              const state: ConnectionState = (await connections.get(connectionId)) ?? {
                connectionId,
                geohash: null,
                roomId: null,
              };
              let next = state;
              try {
                // 2. handleMessage(この間 roomsChanged は記録だけ)
                next = await roomService.handleMessage(state, parsed.value);
              } finally {
                // 3. 新しい状態を保存(handleMessage が投げたときは読んだ状態を保存)
                await connections.put(next, clock.now());
              }
            }
          }
        }
      }
    } catch (err) {
      log(`error code=${errorName(err)} conn=${id}`);
      // $disconnect の接続はすでに切れているので、本人へは送らない
      if (routeKey !== '$disconnect') {
        try {
          await sendError('internal_error');
        } catch {
          // 本人へ送れなければ無視する
        }
      }
    } finally {
      // 4. 保存のあとに一覧を再送する(失敗しても続ける)
      try {
        await flusher.flush();
      } catch (err) {
        log(`flush failed code=${errorName(err)} conn=${id}`);
      }
      // 5. 送信の完了を待つ(Lambda は return すると凍結されるため)
      await Promise.allSettled(pending);
    }
    // 6. return
    return { statusCode: 200 };
  };
}
