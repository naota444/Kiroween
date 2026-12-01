import type { ParticipantIdentity } from '@doodle-nearby/core';
import { COMMENT_INTERVAL_MS } from '@doodle-nearby/core';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  KEYS,
  finishedWhatsThisView,
  lobbyView,
  storyView,
  votingView,
  whatsThisView,
  who,
} from '../game/test-support.js';
import type { BoardDrawing } from '../state/app-state.js';
import { mount, click, type Mounted } from './dom-test-utils.js';
import { RoomScreen } from './room-screen.js';

// キャンバスは、この確認に関係しないので、置き換える(jsdom には canvas の描画がない)
vi.mock('./canvas-pad.js', () => ({ CanvasPad: () => <div data-testid="canvas" /> }));

let mounted: Mounted | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.useRealTimers();
});

const drawings: BoardDrawing[] = [
  { drawingId: 'dr1', seq: 1, sender: who(KEYS[0]), imageData: 'AAAA' },
];

function show(
  game: Parameters<typeof RoomScreen>[0]['game'],
  youKey: string,
  extra: Partial<Parameters<typeof RoomScreen>[0]> = {},
) {
  const you: ParticipantIdentity = who(youKey);
  const send = vi.fn();
  mounted = mount(
    <RoomScreen
      roomId="r1"
      roomCode="1234"
      game={game}
      you={you}
      participants={[you]}
      drawings={drawings}
      comment={null}
      sendStatus="idle"
      onAction={vi.fn()}
      onSendMessage={send}
      now={5_000}
      {...extra}
    />,
  );
  return { el: mounted.container, send };
}

const inputs = (el: HTMLElement) => el.querySelectorAll('input');

describe('whats_this の画面', () => {
  it('入力欄があるのは、答える人だけ(出題者・待つ人・観戦者・ロビー・描く場面・story・投票・終了には無い)', () => {
    const drawingStep = whatsThisView(3, 1, 'drawing');
    const guessing = whatsThisView(3, 1, 'guessing');
    const cases: [string, Parameters<typeof RoomScreen>[0]['game'], string, number][] = [
      ['答える人1', guessing, KEYS[1], 1],
      ['答える人2', guessing, KEYS[2], 1],
      ['出題者', guessing, KEYS[0], 0],
      ['描く場面のほかの人', drawingStep, KEYS[1], 0],
      ['描く人', drawingStep, KEYS[0], 0],
      ['途中参加の観戦者', guessing, 'yellow:owl', 0],
      ['ロビー', lobbyView(3), KEYS[0], 0],
      ['story', storyView(3, 0), KEYS[0], 0],
      ['投票', votingView(3), KEYS[0], 0],
      ['終了', finishedWhatsThisView([2, 1, 0]), KEYS[0], 0],
    ];
    for (const [name, game, key, count] of cases) {
      const { el } = show(game, key);
      expect(inputs(el), name).toHaveLength(count);
      mounted?.unmount();
      mounted = undefined;
    }
  });
  it('出題者以外の人は、キャンバスの代わりに入力欄が出る。出題者は、キャンバスと秘密の言葉が出る', () => {
    const guessing = whatsThisView(3, 1, 'guessing');
    const guesser = show(guessing, KEYS[1]).el;
    expect(guesser.querySelector('[data-testid="canvas"]')).toBeNull();
    expect(inputs(guesser)).toHaveLength(1);
    mounted?.unmount();
    const drawer = show(whatsThisView(3, 1, 'drawing'), KEYS[0], {
      secret: { round: 1, word: 'cat' },
    }).el;
    expect(drawer.querySelector('[data-testid="canvas"]')).not.toBeNull();
    expect(drawer.textContent).toContain('Draw: cat');
    mounted?.unmount();
    // 前のラウンドの言葉は出さない
    const stale = show(whatsThisView(3, 2, 'drawing'), KEYS[1], {
      secret: { round: 1, word: 'cat' },
    }).el;
    expect(stale.textContent).not.toContain('Draw: cat');
  });

  it('答える人は、入力欄に20文字まで入り、送ると comment_submit が出て、2秒は送信ボタンが無効', () => {
    vi.useFakeTimers();
    const { el, send } = show(whatsThisView(3, 1, 'guessing'), KEYS[1]);
    const input = el.querySelector('input') as HTMLInputElement;
    expect(input.maxLength).toBe(20);
    expect(input.style.fontSize).toBe('16px');
    const setValue = (value: string) =>
      act(() => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
        setter?.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
    setValue('cat');
    const button = el.querySelector('.answer-bar__send') as HTMLButtonElement;
    click(button);
    expect(send).toHaveBeenCalledWith({ type: 'comment_submit', roomId: 'r1', text: 'cat' });
    setValue('dog');
    expect(button.disabled).toBe(true);
    act(() => {
      vi.advanceTimersByTime(COMMENT_INTERVAL_MS);
    });
    expect(button.disabled).toBe(false);
  });

  it('推測の場面になると、答える人には今の絵が自動で拡大される。閉じられる。出題者には出ない', () => {
    const guessing = whatsThisView(3, 1, 'guessing');
    const guesser = show(guessing, KEYS[1]).el;
    expect(guesser.querySelector('.enlarged')).not.toBeNull();
    click(guesser.querySelector('.enlarged button') as HTMLButtonElement);
    expect(guesser.querySelector('.enlarged')).toBeNull();
    mounted?.unmount();
    expect(show(guessing, KEYS[0]).el.querySelector('.enlarged')).toBeNull();
  });

  it('流れるコメントは、本文をテキストとして出し、6件を超える分は出さない', () => {
    const many = Array.from({ length: 8 }, (_, i) => ({
      commentId: `c${i}`,
      sender: who(KEYS[1]),
      text: i === 7 ? '<b>x</b>' : `a${i}`,
      addedAt: 4_000,
      seq: i,
    }));
    const { el } = show(whatsThisView(3, 1, 'guessing'), KEYS[1], { comments: many });
    expect(el.querySelectorAll('.comment-overlay__item')).toHaveLength(6);
    expect(el.querySelector('.comment-overlay b')).toBeNull();
    expect(el.querySelector('.comment-overlay')?.textContent).toContain('<b>x</b>');
  });

  it('前のラウンドの答えと正解者が出る。終了すると点数と勝者が出る', () => {
    const revealed = whatsThisView(3, 2, 'drawing', { word: 'cat', winner: KEYS[1] });
    const { el } = show(revealed, KEYS[2]);
    expect(el.querySelector('.prompt-bar--reveal')?.textContent).toContain('The answer was cat');
    expect(el.querySelector('.prompt-bar--reveal')?.textContent).toContain('Guessed by');
    mounted?.unmount();
    const done = show(finishedWhatsThisView([2, 1, 0]), KEYS[0]).el;
    expect(done.querySelector('.scores-result')).not.toBeNull();
    expect(done.textContent).toContain('Winner');
    expect(done.textContent).toContain('2 pts');
  });
});
