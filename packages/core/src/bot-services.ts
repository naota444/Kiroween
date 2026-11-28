import { BotService, type BotServiceOptions } from './bot-service.js';
import { guardBotPorts } from './bot-ports.js';
import { RoomService, type RoomServiceOptions } from './room-service.js';

export type BotRoomServicesOptions = RoomServiceOptions &
  Omit<BotServiceOptions, 'roomService' | 'store' | 'ports'>;

/**
 * RoomService と BotService を組み立てる唯一の場所。
 * bot: 宛ての送信を捨てるポートを、両方に渡す(local-server と Lambda は、
 * RoomService を直接作らず、このファクトリを使う)。
 */
export function createBotRoomServices(options: BotRoomServicesOptions): {
  roomService: RoomService;
  botService: BotService;
} {
  // ボットの絵が1枚もないと、返信のときに初めて失敗する。起動時に分かるようにする
  if (options.preparedDrawings.length === 0) {
    throw new Error('createBotRoomServices requires at least one prepared drawing');
  }
  const ports = guardBotPorts(options.ports);
  const roomService = new RoomService({ ...options, ports });
  const botService = new BotService({ ...options, roomService, store: options.store, ports });
  return { roomService, botService };
}
