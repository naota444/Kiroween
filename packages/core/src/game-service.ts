import { AI_DAILY_CAP_DEFAULT } from './ai-limits.js';
import { cleanJudgeReason, type AiJudge } from './ai-judge.js';
import type { AiWordReader } from './ai-word-reader.js';
import { isBotConnectionId } from './bot-ports.js';
import { systemClock, type Clock } from './clock.js';
import { ERROR_TEXT } from './error-text.js';
import { tiedDrawings } from './game/draw-and-vote.js';
import { reduceGame } from './game/index.js';
import { migrateGame } from './game/migrate.js';
import { containsBannedWord, isValidCommentLength, sanitizeComment } from './game/text.js';
import { identityFromKey, playerKey } from './game/types.js';
import { secretRecipient } from './game/whats-this.js';
import type { GameContext, GameData, GameEffect, GameEvent, PlayerKey } from './game/types.js';
import { toGameView } from './game/view.js';
import type {
  CommentSubmit,
  ErrorCode,
  GameSkip,
  GameStay,
  GameStart,
  ParticipantIdentity,
  ServerMessage,
  VoteSubmit,
} from './messages.js';
import { COMMENT_INTERVAL_MS, ENABLED_MODES, MIN_HUMANS, type RoomMode } from './room-modes.js';
import type { ServicePorts } from './room-service.js';
import type { AiSlotLimits, RoomStore } from './room-store.js';
import type { ConnectionState, DrawingImage, Room } from './room-types.js';

export type GameClientMessage = GameStart | GameSkip | GameStay | CommentSubmit | VoteSubmit;

export type GameServiceOptions = {
  store: RoomStore;
  ports: ServicePorts;
  clock?: Clock; // 既定 systemClock
  random?: () => number; // 既定 Math.random。モードと順番を決める。0 以上 1 未満
  newId?: () => string; // 既定 crypto.randomUUID。絵の drawingId
  enabledModes?: readonly RoomMode[]; // start でモードを選ぶ対象。既定 ENABLED_MODES
  aiJudge?: AiJudge; // 同点の審査。なければ、審査員が使えないときと同じ(同点のまま終わる)
  aiWordReader?: AiWordReader; // picture_chain の絵の読み取り。なければ、読めなかったことにして進む
  aiLimits?: AiSlotLimits; // dailyCap だけを使う(審査は部屋ごとの窓を使わない)。既定 AI_DAILY_CAP_DEFAULT
  log?: (line: string) => void; // 1日の上限に達したときの1行(BotService と同じ形)
  maxRetries?: number; // 既定 3(CAS の衝突のやり直し)
};

/** drawing_submit の門番の結果。publish は、絵の配信のあとに呼ぶ(game_state などを送る) */
export type GateResult =
  | { ok: true; drawingId: string | null; publish: (image?: DrawingImage) => Promise<void> }
  | { ok: false; error: ErrorCode };

type Applied =
  | {
      ok: true;
      room: Room;
      previous: GameData; // 更新の前の状態(新しい出題者の判定に使う)
      state: GameData;
      changed: boolean;
      effects: GameEffect[];
    }
  | { ok: false; error: ErrorCode };

const noop = (): Promise<void> => Promise.resolve();

/** 部屋の人の参加者(ボットを除く) */
function humansOf(room: Room): Room['participants'] {
  return room.participants.filter((p) => !isBotConnectionId(p.connectionId));
}

/**
 * ゲームの進行。部屋を読み、reduceGame(純関数)で次の状態を決め、RoomStore.updateGame(CAS)で書き、送る。
 * 衝突したら、読み直して最大 maxRetries 回やり直す。
 */
export class GameService {
  private readonly store: RoomStore;
  private readonly ports: ServicePorts;
  private readonly clock: Clock;
  private readonly random: () => number;
  private readonly newId: () => string;
  private readonly enabledModes: readonly RoomMode[];
  private readonly maxRetries: number;
  private readonly aiJudge: AiJudge | undefined;
  private readonly aiWordReader: AiWordReader | undefined;
  private readonly dailyCap: number;
  private readonly log: (line: string) => void;

