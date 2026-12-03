// API Gateway WebSocket 用の Lambda ハンドラー。BotService(RoomService とボット)を呼ぶだけの薄い層。
// 呼び出し順(要件 3.3〜3.9):
//   接続状態を読む → handleMessageWithBot → 新しい状態を保存 → flusher.flush()
//   → pending(送信とボットの絵の待ち)を待つ → もう一度 flusher.flush() → return
// ログには type・バイト数・エラーコード・接続 ID の先頭 8 文字だけを出す
// (geohash、部屋番号、imageData、IP は出さない。送信元 IP は読まない)。
import {
  MAX_MESSAGE_BYTES,
  createBotRoomServices,
  parseClientMessage,
  type AiHost,
  type AiJudge,
  type AiWordReader,
  type AiSlotLimits,
  type BotDrawingAsset,
  type Clock,
  type ConnectionState,
  type ErrorCode,
  type OrderRoomSummaries,
  type RoomMode,
  type RoomService,
  type RoomStore,
} from '@doodle-nearby/core';
import { createInlineSchedule, settleAll } from './ai/inline-schedule.js';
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
  /**
   * AI 司会者。プレイテスト 4 から本番では渡さない(省略すると、どの場面でも呼ばない。room-modes の要件 19)。
   * テストで、渡したときの動きを確かめるためだけに残す
   */
  aiHost?: AiHost;
  /** 描いて投票の同点を決める AI 審査員(AI_MODE が bedrock のときだけ Bedrock)。省略すると MockAiJudge */
  aiJudge?: AiJudge;
  /** picture_chain の絵を英単語として読む AI(AI_MODE が bedrock のときだけ Bedrock)。省略すると MockAiWordReader */
  aiWordReader?: AiWordReader;
  /** Start で選ぶモード(テスト用)。省略すると core の ENABLED_MODES */
  enabledModes?: readonly RoomMode[];
  /** ボットが返す事前の絵(@doodle-nearby/core/bot-drawings の BOT_DRAWINGS) */
  preparedDrawings: readonly BotDrawingAsset[];
  /** AI を呼ぶ間隔と 1 日の上限。省略すると core の既定(20 秒、2,000 回) */
  aiLimits?: AiSlotLimits;
  /** ボットの返信までの待ち(テストで差し替える)。既定は setTimeout */
  sleep?: (ms: number) => Promise<void>;
  /** 人の参加でボットを加えるか(テスト用)。既定は偽(プレイテスト 1: ボットは部屋に入らない) */
  botJoinsRooms?: boolean;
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
  const {
    store,
    connections,
    sender,
    orderRooms,
    clock,
    random,
    newId,
    log,
    aiHost,
    aiJudge,
    aiWordReader,
    enabledModes,
    preparedDrawings,
    aiLimits,
    sleep,
    botJoinsRooms,
  } = deps;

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
    // ボットの返信(1〜5 秒後)は、応答を返す前に待つ(Lambda は応答の後に処理を続けられないため)。
    // 待ちの Promise は、送信の完了待ちと同じ pending に積む
    const inline = createInlineSchedule({ pending, ...(sleep !== undefined ? { sleep } : {}) });
    // RoomService と BotService は、このファクトリだけで作る(bot: 宛の送信は、ここで捨てられる)
    const { roomService, botService } = createBotRoomServices({
      store,
      ports,
      orderRooms,
      clock,
      ...(random !== undefined ? { random } : {}),
      ...(newId !== undefined ? { newId } : {}),
      ...(aiHost !== undefined ? { aiHost } : {}),
      ...(aiJudge !== undefined ? { aiJudge } : {}),
      ...(aiWordReader !== undefined ? { aiWordReader } : {}),
      ...(enabledModes !== undefined ? { enabledModes } : {}),
      preparedDrawings,
      ...(aiLimits !== undefined ? { aiLimits } : {}),
      scheduleDelay: inline.scheduleDelay,
      log,
      ...(botJoinsRooms !== undefined ? { botJoinsRooms } : {}),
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
            await botService.handleDisconnectWithBot(state);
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
                // 2. handleMessageWithBot(この間 roomsChanged は記録だけ。ボットの参加・返信もここ)
                next = await botService.handleMessageWithBot(state, parsed.value);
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
      const flushList = async (): Promise<void> => {
        try {
          await flusher.flush();
        } catch (err) {
          log(`flush failed code=${errorName(err)} conn=${id}`);
        }
      };
      await flushList();
      // 5. 送信の完了と、ボットの絵の待ちを待つ(Lambda は return すると凍結されるため)。
      //    待っている間に増えた処理(ボットの絵の送信)も待つ
      await settleAll(pending);
      // 6. ボットの絵などで増えた一覧の変化があれば、もう一度再送する
      await flushList();
    }
    // 7. return
    return { statusCode: 200 };
  };
}
