import { describe, expect, it, vi } from 'vitest';
import { botConnectionId, guardBotPorts, isBotConnectionId } from './bot-ports.js';
import type { ServerMessage } from './messages.js';
import type { ServicePorts } from './room-service.js';

const msg = { type: 'ai_comment', roomId: 'r1', text: 'x' } as unknown as ServerMessage;

function makeInner() {
  const send = vi.fn();
  const roomsChanged = vi.fn();
  const ports: ServicePorts = { send, roomsChanged };
  return { ports, send, roomsChanged };
}

describe('guardBotPorts', () => {
  it('bot: 宛ての send は渡さない', () => {
    const { ports, send } = makeInner();
    guardBotPorts(ports).send(botConnectionId('r1'), msg);
    expect(send).not.toHaveBeenCalled();
  });
  it('通常の接続 ID は渡す', () => {
    const { ports, send } = makeInner();
    guardBotPorts(ports).send('conn-1', msg);
    expect(send).toHaveBeenCalledWith('conn-1', msg);
  });
  it('roomsChanged はそのまま渡す', () => {
    const { ports, roomsChanged } = makeInner();
    guardBotPorts(ports).roomsChanged('abc123');
    expect(roomsChanged).toHaveBeenCalledWith('abc123');
  });
  it('二重に包んでも内側の send は 1 回だけ呼ばれる', () => {
    const { ports, send } = makeInner();
    const twice = guardBotPorts(guardBotPorts(ports));
    twice.send('conn-1', msg);
    twice.send(botConnectionId('r1'), msg);
    expect(send).toHaveBeenCalledTimes(1);
  });
  it('isBotConnectionId は接頭辞で判定する', () => {
    expect(isBotConnectionId('bot:r1')).toBe(true);
    expect(isBotConnectionId('conn-1')).toBe(false);
  });
});
