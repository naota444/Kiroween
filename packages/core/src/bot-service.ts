import type { AiHost, AiHostSubject } from './ai-host.js';
import { AI_CALL_WINDOW_MS, AI_DAILY_CAP_DEFAULT } from './ai-limits.js';
import { botConnectionId, botNumberOf, guardBotPorts, isBotConnectionId } from './bot-ports.js';
import { pickBotDrawing, type BotDrawingAsset } from './bot-drawing-picker.js';
import { systemClock, type Clock } from './clock.js';
import {
  MAX_AI_TEXT_LENGTH,
  MAX_IMAGE_DATA_CHARS,
  type ClientMessage,
  type DrawingSubmit,
} from './messages.js';
import { isAcceptableForAi } from './png-guard.js';
import type { RoomService, ServicePorts } from './room-service.js';
import type { AiSlotLimits, RoomStore } from './room-store.js';
import type { ConnectionState, Room } from './room-types.js';

export type BotServiceOptions = {
  roomService: RoomService;
  store: RoomStore; // 部屋の読み取りと claimAiSlot に使う
  ports: ServicePorts; // ai_comment の送信に使う。内部で guardBotPorts を通す(二重に包んでも同じ)
  /**
   * AI 司会者。省略すると、どの場面でも呼ばない(プレイテスト 4。room-modes の要件 19)。
   * local-server と Lambda は渡さない。渡したときだけ、lobby と finished の人の絵にコメントする
   */
  aiHost?: AiHost;
  preparedDrawings: readonly BotDrawingAsset[]; // 必須。既定値なし(main entry がデータを import しないため)
  aiLimits?: AiSlotLimits; // 既定 { windowMs: AI_CALL_WINDOW_MS, dailyCap: AI_DAILY_CAP_DEFAULT }
  random?: () => number; // 既定 Math.random
  clock?: Clock; // 既定 systemClock
  scheduleDelay?: (fn: () => void | Promise<void>, ms: number) => void; // 既定 setTimeout をラップ
  botDelayMs?: { min: number; max: number }; // 既定 { min: 1000, max: 5000 }
  log?: (line: string) => void; // 既定は何も出さない。部屋の識別子・位置・画像を含めない
  /**
   * 人が部屋を作る・入るときに、ボットを1体加えるか。既定は偽(プレイテスト 1: ボットは部屋に入らない)。
   * 偽でも、AI 司会者のコメントは今までどおり。真にすると、ai-host の動き(人の参加で1体)に戻る
   */
  botJoinsRooms?: boolean;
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

/** ゲームが playing の部屋(ボットも AI 司会者も止める) */
function isPlaying(room: Room): boolean {
  return room.game !== null && room.game.phase === 'playing';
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
  private readonly aiHost: AiHost | undefined;
  private readonly preparedDrawings: readonly BotDrawingAsset[];
  private readonly aiLimits: AiSlotLimits;
  private readonly random: () => number;
  private readonly clock: Clock;
  private readonly scheduleDelay: (fn: () => void | Promise<void>, ms: number) => void;
  private readonly botDelayMs: { min: number; max: number };
  private readonly log: (line: string) => void;
  private readonly botJoinsRooms: boolean;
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
    this.botJoinsRooms = options.botJoinsRooms ?? false;
  }

  /**
   * RoomService.handleMessage のラッパー。例外を投げない。
   * ボット関連の失敗は、人のメッセージの結果を変えない。
   */
  async handleMessageWithBot(
    state: ConnectionState,
    message: ClientMessage,
  ): Promise<ConnectionState> {
    const startedAt = this.clock.now();
    let next: ConnectionState;
    try {
      next = await this.serialized(async () => {
        const result = await this.roomService.handleMessage(state, message);
        await this.safely(() => this.maintainBot(state, result, message));
        return result;
      });
    } catch {
      return state;
    }
    // 絵はすでに全員へ配られている。AI の呼び出しとボットの返信は、そのあとに行う
    if (message.type === 'drawing_submit') {
      await this.safely(() => this.afterHumanDrawing(state, message, startedAt));
    }
    return next;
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

  /**
   * 部屋の参加者が total 人になるまで、人と同じ参加の経路(join_by_code)でボットを足す。
   * 番号は、この部屋でいない番号の最小から使う。満員で入れなくなったら止める。
   * 人がいない部屋・期限切れの部屋には何もしない。足したボットの数を返す。例外を投げない。
   * 他の処理と割り込まないよう、順番待ちの中で行う(順番待ちの中からは fillBotsTo を使う)。
   */
  async ensureBotsAtLeast(roomId: string, total: number): Promise<number> {
    try {
      return await this.serialized(() => this.fillBotsTo(roomId, total));
    } catch {
      return 0;
    }
  }
  /** 保留中のタイマーをすべて止める(local-server の close() から呼ぶ) */
  dispose(): void {
    this.disposed = true;
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
  }

  // ---- 絵の受理のあと(AI のコメントとボットの返信)----

  /** 人の絵が受理されたあと。AI を呼び(枠が取れたときだけ)、ボットの絵を1枚だけ予約する */
  private async afterHumanDrawing(
    state: ConnectionState,
    message: DrawingSubmit,
    startedAt: number,
  ): Promise<void> {
    // imageKey だけの絵は、画像の中身を読めないので AI にも渡さず、ボットも返さない
    const imageData = message.imageData;
    if (imageData === null || imageData.length > MAX_IMAGE_DATA_CHARS) return;
    // 受理されたかの判定に listDrawings は使わない(50枚で最大約 1.5MB の読み取りになる)。
    // 送信者が参加者であれば受理されたとみなす。誤って通っても、claimAiSlot が呼び出し回数を守る
    const room = await this.readLiveRoom(message.roomId);
    if (room === null) return;
    if (!room.participants.some((p) => p.connectionId === state.connectionId)) return;
    // ゲーム中は、AI も、ボットの返信もない(要件 11.3、11.6)
    if (isPlaying(room)) return;
    const botIsHere = this.hasBot(room);
    const subject = await this.askAiHost(room.roomId, imageData);
    if (!botIsHere) return;
    // 人の絵1枚につき、ボットの絵は1枚。AI にかかった時間は、待ちから引く
    const { min, max } = this.botDelayMs;
    const wanted = min + this.random() * Math.max(0, max - min);
    const delay = Math.max(0, Math.round(wanted - (this.clock.now() - startedAt)));
    this.scheduleDelay(() => this.submitBotDrawing(room.roomId, subject), delay);
  }

  /** 予約した時間になったら、事前の絵を1枚選んでボットとして送る */
  private async submitBotDrawing(roomId: string, subject: AiHostSubject | null): Promise<void> {
    if (this.disposed) return;
    let sent: string | null = null;
    try {
      sent = await this.serialized(async () => {
        const room = await this.readLiveRoom(roomId);
        // 人が全員出ていた、またはボットがいない部屋には送らない
        if (room === null || !this.hasBot(room) || this.humansIn(room) === 0) return null;
        // 予約したあとにゲームが始まったときは、描かない(ボットはゲーム中に何もしない)
        if (isPlaying(room)) return null;
        const asset = pickBotDrawing(subject, this.preparedDrawings, this.random);
        if (asset.imageData.length > MAX_IMAGE_DATA_CHARS) return null;
        const drawer = this.botsOf(room)[0];
        if (drawer === undefined) return null;
        await this.roomService.handleMessage(this.botState(roomId, drawer.n), {
          type: 'drawing_submit',
          roomId,
          imageData: asset.imageData,
          imageKey: null,
        });
        return asset.imageData;
      });
    } catch {
      return;
    }
    // ボットの絵でも枠を試す。直前から20秒たっていなければ拒否され、何も起きない
    if (sent !== null) {
      const imageData = sent;
      await this.safely(async () => {
        await this.askAiHost(roomId, imageData);
      });
    }
  }

  /**
   * 絵1枚について、AI のコメントを試みる。
   * 枠が取れたときだけ AiHost を呼び、コメントがあれば部屋の全員へ ai_comment を送る。
   * 認識した主題を返す(呼ばなかった・失敗・不適切なときは null)。例外を投げない。
   */
  private async askAiHost(roomId: string, imageData: string): Promise<AiHostSubject | null> {
    try {
      // AI 司会者がない(プレイテスト 4 の既定)ときは、何もしない(枠も使わない、ai_comment も送らない)
      if (this.aiHost === undefined) return null;
      // ゲーム中は、AI 司会者を呼ばない(枠も使わない)。コメントが、答えを漏らすおそれがあるため
      const room = await this.readLiveRoom(roomId);
      if (room === null || isPlaying(room)) return null;
      // PNG でない・大きすぎる画像は、枠も AiHost も使わない
      if (!isAcceptableForAi(imageData)) return null;
      const slot = await this.store.claimAiSlot(roomId, this.clock.now(), this.aiLimits);
      if (!slot.ok) {
        if (slot.reason === 'daily_cap') {
          this.log(JSON.stringify({ type: 'ai_daily_cap_reached', cap: this.aiLimits.dailyCap }));
        }
        return null;
      }
      const result = await this.aiHost.comment({ roomId, imageData });
      if (!result.ok) return null;
      const text =
        result.comment === null ? '' : [...result.comment].slice(0, MAX_AI_TEXT_LENGTH).join('');
      if (text !== '') await this.sendAiComment(roomId, text);
      return result.unsafe ? null : result.subject;
    } catch {
      return null;
    }
  }

  private async sendAiComment(roomId: string, text: string): Promise<void> {
    const room = await this.store.getRoomById(roomId);
    if (room === null) return;
    // 呼び出しの途中でゲームが始まったときは、結果を捨てる(使った枠は戻さない)
    if (isPlaying(room)) return;
    for (const participant of room.participants) {
      try {
        await this.ports.send(participant.connectionId, { type: 'ai_comment', roomId, text });
      } catch {
        // 切断済みなど。ほかの参加者への送信を止めない
      }
    }
  }

  // ---- ボットの参加と退出 ----

  /** ボットの接続状態。roomId と番号から導出するので、保存しない */
  private botState(roomId: string, n = 1): ConnectionState {
    return { connectionId: botConnectionId(roomId, n), geohash: null, roomId };
  }
  /** この部屋にいるボットの参加者(番号の小さい順) */
  private botsOf(room: Room): { connectionId: string; n: number }[] {
    const bots: { connectionId: string; n: number }[] = [];
    for (const p of room.participants) {
      const n = botNumberOf(p.connectionId, room.roomId);
      if (n !== null) bots.push({ connectionId: p.connectionId, n });
    }
    return bots.sort((a, b) => a.n - b.n);
  }
  /** 順番待ちの中で使う。ensureBotsAtLeast の本体 */
  private async fillBotsTo(roomId: string, total: number): Promise<number> {
    let added = 0;
    for (;;) {
      const room = await this.readLiveRoom(roomId);
      if (room === null || this.humansIn(room) === 0) return added;
      if (room.participants.length >= total) return added;
      const used = new Set(this.botsOf(room).map((b) => b.n));
      let n = 1;
      while (used.has(n)) n += 1;
      await this.roomService.handleMessage(this.botState(roomId, n), {
        type: 'join_by_code',
        roomCode: room.roomCode,
      });
      // 入れなかった(満員など)ら止める。参加者が増えたかを実際の部屋で確かめる
      const after = await this.store.getRoomById(roomId);
      if (after === null || after.participants.length <= room.participants.length) return added;
      added += 1;
    }
  }

  private async maintainBot(
    before: ConnectionState,
    after: ConnectionState,
    message: ClientMessage,
  ): Promise<void> {
    // 既定(botJoinsRooms が偽)では、人が部屋に入っても、ボットを加えない
    if (this.botJoinsRooms && isJoinMessage(message) && after.roomId !== null) {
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

  /** 人が0人でボットだけが残っているなら、すべてのボットを退出させる */
  private async removeBotIfAlone(roomId: string): Promise<void> {
    const room = await this.store.getRoomById(roomId);
    if (room === null) return;
    if (!this.hasBot(room) || this.humansIn(room) > 0) return;
    for (const bot of this.botsOf(room)) {
      await this.roomService.handleMessage(this.botState(roomId, bot.n), { type: 'leave', roomId });
    }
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
