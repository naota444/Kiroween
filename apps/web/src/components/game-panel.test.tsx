import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { roleOf } from '../game/role.js';
import { KEYS, lobbyView, storyView, who } from '../game/test-support.js';
import { SKIP_AFTER_MS } from '@doodle-nearby/core';
import { GamePanel } from './game-panel.js';

const noop = vi.fn();

function render(game: ReturnType<typeof storyView> | null, youKey: string, now?: number): string {
  const you = who(youKey);
  return renderToString(
    <GamePanel
      game={game}
      role={roleOf(game, you)}
      roomId="r1"
      you={you}
      sendStatus="idle"
      onAction={noop}
      onSendMessage={noop}
      {...(now === undefined ? {} : { now })}
    />,
  );
}

describe('GamePanel', () => {
  it('lobby: 人が1人のときは、Start が押せず、案内が出る', () => {
    const html = render(lobbyView(1), KEYS[0]);
    expect(html).toContain('start-bar__button');
    expect(html).toMatch(/<button[^>]*start-bar__button[^>]*disabled=""/);
    expect(html).toContain('Need 2 or more players. Open this room in another tab or device.');
    expect(html).toContain('<canvas');
  });

  it('lobby: 人が2人以上のときは、Start が押せて、案内は出ない', () => {
    for (const humans of [2, 5]) {
      const html = render(lobbyView(humans), KEYS[0]);
      expect(html).not.toMatch(/<button[^>]*start-bar__button[^>]*disabled=""/);
      expect(html).not.toContain('Need 2 or more players');
    }
  });

  it('game がない古い部屋と finished は、キャンバスだけ(Start もスキップもない)', () => {
    for (const html of [render(null, KEYS[0])]) {
      expect(html).toContain('<canvas');
      expect(html).not.toContain('start-bar');
      expect(html).not.toContain('turn-bar');
    }
  });

  it('描く番の人には、キャンバスと、段階の名前つきの案内が出る', () => {
    const html = render(storyView(4, 2), KEYS[2], 0);
    expect(html).toContain('<canvas');
    expect(html).toContain('Your turn');
    // お題が出る。コマの案内(Panel 3 of 4: Twist)は、タスク 2.9 で足す
    expect(html).toContain('A cat goes on an adventure');
  });

  it('待っている人には、いま描く人の名札が出て、キャンバスは出ない', () => {
    const html = render(storyView(3, 1), KEYS[0], 0);
    expect(html).not.toContain('<canvas');
    expect(html).toContain('Waiting for');
    expect(html).toContain('aria-label="blue dog"');
  });

  it('途中参加の人(Spectator)には、見ているだけの案内が出る。スキップは出ない', () => {
    const view = storyView(2, 0);
    const html = render(view, KEYS[3], (view.skipAvailableAt ?? 0) + 1);
    expect(html).toContain('You are watching');
    expect(html).not.toContain('<canvas');
    expect(html).not.toContain('game-panel__skip');
  });

  it('スキップは、待ちが明けてから出る(参加者だけ)', () => {
    const view = storyView(3, 1, 10_000);
    const at = 10_000 + SKIP_AFTER_MS;
    expect(render(view, KEYS[0], at - 1)).not.toContain('game-panel__skip');
    expect(render(view, KEYS[0], at)).toContain('game-panel__skip');
    expect(render(view, KEYS[1], at)).toContain('game-panel__skip');
  });

  it('文字入力欄がない', () => {
    for (const html of [
      render(lobbyView(2), KEYS[0]),
      render(storyView(3, 0), KEYS[0], 0),
      render(storyView(3, 1), KEYS[0], 0),
    ]) {
      expect(html).not.toContain('<input');
      expect(html).not.toContain('<textarea');
      expect(html).not.toContain('contenteditable');
    }
  });
});
