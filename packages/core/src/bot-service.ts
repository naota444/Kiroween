import type { AiHost } from './ai-host.js';
import { AI_CALL_WINDOW_MS, AI_DAILY_CAP_DEFAULT } from './ai-limits.js';
import { botConnectionId, guardBotPorts, isBotConnectionId } from './bot-ports.js';
import type { BotDrawingAsset } from './bot-drawing-picker.js';
import { systemClock, type Clock } from './clock.js';
import type { ClientMessage } from './messages.js';
import type { RoomService, ServicePorts } from './room-service.js';
import type { AiSlotLimits, RoomStore } from './room-store.js';
import type { ConnectionState, Room } from './room-types.js';

export type BotServiceOptions = {
  roomService: RoomService;
  store: RoomStore; // 部屋の読み取りと claimAiSlot に使う
  ports: ServicePorts; // ai_comment の送信に使う。内部で guardBotPorts を通す(二重に包んでも同じ)
  aiHost: AiHost;
  preparedDrawings: readonly BotDrawingAsset[]; // 必須。既定値なし(main entry がデータを import しないため)
  aiLimits?: AiSlotLimits; // 既定 { windowMs: AI_CALL_WINDOW_MS, dailyCap: AI_DAILY_CAP_DEFAULT }
  random?: () => number; // 既定 Math.random
  clock?: Clock; // 既定 systemClock
  scheduleDelay?: (fn: () => void | Promise<void>, ms: number) => void; // 既定 setTimeout をラップ
  botDelayMs?: { min: number; max: number }; // 既定 { min: 1000, max: 5000 }
  log?: (line: string) => void; // 既定は何も出さない。部屋の識別子・位置・画像を含めない
};

const DEFAULT_BOT_DELAY_MS = { min: 1000, max: 5000 } as const;

/** 部屋に入る操作。成功すると state.roomId が決まる */
function isJoinMessage(message: ClientMessage): boolean {
  switch (message.type) {
    case 'join':
      // roomId も roomCode もない join は、一覧の購読だけで部屋には入らない
      return message.roomId !== null || message.roomCode !== null;
    case 'join_by_code':
    case 'create_room':
      return true;
    default:
      return false;
  }
}

/**
 * RoomService の外側でボットを動かす薄い層。
 * 人のメッセージ(参加・退出・切断・絵)をきっかけにだけ動き、自分では何も起動しない
 * (常駐のタイマーを持たない。Lambda には常駐の処理がないため)。
 * ボットは bot:<roomId> という接続 ID の参加者として、人と同じ RoomService の経路を通る。
 */
export class BotService {
  private readonly roomService: RoomService;
  private readonly store: RoomStore;
  private readonly ports: ServicePorts;
  private readonly aiHost: AiHost;
  private readonly preparedDrawings: readonly BotDrawingAsset[];
  private readonly aiLimits: AiSlotLimits;
  private readonly random: () => number;
  private readonly clock: Clock;
  private readonly scheduleDelay: (fn: () => void | Promise<void>, ms: number) => void;
  private readonly botDelayMs: { min: number; max: number };
  private readonly log: (line: string) => void;
  /** roomService を呼ぶ処理を1本に並べる(参加・退出・ボットの絵が互いに割り込まないように) */
  private tail: Promise<unknown> = Promise.resolve();
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();
  private disposed = false;

  constructor(options: BotServiceOptions) {
    this.roomService = options.roomService;
    this.store = options.store;
    this.ports = guardBotPorts(options.ports);
    this.aiHost = options.aiHost;
    this.preparedDrawings = options.preparedDrawings;
    this.aiLimits = options.aiLimits ?? {
      windowMs: AI_CALL_WINDOW_MS,
      dailyCap: AI_DAILY_CAP_DEFAULT,
    };
    this.random = options.random ?? Math.random;
    this.clock = options.clock ?? systemClock;
    this.scheduleDelay = options.scheduleDelay ?? ((fn, ms) => this.defaultSchedule(fn, ms));
    this.botDelayMs = options.botDelayMs ?? DEFAULT_BOT_DELAY_MS;
    this.log = options.log ?? (() => undefined);
  }

