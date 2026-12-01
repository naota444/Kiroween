import { describe, expect, it, vi } from 'vitest';
import { botConnectionId, botNumberOf, guardBotPorts, isBotConnectionId } from './bot-ports.js';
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

describe('botConnectionId (複数のボット)', () => {
  it('n を省略するか 1 なら、今までどおり bot:<roomId>', () => {
    expect(botConnectionId('r1')).toBe('bot:r1');
    expect(botConnectionId('r1', 1)).toBe('bot:r1');
  });

  it('n が 2 以上なら bot:<roomId>:<n>', () => {
    expect(botConnectionId('r1', 2)).toBe('bot:r1:2');
    expect(botConnectionId('r1', 5)).toBe('bot:r1:5');
  });

  it('どの番号も isBotConnectionId に当たり、番号が違えば ID も違う', () => {
    const ids = [1, 2, 3, 4, 5].map((n) => botConnectionId('r1', n));
    expect(new Set(ids).size).toBe(5);
    for (const id of ids) expect(isBotConnectionId(id)).toBe(true);
  });

  it('botNumberOf は、この部屋のボットの番号を返し、それ以外は null', () => {
    expect(botNumberOf('bot:r1', 'r1')).toBe(1);
    expect(botNumberOf('bot:r1:3', 'r1')).toBe(3);
    expect(botNumberOf('bot:r2', 'r1')).toBeNull();
    expect(botNumberOf('bot:r1:x', 'r1')).toBeNull();
    expect(botNumberOf('bot:r1:1', 'r1')).toBeNull();
    expect(botNumberOf('conn-1', 'r1')).toBeNull();
  });

  it('guardBotPorts は、2 体目以降のボット宛ての send も渡さない', () => {
    const { ports, send } = makeInner();
    guardBotPorts(ports).send(botConnectionId('r1', 3), msg);
    expect(send).not.toHaveBeenCalled();
  });
});
