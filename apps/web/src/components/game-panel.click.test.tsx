import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { roleOf } from '../game/role.js';
import { KEYS, finishedStayView, lobbyView, storyView, who } from '../game/test-support.js';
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

  it('Skip ボタンは、skipVisible のときに出て、押すと game_skip を送る', () => {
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
        skipVisible
      />,
    );
    const skip = el.querySelector<HTMLButtonElement>('.game-panel__skip');
    expect(skip).not.toBeNull();
    act(() => skip?.click());
    expect(send).toHaveBeenCalledWith({ type: 'game_skip', roomId: 'r1' });
  });
});
describe('GamePanel: 結果の画面の Stay と Leave', () => {
  const panel = (
    view: ReturnType<typeof finishedStayView>,
    key: string,
    onSend = vi.fn(),
    onAction = vi.fn(),
  ) => {
    const you = who(key);
    return mount(
      <GamePanel
        game={view}
        role={roleOf(view, you)}
        roomId="r1"
        you={you}
        sendStatus="idle"
        onAction={onAction}
        onSendMessage={onSend}
      />,
    );
  };

  it('Stay を押すと game_stay を送る。Leave を押すと left_room。まだ待ちの表示はない', () => {
    const send = vi.fn();
    const action = vi.fn();
    const el = panel(finishedStayView(3, []), KEYS[0], send, action);
    const [stay, leave] = [...el.querySelectorAll<HTMLButtonElement>('.finished-bar__button')];
    expect(stay?.textContent).toBe('Stay');
    expect(leave?.textContent).toBe('Leave');
    expect(el.querySelector('.finished-bar__wait')).toBeNull();
    act(() => stay?.click());
    expect(send).toHaveBeenCalledWith({ type: 'game_stay', roomId: 'r1' });
    act(() => leave?.click());
    expect(action).toHaveBeenCalledWith({ type: 'left_room' });
  });

  it('自分が Stay したあとは、Stay を押せず、"Waiting for others" と Stay した人の名札が出る', () => {
    const el = panel(finishedStayView(3, [KEYS[0], KEYS[1]]), KEYS[0]);
    const [stay, leave] = [...el.querySelectorAll<HTMLButtonElement>('.finished-bar__button')];
    expect(stay?.disabled).toBe(true);
    expect(leave?.disabled).toBe(false);
    const wait = el.querySelector('.finished-bar__wait') as HTMLElement;
    expect(wait.textContent).toContain('Waiting for others');
    expect(wait.querySelectorAll('[role="img"]')).toHaveLength(2);
  });

  it('ほかの人が Stay しただけなら、自分の Stay は押せる。Skip ボタンも入力欄も出ない', () => {
    const el = panel(finishedStayView(3, [KEYS[1]]), KEYS[0]);
    const stay = el.querySelector<HTMLButtonElement>('.finished-bar__button');
    expect(stay?.disabled).toBe(false);
    expect(el.querySelector('.game-panel__skip')).toBeNull();
    expect(el.querySelector('input')).toBeNull();
  });
});