  constructor(options: GameServiceOptions) {
    this.store = options.store;
    this.ports = options.ports;
    this.clock = options.clock ?? systemClock;
    this.random = options.random ?? Math.random;
    this.newId = options.newId ?? (() => crypto.randomUUID());
    this.enabledModes = options.enabledModes ?? ENABLED_MODES;
    this.maxRetries = options.maxRetries ?? 3;
    this.aiJudge = options.aiJudge;
    this.aiWordReader = options.aiWordReader;
    this.dailyCap = options.aiLimits?.dailyCap ?? AI_DAILY_CAP_DEFAULT;
    this.log = options.log ?? (() => undefined);
  }

  /**
   * game_start / game_skip / vote_submit を処理する。エラーは送信者へ ErrorMessage で送り、例外にしない。
   * vote_submit は、描いて投票のモードの投票。comment_submit は、whats_this の答えと picture_chain の言葉。
   * 新しい接続状態を返す(Comment を受け付けたときは、lastCommentAt を更新する)
   */
  async handle(state: ConnectionState, message: GameClientMessage): Promise<ConnectionState> {
    try {
      if (message.type === 'comment_submit') {
        const result = await this.comment(state, message);
        if (result.error !== null) await this.sendError(state.connectionId, result.error);
        return result.state;
      }
      const error = await this.dispatch(state, message);
      // game_skip と game_stay の wrong_phase は、重複や早い送信で普通に起きる(画面が自動で送る)。静かに捨てる
      const quiet =
        error === 'wrong_phase' && (message.type === 'game_skip' || message.type === 'game_stay');
      if (error !== null && !quiet) await this.sendError(state.connectionId, error);
    } catch {
      await this.sendError(state.connectionId, 'internal_error');
    }
    return state;
  }

  /**
   * drawing_submit の門番。ゲームがない部屋・lobby・finished では drawingId は null で、今までの経路。
   * playing では、描いてよい人なら drawingId を決めて CAS で状態を進める。許されなければ wrong_phase
   */
  async gateDrawing(state: ConnectionState, roomId: string): Promise<GateResult> {
    const room = await this.readLiveRoom(roomId);
    if (room === null) return { ok: false, error: 'room_not_found' };
    if (room.game === null || room.game.phase !== 'playing') {
      return { ok: true, drawingId: null, publish: noop };
    }
    const by = this.keyOf(room, state.connectionId);
    if (by === null) return { ok: false, error: 'invalid_field' };
    const drawingId = this.newId();
    const applied = await this.apply(roomId, () => ({ type: 'drawing', by, drawingId }));
    if (!applied.ok) return { ok: false, error: applied.error };
    return {
      ok: true,
      drawingId,
      publish: (image) =>
        this.publish(applied.room, applied.state, applied.effects, applied.previous, image),
    };
  }

  /** 退出・切断のあとに呼ぶ(部屋から外したあと)。待っている人が抜けたら進める。失敗は無視する */
  async onLeft(roomId: string, who: ParticipantIdentity): Promise<void> {
    try {
      const applied = await this.apply(roomId, (room) => ({
        type: 'left',
        who: playerKey(who),
        humansLeft: humansOf(room).length,
      }));
      if (applied.ok && applied.changed) {
        await this.publish(applied.room, applied.state, applied.effects, applied.previous);
      }
    } catch {
      // 退出の処理を止めない
    }
  }

  /** 入室した人へ、見せる形を送る(room_joined の直後)。game がない古い部屋には送らない */
  async sendViewTo(connectionId: string, room: Room): Promise<void> {
    if (room.game === null) return;
    await this.send(connectionId, {
      type: 'game_state',
      roomId: room.roomId,
      view: toGameView(room.game, humansOf(room).length),
    });
  }

  // ---- 内部 ----

