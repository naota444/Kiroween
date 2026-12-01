import { SKIP_AFTER_MS } from '@doodle-nearby/core';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { roleOf } from '../game/role.js';
import { KEYS, lobbyView, storyView, who } from '../game/test-support.js';
import { GamePanel } from './game-panel.js';

// キャンバスは、この確認に関係しないので、置き換える(jsdom には canvas の描画がない)
vi.mock('./canvas-pad.js', () => ({ CanvasPad: () => null }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | undefined;
let host: HTMLDivElement | undefined;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = undefined;
  host = undefined;
});

function mount(ui: React.ReactElement): HTMLDivElement {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root?.render(ui));
  return host;
}

describe('GamePanel: ボタンの操作', () => {
  it('Start を押すと、game_start を送る。人が1人のときは押せない', () => {
    const send = vi.fn();
    const you = who(KEYS[0]);
    const ok = lobbyView(2);
    const el = mount(
      <GamePanel
        game={ok}
        role={roleOf(ok, you)}
        roomId="r1"
        you={you}
        sendStatus="idle"
        onAction={vi.fn()}
        onSendMessage={send}
      />,
    );
    const button = el.querySelector<HTMLButtonElement>('.start-bar__button');
    expect(button?.disabled).toBe(false);
    act(() => button?.click());
    expect(send).toHaveBeenCalledWith({ type: 'game_start', roomId: 'r1' });

    send.mockClear();
    const one = lobbyView(1);
    act(() =>
      root?.render(
        <GamePanel
          game={one}
          role={roleOf(one, you)}
          roomId="r1"
          you={you}
          sendStatus="idle"
          onAction={vi.fn()}
          onSendMessage={send}
        />,
      ),
    );
    const disabled = el.querySelector<HTMLButtonElement>('.start-bar__button');
    expect(disabled?.disabled).toBe(true);
    act(() => disabled?.click());
    expect(send).not.toHaveBeenCalled();
    expect(el.textContent).toContain('Need 2 or more players.');
  });

  it('スキップは、待ちが明けると出て、押すと game_skip を送る', () => {
    const send = vi.fn();
    const you = who(KEYS[0]);
    const game = storyView(3, 1, 5_000);
    const el = mount(
      <GamePanel
        game={game}
        role={roleOf(game, you)}
        roomId="r1"
        you={you}
        sendStatus="idle"
        onAction={vi.fn()}
        onSendMessage={send}
        now={5_000 + SKIP_AFTER_MS}
      />,
    );
    const skip = el.querySelector<HTMLButtonElement>('.game-panel__skip');
    expect(skip).not.toBeNull();
    act(() => skip?.click());
    expect(send).toHaveBeenCalledWith({ type: 'game_skip', roomId: 'r1' });
  });
});
