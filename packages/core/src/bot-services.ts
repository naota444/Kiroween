import { MockAiJudge, type AiJudge } from './ai-judge.js';
import { MockAiWordReader, type AiWordReader } from './ai-word-reader.js';
import { BotService, type BotServiceOptions } from './bot-service.js';
import { guardBotPorts } from './bot-ports.js';
import { GameService } from './game-service.js';
import type { RoomMode } from './room-modes.js';
import { RoomService, type RoomServiceOptions } from './room-service.js';

export type BotRoomServicesOptions = Omit<RoomServiceOptions, 'gameService'> &
  Omit<BotServiceOptions, 'roomService' | 'store' | 'ports'> & {
    /** start でモードを選ぶ対象。既定は ENABLED_MODES(テストは ROOM_MODES を渡せる) */
    enabledModes?: readonly RoomMode[];
    /** 描いて投票の同点を決める AI 審査員。既定は MockAiJudge(Bedrock は呼ばない) */
    aiJudge?: AiJudge;
    /** picture_chain の絵を英単語として読む AI。既定は MockAiWordReader(Bedrock は呼ばない) */
    aiWordReader?: AiWordReader;
  };

/**
 * RoomService と BotService を組み立てる唯一の場所。
 * bot: 宛ての送信を捨てるポートを、両方に渡す(local-server と Lambda は、
 * RoomService を直接作らず、このファクトリを使う)。
 */
export function createBotRoomServices(options: BotRoomServicesOptions): {
  roomService: RoomService;
  botService: BotService;
  gameService: GameService;
} {
  // ボットの絵が1枚もないと、返信のときに初めて失敗する。起動時に分かるようにする
  if (options.preparedDrawings.length === 0) {
    throw new Error('createBotRoomServices requires at least one prepared drawing');
  }
  const ports = guardBotPorts(options.ports);
  // ゲームの進行。RoomService は、ゲームの操作と絵の門番を、これに任せる
  const gameService = new GameService({
    store: options.store,
    ports,
    ...(options.clock === undefined ? {} : { clock: options.clock }),
    ...(options.random === undefined ? {} : { random: options.random }),
    ...(options.newId === undefined ? {} : { newId: options.newId }),
    ...(options.enabledModes === undefined ? {} : { enabledModes: options.enabledModes }),
    aiJudge: options.aiJudge ?? new MockAiJudge(),
    aiWordReader: options.aiWordReader ?? new MockAiWordReader(),
    ...(options.aiLimits === undefined ? {} : { aiLimits: options.aiLimits }),
    ...(options.log === undefined ? {} : { log: options.log }),
  });
  const roomService = new RoomService({ ...options, ports, gameService });
  const botService = new BotService({ ...options, roomService, store: options.store, ports });
  return { roomService, botService, gameService };
}
