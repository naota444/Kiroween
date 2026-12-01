import type { GameView } from '@doodle-nearby/core';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { finishedStoryView, lobbyView, storyView } from '../game/test-support.js';
import { RoomScreen } from './room-screen.js';

const noop = vi.fn();

const baseProps = {
  roomId: 'r1',
  roomCode: '1234',
  game: null as GameView | null,
  you: { color: 'red' as const, icon: 'cat' as const },
  participants: [{ color: 'red' as const, icon: 'cat' as const }],
  drawings: [],
  comment: null as string | null,
  sendStatus: 'idle' as const,
  onAction: noop,
  onSendMessage: noop,
};

describe('RoomScreen', () => {
  it('ヘッダーに部屋番号が表示される', () => {
    const html = renderToString(<RoomScreen {...baseProps} />);
    expect(html).toContain('1234');
  });

  it('送信ボタンが hasContent:false のとき disabled になる', () => {
    const html = renderToString(<RoomScreen {...baseProps} />);
    // CanvasPad は canvas を使うため SSR では hasContent=false → disabled
    expect(html).toContain('disabled=""');
  });

  it('HTML に input / textarea / contenteditable が含まれない', () => {
    const html = renderToString(<RoomScreen {...baseProps} />);
    expect(html).not.toContain('<input');
    expect(html).not.toContain('<textarea');
    expect(html).not.toContain('contenteditable');
  });

  it('game がある部屋ではバナーを出し、game がない古い部屋では出さない', () => {
    const withGame = renderToString(<RoomScreen {...baseProps} game={storyView(3, 0)} />);
    expect(withGame).toContain('mode-banner');
    expect(withGame).toContain('Story Time');
    expect(renderToString(<RoomScreen {...baseProps} />)).not.toContain('mode-banner');
  });
  it('lobby では、モード名ではなく、Start でゲームが決まる案内が出る', () => {
    const html = renderToString(<RoomScreen {...baseProps} game={lobbyView(1)} />);
    expect(html).toContain('The game is chosen when someone presses Start.');
    expect(html).not.toContain('Story Time');
    expect(html).toContain('start-bar__button');
  });
  it('バナーは上画面のヘッダーの下、共有ボードの上にある', () => {
    const html = renderToString(<RoomScreen {...baseProps} game={storyView(3, 0)} />);
    expect(html.indexOf('</header>')).toBeLessThan(html.indexOf('mode-banner'));
    expect(html.indexOf('mode-banner')).toBeLessThan(html.indexOf('room-screen__board'));
    expect(html.indexOf('mode-banner')).toBeLessThan(html.indexOf('hinge'));
  });
  it('story が終わると、上画面に結果(段階の名前つきのコマ)が出る', () => {
    const html = renderToString(
      <RoomScreen {...baseProps} game={finishedStoryView(['d1', 'd2'])} />,
    );
    expect(html).toContain('story-result');
    expect(html).toContain('1. Beginning');
    expect(html).toContain('2. Ending');
  });
  it('Leave ボタンが表示される', () => {
    const html = renderToString(<RoomScreen {...baseProps} />);
    expect(html).toContain('Leave');
  });

  it('ヘッダーと共有ボードは上画面の中、キャンバスは下画面の中にある', () => {
    const html = renderToString(<RoomScreen {...baseProps} />);
    const top = html.indexOf('screen screen--top');
    const header = html.indexOf('room-screen__header');
    const board = html.indexOf('shared-board');
    const hinge = html.indexOf('class="hinge"');
    const bottom = html.indexOf('screen screen--bottom');
    const frame = html.indexOf('canvas-frame');
    // 上画面 → ヘッダー → 共有ボード → ヒンジ → 下画面 → 額縁、の順に並ぶ
    expect(top).toBeGreaterThanOrEqual(0);
    expect(top).toBeLessThan(header);
    expect(header).toBeLessThan(board);
    expect(board).toBeLessThan(hinge);
    expect(hinge).toBeLessThan(bottom);
    expect(bottom).toBeLessThan(frame);
  });

  it('音・動画の要素を含まない', () => {
    const html = renderToString(<RoomScreen {...baseProps} />);
    expect(html).not.toContain('<audio');
    expect(html).not.toContain('<video');
  });

  it('参加者数が表示される', () => {
    const html = renderToString(<RoomScreen {...baseProps} />);
    // SSR では数値と文字列の間に <!-- --> が入るので別々に確認する
    expect(html).toContain('room-screen__participants');
    expect(html).toContain('1');
    expect(html).toContain('/');
    expect(html).toContain('8');
  });

  it('コメントがあるとき、AI の印と本文が上画面に出る', () => {
    const html = renderToString(<RoomScreen {...baseProps} comment="Nice cat!" />);
    expect(html).toContain('ai-comment');
    expect(html).toContain('Nice cat!');
    expect(html).toContain('>AI<');
  });

  it('コメントがないとき、コメント欄は出ない', () => {
    const html = renderToString(<RoomScreen {...baseProps} />);
    expect(html).not.toContain('ai-comment');
  });

  it('コメントの HTML は文字のまま出る(解釈されない)', () => {
    const html = renderToString(<RoomScreen {...baseProps} comment="<b>hi</b>" />);
    expect(html).not.toContain('<b>hi</b>');
    expect(html).toContain('&lt;b&gt;hi&lt;/b&gt;');
  });
});