  /** 失敗したら ErrorCode、成功なら null */
  private async dispatch(
    state: ConnectionState,
    message: GameClientMessage,
  ): Promise<ErrorCode | null> {
    switch (message.type) {
      case 'game_start':
      case 'game_skip': {
        if (state.roomId !== message.roomId) return 'invalid_field';
        const applied = await this.apply(message.roomId, (room) => {
          const by = this.keyOf(room, state.connectionId);
          if (by === null) return 'invalid_field';
          if (message.type === 'game_skip') return { type: 'skip', by };
          if (room.game?.phase !== 'lobby') return 'wrong_phase';
          const players = humansOf(room).map((p) => playerKey(p.identity));
          if (players.length < MIN_HUMANS) return 'not_enough_players';
          return { type: 'start', players };
        });
        if (!applied.ok) return applied.error;
        if (applied.changed)
          await this.publish(applied.room, applied.state, applied.effects, applied.previous);
        return null;
      }
      case 'vote_submit': {
        if (state.roomId !== message.roomId) return 'invalid_field';
        const applied = await this.apply(message.roomId, (room) => {
          const by = this.keyOf(room, state.connectionId);
          if (by === null) return 'invalid_field';
          return { type: 'vote', by, drawingId: message.drawingId };
        });
        if (!applied.ok) return applied.error;
        if (applied.changed)
          await this.publish(applied.room, applied.state, applied.effects, applied.previous);
        return null;
      }
      case 'game_stay': {
        if (state.roomId !== message.roomId) return 'invalid_field';
        const applied = await this.apply(message.roomId, (room) => {
          const by = this.keyOf(room, state.connectionId);
          if (by === null) return 'invalid_field';
          return { type: 'stay', by, humans: humansOf(room).length };
        });
        if (!applied.ok) return applied.error;
        if (applied.changed)
          await this.publish(applied.room, applied.state, applied.effects, applied.previous);
        return null;
      }
      case 'comment_submit':
        return 'wrong_phase';
    }
  }

  /**
   * comment_submit。次の順に検査して、最初に引っかかったものを返す(本文は、検査のあと、どこにも保存・記録しない):
   * 場面とモード(wrong_phase)→ 連投(rate_limited)→ 整形と長さ(invalid_field)→ 禁止語(comment_blocked)→ 規則(wrong_phase、invalid_word)。
   * 受け付けたら lastCommentAt を更新する(拒否では更新しない)。whats_this は、全員へ comment_added を送り、保存しない
   */
  private async comment(
    state: ConnectionState,
    message: CommentSubmit,
  ): Promise<{ error: ErrorCode | null; state: ConnectionState }> {
    const fail = (error: ErrorCode) => ({ error, state });
    if (state.roomId !== message.roomId) return fail('invalid_field');
    const room = await this.readLiveRoom(message.roomId);
    if (room === null) return fail('room_not_found');
    const by = this.keyOf(room, state.connectionId);
    if (by === null) return fail('invalid_field');
    const game = room.game;
    if (
      game === null ||
      game.phase !== 'playing' ||
      (game.mode !== 'whats_this' && game.mode !== 'picture_chain')
    ) {
      return fail('wrong_phase');
    }
    const now = this.clock.now();
    if (state.lastCommentAt != null && now - state.lastCommentAt < COMMENT_INTERVAL_MS) {
      return fail('rate_limited');
    }
    const text = sanitizeComment(message.text);
    if (!isValidCommentLength(text)) return fail('invalid_field');
    if (containsBannedWord(text)) return fail('comment_blocked');
    const commentId = this.newId();
    const applied = await this.apply(message.roomId, (r) => {
      const key = this.keyOf(r, state.connectionId);
      return key === null ? 'invalid_field' : { type: 'comment', by: key, text, commentId };
    });
    if (!applied.ok) return fail(applied.error);
    const prev = applied.previous;
    if (prev.phase === 'playing' && prev.mode === 'whats_this') {
      // 状態が進んだ(changed)のは、この答えが正解で、ラウンドに勝ったときだけ(間違いは状態を変えない)。
      // 勝った答えは、ラウンドが終わる瞬間に届くので、秘密の言葉が先に漏れることはない
      const correct = applied.changed;
      await this.deliverComment(applied.room, by, prev.roundDrawingId, commentId, text, correct);
    }
    if (applied.changed) {
      await this.publish(applied.room, applied.state, applied.effects, applied.previous);
    }
    return { error: null, state: { ...state, lastCommentAt: now } };
  }