  /**
   * RoomService.handleMessage のラッパー。例外を投げない。
   * ボット関連の失敗は、人のメッセージの結果を変えない。
   */
  async handleMessageWithBot(
    state: ConnectionState,
    message: ClientMessage,
  ): Promise<ConnectionState> {
    try {
      return await this.serialized(async () => {
        const next = await this.roomService.handleMessage(state, message);
        await this.safely(() => this.maintainBot(state, next, message));
        return next;
      });
    } catch {
      return state;
    }
  }

  /** handleDisconnect のラッパー。切断のあとに「最後の人が出た」場合の判定も行う */
  async handleDisconnectWithBot(state: ConnectionState): Promise<void> {
    try {
      await this.serialized(async () => {
        await this.roomService.handleDisconnect(state);
        if (state.roomId !== null) {
          const roomId = state.roomId;
          await this.safely(() => this.removeBotIfAlone(roomId));
        }
      });
    } catch {
      // 切断済みの接続には、何も返せない
    }
  }

  /** 保留中のタイマーをすべて止める(local-server の close() から呼ぶ) */
  dispose(): void {
    this.disposed = true;
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
  }

  // ---- ボットの参加と退出 ----

  /** ボットの接続状態。roomId から導出するので、保存しない */
  private botState(roomId: string): ConnectionState {
    return { connectionId: botConnectionId(roomId), geohash: null, roomId };
  }

  private async maintainBot(
    before: ConnectionState,
    after: ConnectionState,
    message: ClientMessage,
  ): Promise<void> {
    if (isJoinMessage(message) && after.roomId !== null) {
      await this.ensureBot(after.roomId);
    }
    // 人が別の部屋へ移った・退出した場合、元の部屋にボットだけが残らないようにする
    if (before.roomId !== null && before.roomId !== after.roomId) {
      await this.removeBotIfAlone(before.roomId);
    }
  }

  /** 人がいて、ボットがいない部屋にボットを1体加える。判定は部屋の実データだけで行う */
  private async ensureBot(roomId: string): Promise<void> {
    const room = await this.readLiveRoom(roomId);
    if (room === null) return;
    if (this.hasBot(room) || this.humansIn(room) === 0) return;
    // 人と同じ参加の経路(識別の選択、定員、participant_joined)をそのまま使う。
    // 満員なら RoomService が失敗する(エラーの宛先はボットなので捨てられる)
    await this.roomService.handleMessage(this.botState(roomId), {
      type: 'join_by_code',
      roomCode: room.roomCode,
    });
  }

  /** 人が0人でボットだけが残っているなら、ボットを退出させる */
  private async removeBotIfAlone(roomId: string): Promise<void> {
    const room = await this.store.getRoomById(roomId);
    if (room === null) return;
    if (!this.hasBot(room) || this.humansIn(room) > 0) return;
    await this.roomService.handleMessage(this.botState(roomId), { type: 'leave', roomId });
  }

  // ---- 共通の部品 ----

  private hasBot(room: Room): boolean {
    return room.participants.some((p) => isBotConnectionId(p.connectionId));
  }

  private humansIn(room: Room): number {
    return room.participants.filter((p) => !isBotConnectionId(p.connectionId)).length;
  }

  /** 期限切れでない部屋だけを返す */
  private async readLiveRoom(roomId: string): Promise<Room | null> {
    const room = await this.store.getRoomById(roomId);
    if (room === null || room.expiresAt <= this.clock.now()) return null;
    return room;
  }

  private serialized<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.tail.then(fn);
    this.tail = run.catch(() => undefined);
    return run;
  }

  private async safely(fn: () => Promise<void>): Promise<void> {
    try {
      await fn();
    } catch {
      // ボットの失敗は、人のメッセージの処理に影響させない
    }
  }

  private defaultSchedule(fn: () => void | Promise<void>, ms: number): void {
    if (this.disposed) return;
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      void Promise.resolve(fn()).catch(() => undefined);
    }, ms);
    this.timers.add(timer);
  }
}
