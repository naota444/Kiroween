import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { roleOf } from '../game/role.js';
import { KEYS, lobbyView, storyView, who } from '../game/test-support.js';
import { GamePanel } from './game-panel.js';

const noop = vi.fn();

function render(
  game: ReturnType<typeof storyView> | null,
  youKey: string,
  skipVisible = false,
): string {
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
      skipVisible={skipVisible}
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

  it('描く番の人には、キャンバスと、1行の帯(Your turn、3/4 Twist)が出る。お題は帯に出さない', () => {
    const html = render(storyView(4, 2), KEYS[2]);
    expect(html).toContain('<canvas');
    expect(html).toContain('Your turn');
    expect(html).toContain('<span class="turn-bar__panel">3/4 Twist</span>');
    expect(html).not.toContain('Story:');
    expect(html).not.toContain('turn-bar__prompt');
  });
  it('2人の story も、4コマの案内(1/4 Beginning)が出る', () => {
    const html = render(storyView(2, 0), KEYS[0]);
    expect(html).toContain('1/4 Beginning');
    expect(render(storyView(2, 3), KEYS[1])).toContain('4/4 Ending');
  });
  it('描く人の帯は1つで、Your turn、コマ、Skip、残り時間の順', () => {
    const html = render(storyView(3, 1, 10_000), KEYS[1], true);
    expect(html.match(/class="turn-bar[ "]/g)?.length).toBe(1);
    const order = ['turn-bar__title', 'turn-bar__panel', 'game-panel__skip', 'turn-bar__countdown'];
    const at = order.map((name) => html.indexOf(name));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });
  it('順番を繰り返すコマでは、turn の人が描く人になる(2人の3コマ目は1人目)', () => {
    const view = storyView(2, 2);
    expect(render(view, KEYS[0])).toContain('Your turn');
    expect(render(view, KEYS[1])).not.toContain('Your turn');
  });

  it('待っている人には、いま描く人の名札が出て、キャンバスは出ない', () => {
    const html = render(storyView(3, 1), KEYS[0]);
    expect(html).not.toContain('<canvas');
    expect(html).toContain('aria-label="blue dog"');
    expect(html).toContain('Story: A cat goes on an adventure');
    expect(html).toContain('is drawing panel 2: Middle');
    expect(html).not.toContain('Your turn');
  });

  it('途中参加の人(Spectator)には、見ているだけの案内が出る。スキップは出ない', () => {
    const view = storyView(2, 0);
    const html = render(view, KEYS[3], true);
    expect(html).toContain('You are watching');
    expect(html).not.toContain('<canvas');
    expect(html).not.toContain('game-panel__skip');
  });

  it('Skip ボタンは、自動スキップがあきらめたとき(skipVisible)だけ出る(参加者だけ)', () => {
    const view = storyView(3, 1, 10_000);
    expect(render(view, KEYS[0])).not.toContain('game-panel__skip');
    expect(render(view, KEYS[0], true)).toContain('game-panel__skip');
    expect(render(view, KEYS[1], true)).toContain('game-panel__skip');
  });

  it('文字入力欄がない', () => {
    for (const html of [
      render(lobbyView(2), KEYS[0]),
      render(storyView(3, 0), KEYS[0]),
      render(storyView(3, 1), KEYS[0]),
    ]) {
      expect(html).not.toContain('<input');
      expect(html).not.toContain('<textarea');
      expect(html).not.toContain('contenteditable');
    }
  });
});
