import type { ServicePorts } from './room-service.js';

export const BOT_CONNECTION_PREFIX = 'bot:';
export const botConnectionId = (roomId: string): string => `${BOT_CONNECTION_PREFIX}${roomId}`;
export const isBotConnectionId = (id: string): boolean => id.startsWith(BOT_CONNECTION_PREFIX);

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
