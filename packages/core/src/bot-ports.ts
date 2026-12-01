import type { ServicePorts } from './room-service.js';

export const BOT_CONNECTION_PREFIX = 'bot:';
/**
 * ボットの接続 ID。n = 1 は bot:<roomId>(今までどおり)、n >= 2 は bot:<roomId>:<n>。
 * どちらも bot: で始まるので、isBotConnectionId と guardBotPorts がそのまま使える。
 */
export const botConnectionId = (roomId: string, n = 1): string =>
  n <= 1 ? `${BOT_CONNECTION_PREFIX}${roomId}` : `${BOT_CONNECTION_PREFIX}${roomId}:${n}`;
export const isBotConnectionId = (id: string): boolean => id.startsWith(BOT_CONNECTION_PREFIX);

/** この部屋のボットの接続 ID から、番号(1 以上)を取り出す。この部屋のボットでなければ null */
export function botNumberOf(connectionId: string, roomId: string): number | null {
  const first = botConnectionId(roomId);
  if (connectionId === first) return 1;
  const prefix = `${first}:`;
  if (!connectionId.startsWith(prefix)) return null;
  const rest = connectionId.slice(prefix.length);
  if (!/^\d+$/.test(rest)) return null;
  const n = Number(rest);
  return n >= 2 ? n : null;
}
// 包んだポートを覚えておく。冪等性は「包み済みならそのまま返す」ことで保証する
const guarded = new WeakSet<ServicePorts>();

/**
 * bot: 宛ての send を捨てるポートを返す。roomsChanged はそのまま渡す。
 * 冪等: すでに包んだポートを渡すと同じオブジェクトを返す(二重に包まない)。
 */
export function guardBotPorts(ports: ServicePorts): ServicePorts {
  if (guarded.has(ports)) return ports;
  const wrapped: ServicePorts = {
    send: (connectionId, message) =>
      isBotConnectionId(connectionId) ? undefined : ports.send(connectionId, message),
    roomsChanged: (geohash) => ports.roomsChanged(geohash),
  };
  guarded.add(wrapped);
  return wrapped;
}