  /** whats_this の答えを、人の全員へ送る(送信者にも)。保存しない。correct はラウンドに勝った答えだけ真 */
  private async deliverComment(
    room: Room,
    by: PlayerKey,
    drawingId: string | null,
    commentId: string,
    text: string,
    correct: boolean,
  ): Promise<void> {
    const sender = identityFromKey(by);
    if (sender === null || drawingId === null) return;
    for (const p of humansOf(room)) {
      await this.send(p.connectionId, {
        type: 'comment_added',
        roomId: room.roomId,
        commentId,
        drawingId,
        sender,
        text,
        correct,
      });
    }
  }

  /**
   * 読む → reduceGame → updateGame(CAS)。衝突したら、読み直してやり直す。
   * build が ErrorCode を返したら、その時点で失敗にする。状態が変わらなければ changed: false
   */
  private async apply(
    roomId: string,
    build: (room: Room) => GameEvent | ErrorCode,
  ): Promise<Applied> {
    for (let attempt = 0; attempt < this.maxRetries; attempt += 1) {
      const room = await this.readLiveRoom(roomId);
      if (room === null) return { ok: false, error: 'room_not_found' };
      const game = room.game;
      if (game === null) return { ok: false, error: 'wrong_phase' };
      const event = build(room);
      if (typeof event === 'string') return { ok: false, error: event };
      const reduced = reduceGame(game, event, this.context());
      if (!reduced.ok) return { ok: false, error: reduced.error };
      if (reduced.state === game) {
        return {
          ok: true,
          room,
          previous: game,
          state: game,
          changed: false,
          effects: reduced.effects,
        };
      }
      const written = await this.store.updateGame(roomId, game.version, reduced.state);
      if (written.ok) {
        return {
          ok: true,
          room: written.room,
          previous: game,
          state: reduced.state,
          changed: true,
          effects: reduced.effects,
        };
      }
      if (written.reason === 'not_found') return { ok: false, error: 'room_not_found' };
      // conflict: 読み直して、もう一度
    }
    return { ok: false, error: 'internal_error' };
  }

