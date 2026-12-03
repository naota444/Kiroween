import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { RoomSummary } from '@doodle-nearby/core';
import { INITIAL_STATE } from '../state/app-state.js';
import { EntryScreen } from './entry-screen.js';

const noop = vi.fn();
const room = (n: number): RoomSummary => ({
  roomId: `r${n}`,
  roomCode: ``,
  geohash: 'xn76ur',
  participantCount: 1,
  sameHash: true,
  inGame: false,
});
const ready = { status: 'ready', geohash: 'xn76ur' } as const;
const rooms = [room(1), room(2), room(3)];

describe('EntryScreen', () => {
  it('location:unavailable のときテンキーと作成ボタンが出る', () => {
    const html = renderToString(
      <EntryScreen
        location={{ status: 'unavailable' }}
        rooms={null}
        entry={INITIAL_STATE.entry}
        onAction={noop}
        onSendMessage={noop}
      />,
    );
    // テンキーの数字ボタンが出ている
    expect(html).toContain('>1<');
    // Create a new room ボタンが出ている
    expect(html).toContain('Create a new room');
  });

  it("rooms が空配列のとき 'No rooms nearby yet.' が出る", () => {
    const html = renderToString(
      <EntryScreen
        location={{ status: 'ready', geohash: 'xn76ur' }}
        rooms={[]}
        entry={INITIAL_STATE.entry}
        onAction={noop}
        onSendMessage={noop}
      />,
    );
    expect(html).toContain('No rooms nearby yet.');
  });

  it('entry.error があればエラー文言が出る', () => {
    const html = renderToString(
      <EntryScreen
        location={{ status: 'pending' }}
        rooms={null}
        entry={{ ...INITIAL_STATE.entry, error: 'Something went wrong. Please try again.' }}
        onAction={noop}
        onSendMessage={noop}
      />,
    );
    expect(html).toContain('Something went wrong. Please try again.');
  });

  it("location:pending のとき 'Finding rooms near you' が出る", () => {
    const html = renderToString(
      <EntryScreen
        location={{ status: 'pending' }}
        rooms={null}
        entry={INITIAL_STATE.entry}
        onAction={noop}
        onSendMessage={noop}
      />,
    );
    expect(html).toContain('Finding rooms near you');
  });

  it('位置ありのとき、Join with room code のボタンは部屋の一覧より上。Create は一覧の最後(判断 46)', () => {
    const html = renderToString(
      <EntryScreen
        location={ready}
        rooms={rooms}
        entry={INITIAL_STATE.entry}
        onAction={noop}
        onSendMessage={noop}
      />,
    );
    const join = html.indexOf('Join with room code');
    expect(join).toBeGreaterThanOrEqual(0);
    expect(join).toBeLessThan(html.indexOf('room-list'));
    expect(html.indexOf('1003')).toBeLessThan(html.indexOf('Create a new room'));
  });
  it('開いたテンキーも、部屋の一覧より上に出る', () => {
    const html = renderToString(
      <EntryScreen
        location={ready}
        rooms={rooms}
        entry={{ ...INITIAL_STATE.entry, showKeypad: true }}
        onAction={noop}
        onSendMessage={noop}
      />,
    );
    const keypad = html.indexOf('class="keypad"');
    expect(keypad).toBeGreaterThanOrEqual(0);
    expect(keypad).toBeLessThan(html.indexOf('room-list'));
  });
  it('取得中は、Finding rooms と Join with room code がこの順に出る', () => {
    const html = renderToString(
      <EntryScreen
        location={{ status: 'pending' }}
        rooms={null}
        entry={INITIAL_STATE.entry}
        onAction={noop}
        onSendMessage={noop}
      />,
    );
    expect(html.indexOf('Finding rooms near you')).toBeLessThan(
      html.indexOf('Join with room code'),
    );
  });
  it('位置なしの並び(テンキー、Create)は変わらない。Join with room code のボタンは出ない', () => {
    const html = renderToString(
      <EntryScreen
        location={{ status: 'unavailable' }}
        rooms={null}
        entry={INITIAL_STATE.entry}
        onAction={noop}
        onSendMessage={noop}
      />,
    );
    expect(html.indexOf('class="keypad"')).toBeLessThan(html.indexOf('Create a new room'));
    expect(html).not.toContain('Join with room code</button>');
  });
  it('HTML に input / textarea / contenteditable が含まれない', () => {
    const html = renderToString(
      <EntryScreen
        location={{ status: 'unavailable' }}
        rooms={null}
        entry={INITIAL_STATE.entry}
        onAction={noop}
        onSendMessage={noop}
      />,
    );
    expect(html).not.toContain('<input');
    expect(html).not.toContain('<textarea');
    expect(html).not.toContain('contenteditable');
  });
});
