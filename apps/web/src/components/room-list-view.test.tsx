import type { RoomSummary } from '@doodle-nearby/core';
import { vi, describe, expect, it } from 'vitest';
import { click, mount } from './dom-test-utils.js';
import { RoomListView } from './room-list-view.js';

const room = (over: Partial<RoomSummary> = {}): RoomSummary => ({
  roomId: 'r1',
  roomCode: '1234',
  geohash: 'xn76cy',
  participantCount: 2,
  sameHash: true,
  inGame: false,
  ...over,
});

describe('RoomListView: ゲーム中の部屋', () => {
  it('inGame の部屋は "In game" と出て、押せない', () => {
    const onJoin = vi.fn();
    const m = mount(
      <RoomListView
        rooms={[room({ inGame: true }), room({ roomId: 'r2', roomCode: '5678' })]}
        onJoin={onJoin}
        onCreateRoom={vi.fn()}
      />,
    );
    const cards = [...m.container.querySelectorAll<HTMLButtonElement>('.room-card')];
    expect(cards[0]?.textContent).toContain('In game');
    expect(cards[0]?.disabled).toBe(true);
    expect(cards[0]?.querySelector('.room-card__tag--game')).not.toBeNull();
    click(cards[0] as HTMLButtonElement);
    expect(onJoin).not.toHaveBeenCalled();
    // ゲーム中でない部屋は、今までどおり押せる
    expect(cards[1]?.textContent).not.toContain('In game');
    expect(cards[1]?.disabled).toBe(false);
    click(cards[1] as HTMLButtonElement);
    expect(onJoin).toHaveBeenCalledTimes(1);
    m.unmount();
  });
  it('満員の部屋は Full のまま。満員でゲーム中なら In game を優先する', () => {
    const m = mount(
      <RoomListView
        rooms={[
          room({ participantCount: 8 }),
          room({ roomId: 'r2', participantCount: 8, inGame: true }),
        ]}
        onJoin={vi.fn()}
        onCreateRoom={vi.fn()}
      />,
    );
    const cards = [...m.container.querySelectorAll('.room-card')];
    expect(cards[0]?.textContent).toContain('Full');
    expect(cards[1]?.textContent).toContain('In game');
    m.unmount();
  });
});