  /** 更新後の状態(game_state)を人の全員へ、続けて reduceGame が返した送信を送る */
  private async publish(
    room: Room,
    state: GameData,
    effects: GameEffect[],
    previous: GameData | null,
    image?: DrawingImage,
  ): Promise<void> {
    const humans = humansOf(room);
    const view = toGameView(state, humans.length);
    for (const p of humans) {
      await this.send(p.connectionId, { type: 'game_state', roomId: room.roomId, view });
    }
    for (const effect of effects) {
      for (const p of humans) {
        if (effect.to === 'all' || effect.to === playerKey(p.identity)) {
          await this.send(p.connectionId, effect.message);
        }
      }
    }
    await this.afterPhaseChange(room, previous, state);
    await this.sendSecret(room, previous, state);
    await this.runJudge(room, previous, state);
    await this.runReader(room, previous, state, image);
  }
  /**
   * 場面(phase)が変わったときの後始末。
   * - playing になった、または playing でなくなった: 部屋の一覧の inGame が変わるので、一覧の更新を頼む
   * - finished から lobby に戻った(Stay): 前のゲームの絵を消す。失敗しても、ゲームは進める
   */
  private async afterPhaseChange(
    room: Room,
    previous: GameData | null,
    state: GameData,
  ): Promise<void> {
    if (previous === null) return;
    if (previous.phase === 'finished' && state.phase === 'lobby') {
      try {
        await this.store.clearDrawings(room.roomId);
      } catch {
        // 絵が残っても、次のゲームの規則は絵の ID で見るので壊れない
      }
    }
    if ((previous.phase === 'playing') !== (state.phase === 'playing') && room.geohash !== null) {
      try {
        await this.ports.roomsChanged(room.geohash);
      } catch {
        // 一覧の更新の失敗で、ゲームを止めない
      }
    }
  }
  /**
   * picture_chain が reading に入ったとき(更新の前は、同じ Turn の reading でない)、AI に絵を1回だけ読ませ、
   * 答えを read として反映して送る。読めない場合(読み手なし、絵の中身がない、1日の上限、失敗、時間切れ)は words: null。
   * 入った書き込みに勝った処理だけがここに来る。反映は、読み直した状態に規則をかけるので、
   * 先に skip などで reading が終わっていれば wrong_phase になり、答えは捨てられる(遅れた答え)。
   * 読む間、次の人は待つ(Lambda の drawing_submit の中で待つ。判断 33)
   */
  private async runReader(
    room: Room,
    previous: GameData | null,
    state: GameData,
    image: DrawingImage | undefined,
  ): Promise<void> {
    const reading = (g: GameData | null): number | null =>
      g !== null && g.phase === 'playing' && g.mode === 'picture_chain' && g.step === 'reading'
        ? g.cursor
        : null;
    const turn = reading(state);
    if (turn === null || reading(previous) === turn) return;
    try {
      const words = await this.askReader(room, image);
      const applied = await this.apply(room.roomId, () => ({ type: 'read', turn, words }));
      if (applied.ok && applied.changed) {
        await this.publish(applied.room, applied.state, applied.effects, applied.previous);
      }
    } catch {
      // 読み取りの失敗で、ほかの処理を止めない。reading のままなら、45 秒後の skip で進める
    }
  }
  /**
   * AI に絵を読ませる。使えないとき(読み手なし、絵の中身がない、1日の上限、失敗、答えの形が違う)は null。例外は投げない。
   * 渡すのは絵1枚だけ(前の単語、名前は渡さない)。1日の上限は ai_comment と同じカウンターで、部屋の窓は使わない
   */
  private async askReader(room: Room, image: DrawingImage | undefined): Promise<string[] | null> {
    try {
      if (this.aiWordReader === undefined) return null;
      if (image === undefined || image.imageData === null) return null;
      const slot = await this.store.claimAiSlot(room.roomId, this.clock.now(), {
        windowMs: 0,
        dailyCap: this.dailyCap,
      });
      if (!slot.ok) {
        if (slot.reason === 'daily_cap') {
          this.log(JSON.stringify({ type: 'ai_daily_cap_reached', cap: this.dailyCap }));
        }
        return null;
      }
      const result = await this.aiWordReader.read({
        roomId: room.roomId,
        imageData: image.imageData,
      });
      return result.ok ? result.words : null;
    } catch {
      return null;
    }
  }
  /**
   * 描いて投票が judging に入ったとき(更新の前は judging でない)、AI 審査員を1回だけ呼び、
   * 答えを judged、使えなければ judge_failed として反映して送る。入った書き込みに勝った処理だけが
   * ここに来るので、1つのゲームで1回になる。反映は、読み直した状態に規則をかけるので、
   * 先に skip などで judging が終わっていれば wrong_phase になり、答えは捨てられる
   */
  private async runJudge(room: Room, previous: GameData | null, state: GameData): Promise<void> {
    const inJudging = (g: GameData | null): boolean =>
      g !== null &&
      g.phase === 'playing' &&
      (g.mode === 'theme_contest' || g.mode === 'find_the_one') &&
      g.step === 'judging';
    if (!inJudging(state) || inJudging(previous)) return;
    try {
      const outcome = await this.askJudge(room, state);
      const applied = await this.apply(room.roomId, () =>
        outcome === null
          ? { type: 'judge_failed' }
          : { type: 'judged', drawingId: outcome.winnerId, reason: outcome.reason },
      );
      if (applied.ok && applied.changed) {
        await this.publish(applied.room, applied.state, applied.effects, applied.previous);
      }
    } catch {
      // 審査の失敗で、ほかの処理を止めない。judging のままなら、skip で終われる
    }
  }
  /**
   * 審査員に聞く。使えないとき(審査員なし、画像が2枚未満、1日の上限、失敗、答えの形が違う)は null。例外は投げない。
   * 渡すのは、お題と同点の絵だけ(名前・票・票数は渡さない)。1日の上限は ai_comment と同じカウンターで、部屋の窓は使わない
   */
  private async askJudge(
    room: Room,
    state: GameData,
  ): Promise<{ winnerId: string; reason: string } | null> {
    try {
      if (this.aiJudge === undefined) return null;
      if (
        state.phase !== 'playing' ||
        (state.mode !== 'theme_contest' && state.mode !== 'find_the_one')
      ) {
        return null;
      }
      const stored = await this.store.listDrawings(room.roomId);
      const images = tiedDrawings(state).flatMap((id) => {
        const found = stored.find((d) => d.drawingId === id);
        return found !== undefined && found.image.imageData !== null
          ? [{ id, imageData: found.image.imageData }]
          : [];
      });
      if (images.length < 2) return null;
      const slot = await this.store.claimAiSlot(room.roomId, this.clock.now(), {
        windowMs: 0,
        dailyCap: this.dailyCap,
      });
      if (!slot.ok) {
        if (slot.reason === 'daily_cap') {
          this.log(JSON.stringify({ type: 'ai_daily_cap_reached', cap: this.dailyCap }));
        }
        return null;
      }
      const result = await this.aiJudge.judge({
        roomId: room.roomId,
        prompt: state.prompt,
        images,
      });
      if (!result.ok || !images.some((i) => i.id === result.winnerId)) return null;
      const reason = cleanJudgeReason(result.reason);
      return reason === null ? null : { winnerId: result.winnerId, reason };
    } catch {
      return null;
    }
  }

