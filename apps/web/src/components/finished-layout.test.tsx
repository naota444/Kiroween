import type { ParticipantIdentity } from '@doodle-nearby/core';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { KEYS, finishedStayView, lobbyView, storyView, who } from '../game/test-support.js';
import { mount, type Mounted } from './dom-test-utils.js';
import { RoomScreen } from './room-screen.js';

// プレイテスト 4: 結果の画面は、ヘッダーの下のバナーと結果が1つのスクロール。下の画面は帯だけ(判断 40)
vi.mock('./canvas-pad.js', () => ({ CanvasPad: () => <div data-testid="canvas" /> }));

const gameCss = readFileSync(path.resolve(process.cwd(), 'apps/web/src/styles/game.css'), 'utf8');
const roomCss = readFileSync(path.resolve(process.cwd(), 'apps/web/src/styles/room.css'), 'utf8');

let mounted: Mounted | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
});

function show(game: Parameters<typeof RoomScreen>[0]['game'], youKey: string = KEYS[0]) {
  const you: ParticipantIdentity = who(youKey);
  mounted = mount(
    <RoomScreen
      roomId="r1"
      roomCode="1234"
      game={game}
      you={you}
      participants={[you]}
      drawings={[]}
      sendStatus="idle"
      onAction={vi.fn()}
      onSendMessage={vi.fn()}
      now={5_000}
    />,
  );
  return mounted.container;
}

describe('結果の画面の並び(プレイテスト 4)', () => {
  it('ヘッダーはスクロールの外。バナー、要約、中身は、同じ1つのスクロールの中', () => {
    const el = show(finishedStayView(2, []));
    const root = el.querySelector('.room-screen') as HTMLElement;
    expect(root.classList.contains('room-screen--finished')).toBe(true);
    const scroll = el.querySelector('.room-screen__scroll') as HTMLElement;
    expect(scroll).not.toBeNull();
    const header = el.querySelector('.room-screen__header') as HTMLElement;
    expect(scroll.contains(header)).toBe(false);
    expect(scroll.querySelector('.mode-banner')).not.toBeNull();
    expect(scroll.querySelector('.result-layout__summary')).not.toBeNull();
    expect(scroll.querySelector('.result-layout__body')).not.toBeNull();
    // 並びは、バナー、要約、中身
    const order = ['.mode-banner', '.result-layout__summary', '.result-layout__body'].map(
      (q) => scroll.querySelector(q) as Element,
    );
    for (let i = 1; i < order.length; i += 1) {
      const pos = (order[i - 1] as Element).compareDocumentPosition(order[i] as Element);
      expect(pos & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  it('下の画面は Stay と Leave だけで、キャンバスはない', () => {
    const el = show(finishedStayView(2, []));
    const bottom = el.querySelector('.screen--bottom') as HTMLElement;
    expect(bottom.querySelector('[data-testid="canvas"]')).toBeNull();
    const labels = [...bottom.querySelectorAll('button')].map((b) => b.textContent);
    expect(labels).toEqual(['Stay', 'Leave']);
  });

  it('lobby と playing では、スクロールの枠を作らず、キャンバスもそのまま', () => {
    for (const game of [lobbyView(2), storyView(2, 0)]) {
      const el = show(game);
      expect(el.querySelector('.room-screen__scroll')).toBeNull();
      expect(el.querySelector('.room-screen--finished')).toBeNull();
      expect(el.querySelector('[data-testid="canvas"]')).not.toBeNull();
      mounted?.unmount();
      mounted = undefined;
    }
  });

  it('CSS: 結果の要約は固定しない(高さの上限も内側のスクロールもない)。スクロールは1つ', () => {
    const block = (css: string, selector: string): string => {
      const i = css.indexOf(`${selector} {`);
      expect(i, selector).toBeGreaterThanOrEqual(0);
      return css.slice(i, css.indexOf('}', i));
    };
    expect(block(gameCss, '.result-layout__summary')).not.toMatch(/max-height|overflow/);
    expect(gameCss).not.toMatch(/\.result-layout__body \{[^}]*overflow/);
    expect(block(roomCss, '.room-screen__scroll')).toMatch(/overflow-y: auto/);
    expect(roomCss).toMatch(
      /\.room-screen--finished[^{]*\{[^}]*grid-template-rows: minmax\(0, 1fr\) auto auto/,
    );
  });
});
