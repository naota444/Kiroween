import type { GameView, ParticipantIdentity } from '@doodle-nearby/core';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  KEYS,
  chainView,
  storyView,
  votingView,
  who,
  whatsThisView,
} from '../game/test-support.js';
import type { AnswerRound } from '../state/app-state.js';
import { mount, type Mounted } from './dom-test-utils.js';
import { RoomScreen } from './room-screen.js';

// 段階 13: 待つ人と Spectator は、下の画面が帯の高さだけで、上の画面のヘッダーの下は1つのスクロール(判断 48)
vi.mock('./canvas-pad.js', () => ({ CanvasPad: () => <div data-testid="canvas" /> }));

const gameCss = readFileSync(path.resolve(process.cwd(), 'apps/web/src/styles/game.css'), 'utf8');
const roomCss = readFileSync(path.resolve(process.cwd(), 'apps/web/src/styles/room.css'), 'utf8');

let mounted: Mounted | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
});

const ANSWERS: AnswerRound[] = [
  {
    drawingId: 'dr1',
    round: 1,
    entries: [{ commentId: 'c1', sender: who(KEYS[1]), text: 'dog', correct: false }],
  },
];

function show(game: GameView, youKey: string) {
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
      answers={ANSWERS}
      now={5_000}
    />,
  );
  return mounted.container;
}

const isWaiting = (el: HTMLElement) =>
  (el.querySelector('.room-screen') as HTMLElement).classList.contains('room-screen--waiting');

describe('待つ人の画面(段階 13、判断 48)', () => {
  const cases: [string, GameView, string][] = [
    ['whats_this の推測の場面の描いた人', whatsThisView(3, 1, 'guessing'), KEYS[0]],
    [
      'whats_this の描く場面の待つ人',
      whatsThisView(3, 2, 'drawing', { word: 'cat', winner: null }),
      KEYS[0],
    ],
    ['story の待つ人', storyView(3, 1), KEYS[0]],
    ['story の Spectator', storyView(3, 1), KEYS[3]],
    ['picture_chain の描く場面の待つ人', chainView(3, 1, 'drawing', ['d1', null, null]), KEYS[0]],
    [
      'picture_chain の AI が読んでいる場面',
      chainView(3, 1, 'reading', ['d1', 'd2', null]),
      KEYS[1],
    ],
  ];

  for (const [name, game, key] of cases) {
    it(`${name}: room-screen--waiting で、ヘッダーはスクロールの外、バナーと盤面は中。下は帯と残り時間だけ`, () => {
      const el = show(game, key);
      expect(isWaiting(el)).toBe(true);
      const scroll = el.querySelector('.room-screen__scroll') as HTMLElement;
      expect(scroll).not.toBeNull();
      expect(scroll.contains(el.querySelector('.room-screen__header'))).toBe(false);
      expect(scroll.querySelector('.mode-banner')).not.toBeNull();
      expect(scroll.querySelector('.room-screen__board')).not.toBeNull();
      const bottom = el.querySelector('.screen--bottom') as HTMLElement;
      expect(bottom.querySelector('[data-testid="canvas"]')).toBeNull();
      expect(bottom.querySelector('.status-panel .countdown')).not.toBeNull();
    });
  }

  it('whats_this: 前のラウンドの答え(reveal)と答えの一覧も、同じスクロールの中', () => {
    const el = show(whatsThisView(3, 2, 'drawing', { word: 'cat', winner: null }), KEYS[0]);
    const scroll = el.querySelector('.room-screen__scroll') as HTMLElement;
    expect(scroll.querySelector('.prompt-bar--reveal')).not.toBeNull();
    expect(scroll.querySelector('.room-screen__answers')).not.toBeNull();
  });

  it('描く人、答える人、投票する人では、待つ人の画面にならない', () => {
    const others: [GameView, string][] = [
      [storyView(3, 1), KEYS[1]], // 描く人
      [whatsThisView(3, 1, 'guessing'), KEYS[1]], // 答える人
      [votingView(3), KEYS[0]], // 投票する人(投票の画面のまま)
    ];
    for (const [game, key] of others) {
      const el = show(game, key);
      expect(isWaiting(el)).toBe(false);
      expect(el.querySelector('.room-screen__scroll')).toBeNull();
      mounted?.unmount();
      mounted = undefined;
    }
  });

  it('CSS: 帯の高さの行、スクロールの中の答えの一覧と盤面は内側でスクロールしない、帯の左右の余白', () => {
    const block = (css: string, selector: string): string => {
      const i = css.indexOf(`${selector} {`);
      expect(i, selector).toBeGreaterThanOrEqual(0);
      return css.slice(i, css.indexOf('}', i));
    };
    expect(roomCss).toMatch(
      /\.room-screen--waiting[^{]*\{[^}]*grid-template-rows: minmax\(0, 1fr\) auto auto/,
    );
    expect(block(gameCss, '.room-screen__scroll .room-screen__answers')).toMatch(
      /max-height: none;[^}]*overflow: visible/,
    );
    expect(block(roomCss, '.room-screen__scroll .shared-board')).toMatch(/overflow: visible/);
    expect(block(roomCss, '.room-screen--waiting .status-panel')).toMatch(/padding-inline: 48px/);
  });
});