  /**
   * whats_this で、新しいラウンドが始まったとき(ゲームの開始、正解、スキップ、出題者の退出のあと)、
   * 秘密の言葉を、そのラウンドの出題者の接続だけへ送る。ほかのメッセージには、秘密の言葉を入れない
   */
  private async sendSecret(room: Room, previous: GameData | null, state: GameData): Promise<void> {
    const to = secretRecipient(state);
    if (to === null || state.phase !== 'playing' || state.mode !== 'whats_this') return;
    if (
      previous !== null &&
      previous.phase === 'playing' &&
      previous.mode === 'whats_this' &&
      previous.round === state.round &&
      previous.secretWord === state.secretWord
    ) {
      return; // 同じラウンドの続き
    }
    for (const p of humansOf(room)) {
      if (playerKey(p.identity) === to) {
        await this.send(p.connectionId, {
          type: 'game_secret',
          roomId: room.roomId,
          round: state.round,
          word: state.secretWord,
        });
      }
    }
  }

  private context(): GameContext {
    return { now: this.clock.now(), random: this.random, enabledModes: this.enabledModes };
  }

  private keyOf(room: Room, connectionId: string): PlayerKey | null {
    const p = room.participants.find((x) => x.connectionId === connectionId);
    return p === undefined ? null : playerKey(p.identity);
  }

  /** 期限切れは、ないものとして扱う */
  private async readLiveRoom(roomId: string): Promise<Room | null> {
    const room = await this.store.getRoomById(roomId);
    if (room === null || room.expiresAt <= this.clock.now()) return null;
    // 古い形の picture_chain は、いま読み出すときに v3 の形へ読み替える(判断 35)
    return room.game === null ? room : { ...room, game: migrateGame(room.game) };
  }

  private sendError(connectionId: string, code: ErrorCode): Promise<void> {
    return this.send(connectionId, { type: 'error', code, message: ERROR_TEXT[code] });
  }

  /** 送信の失敗は、ほかの参加者への送信を止めない */
  private async send(connectionId: string, message: ServerMessage): Promise<void> {
    try {
      await this.ports.send(connectionId, message);
    } catch {
      // 切断済みなど
    }
  }
}
