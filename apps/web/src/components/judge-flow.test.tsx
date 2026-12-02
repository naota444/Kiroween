import type { ParticipantIdentity } from '@doodle-nearby/core';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { KEYS, finishedJudgedView, judgingView, who } from '../game/test-support.js';
import type { BoardDrawing } from '../state/app-state.js';
import { click, mount, type Mounted } from './dom-test-utils.js';
import { RoomScreen } from './room-screen.js';
import { VoteResult } from './vote-result.js';

// キャンバスは、この確認に関係しないので、置き換える
vi.mock('./canvas-pad.js', () => ({ CanvasPad: () => <div data-testid="canvas" /> }));

let mounted: Mounted | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
});

const drawings: BoardDrawing[] = [0, 1].map((i) => ({
  drawingId: `d${i}`,
  seq: i + 1,
  sender: who(KEYS[i] as string),
  imageData: 'AAAA',
}));

function show(
  game: Parameters<typeof RoomScreen>[0]['game'],
  youKey: string,
  extra: Partial<Parameters<typeof RoomScreen>[0]> = {},
) {
  const you: ParticipantIdentity = who(youKey);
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
      onSendMessage={vi.fn()}
      now={5_000}
      {...extra}
    />,
  );
  return mounted.container;
}

describe('審査の場面(judging)', () => {
  it('全員(投票した人、観戦者も)に「The AI judge is deciding…」が出る。入力欄も投票のボタンもない', () => {
    for (const key of [KEYS[0], KEYS[1], 'yellow:owl']) {
      const el = show(judgingView(2), key);
      expect(el.textContent).toContain('The AI judge is deciding\u2026');
      expect(el.querySelectorAll('input')).toHaveLength(0);
      expect(el.textContent).not.toContain('Tap a drawing');
      mounted?.unmount();
      mounted = undefined;
    }
  });
  it('待ち時間のあとは、Skip が出て、game_skip を送る(判定が止まったときの逃げ道)', () => {
    const send = vi.fn();
    const el = show(judgingView(2), KEYS[0], { onSendMessage: send, now: 1_000 + 45_000 });
    const skip = [...el.querySelectorAll('button')].find((b) => b.textContent === 'Skip');
    expect(skip).toBeDefined();
    click(skip as HTMLButtonElement);
    expect(send).toHaveBeenCalledWith({ type: 'game_skip', roomId: 'r1' });
    mounted?.unmount();
    mounted = undefined;
    const early = show(judgingView(2), KEYS[0], { now: 1_000 + 44_999 });
    expect([...early.querySelectorAll('button')].some((b) => b.textContent === 'Skip')).toBe(false);
  });
});

describe('結果: AI 審査員の選び', () => {
  it("勝者の名札に「AI judge's pick」と reason が出る。勝者は1人", () => {
    const el = show(finishedJudgedView(2, 1, 'Great colors!'), KEYS[0]);
    const judge = el.querySelector('.vote-result__judge');
    expect(judge?.textContent).toContain("AI judge's pick");
    expect(judge?.textContent).toContain('Great colors!');
    expect(el.querySelector('.vote-result__winners')?.textContent).toContain('Winner');
    expect(el.querySelector('.vote-result__winners')?.textContent).not.toContain('Winners');
  });
  it('judge が null のときは、今までどおりの同点の表示(AI の表示なし)', () => {
    const el = show(finishedJudgedView(2, 0, null), KEYS[0]);
    expect(el.querySelector('.vote-result__judge')).toBeNull();
    expect(el.textContent).not.toContain("AI judge's pick");
    expect(el.querySelector('.vote-result__winners')?.textContent).toContain('Winners');
  });
  it('reason は React のテキストとして出る(HTML として解釈されない)', () => {
    const html = renderToString(
      <VoteResult
        prompt={null}
        entries={[]}
        winners={[who(KEYS[0])]}
        judge={{ winner: who(KEYS[0]), reason: '<img src=x onerror=alert(1)>' }}
      />,
    );
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x');
  });
});
