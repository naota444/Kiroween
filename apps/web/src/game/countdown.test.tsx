import type { GameView, ParticipantIdentity } from '@doodle-nearby/core';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { Countdown } from '../components/countdown.js';
import { GamePanel } from '../components/game-panel.js';
import {
  COUNTDOWN_WARN_SECONDS,
  formatCountdown,
  isCountdownWarning,
  secondsLeft,
} from './countdown.js';
import { roleOf } from './role.js';
import {
  KEYS,
  chainView,
  finishedStayView,
  judgingView,
  lobbyView,
  storyView,
  votingView,
  who,
  whatsThisView,
} from './test-support.js';

// プレイテスト 4: 残り時間(判断 45、Property 35)
vi.mock('../components/canvas-pad.js', () => ({ CanvasPad: () => null }));

describe('secondsLeft、formatCountdown、isCountdownWarning', () => {
  it('切り上げる。0 で止まる', () => {
    expect(secondsLeft(61_000, 1_000)).toBe(60);
    expect(secondsLeft(61_000, 1_001)).toBe(60);
    expect(secondsLeft(61_000, 1_999)).toBe(60);
    expect(secondsLeft(61_000, 2_000)).toBe(59);
    expect(secondsLeft(61_000, 60_999)).toBe(1);
    expect(secondsLeft(61_000, 61_000)).toBe(0);
    expect(secondsLeft(61_000, 99_000)).toBe(0);
  });
  it('m:ss', () => {
    expect(formatCountdown(42)).toBe('0:42');
    expect(formatCountdown(60)).toBe('1:00');
    expect(formatCountdown(5)).toBe('0:05');
    expect(formatCountdown(0)).toBe('0:00');
    expect(formatCountdown(-3)).toBe('0:00');
  });
  it('10 秒以下で印が付く', () => {
    expect(COUNTDOWN_WARN_SECONDS).toBe(10);
    expect(isCountdownWarning(11)).toBe(false);
    expect(isCountdownWarning(10)).toBe(true);
    expect(isCountdownWarning(0)).toBe(true);
  });
});

describe('Countdown の部品', () => {
  const view = storyView(2, 0, 10_000); // 締め切りは 70_000
  it('残りを m:ss で出す。10 秒より多いときは印なし', () => {
    const html = renderToString(<Countdown game={view} now={28_000} />);
    expect(html).toContain('>0:42<');
    expect(html).not.toContain('countdown--warn');
    expect(html).toContain('aria-label="Time left 0:42"');
    expect(html).not.toContain('aria-live');
  });
  it('10 秒以下は印が付き、締め切りを過ぎても 0:00 のまま', () => {
    expect(renderToString(<Countdown game={view} now={60_000} />)).toContain('countdown--warn');
    const over = renderToString(<Countdown game={view} now={90_000} />);
    expect(over).toContain('>0:00<');
  });
  it('締め切りがないとき(lobby、finished、ゲームなし)は何も出さない', () => {
    expect(renderToString(<Countdown game={lobbyView(2)} now={1} />)).toBe('');
    expect(renderToString(<Countdown game={finishedStayView(2, [])} now={1} />)).toBe('');
    expect(renderToString(<Countdown game={null} now={1} />)).toBe('');
  });
});

describe('役割ごとの帯に出る', () => {
  function render(game: GameView, key: string): string {
    const you: ParticipantIdentity = who(key);
    return renderToString(
      <GamePanel
        game={game}
        role={roleOf(game, you)}
        roomId="r1"
        you={you}
        sendStatus="idle"
        onAction={vi.fn()}
        onSendMessage={vi.fn()}
        now={(game.skipAvailableAt ?? 0) - 42_000}
      />,
    );
  }
  const inside = (html: string, band: string) => {
    const i = html.indexOf(band);
    expect(i, band).toBeGreaterThanOrEqual(0);
    return html.indexOf('0:42', i) > i;
  };

  it('描く人は turn-bar の右端(story も、ほかのモードも)', () => {
    const story = storyView(3, 1, 10_000);
    expect(inside(render(story, KEYS[1]), 'turn-bar__countdown')).toBe(true);
    const chain = chainView(3, 1, 'drawing', ['dr1']);
    expect(inside(render(chain, KEYS[1]), 'turn-bar__countdown')).toBe(true);
  });
  it('答える人は、入力欄の上', () => {
    const guessing = whatsThisView(3, 1, 'guessing');
    const guesser = KEYS.find((k) => roleOf(guessing, who(k)) === 'answerer') as string;
    const html = render(guessing, guesser);
    expect(inside(html, 'answer-panel__countdown')).toBe(true);
    expect(html.indexOf('answer-panel__countdown')).toBeLessThan(html.indexOf('<input'));
  });
  it('投票する人、待つ人、観戦の人、AI を待つ人は、status-panel の1行目の右側', () => {
    const voting = votingView(3);
    expect(inside(render(voting, KEYS[0]), 'status-panel__countdown')).toBe(true);
    const story = storyView(3, 1, 10_000);
    expect(inside(render(story, KEYS[0]), 'status-panel__countdown')).toBe(true); // 待つ人
    expect(inside(render(story, KEYS[3]), 'status-panel__countdown')).toBe(true); // 観戦の人
    expect(inside(render(judgingView(2), KEYS[0]), 'status-panel__countdown')).toBe(true);
    const reading = chainView(3, 1, 'reading', ['dr1', 'dr2']);
    expect(inside(render(reading, KEYS[0]), 'status-panel__countdown')).toBe(true);
  });
  it('lobby と finished の帯には出ない', () => {
    expect(render(lobbyView(2), KEYS[0])).not.toContain('countdown');
    expect(render(finishedStayView(2, []), KEYS[0])).not.toContain('countdown');
  });
});
