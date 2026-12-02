import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { KEYS, finishedVoteView, lobbyView, votingView, who } from '../game/test-support.js';
import type { BoardDrawing } from '../state/app-state.js';
import { RoomScreen } from './room-screen.js';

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

const drawings: BoardDrawing[] = [0, 1, 2].map((i) => ({
  drawingId: `d${i}`,
  seq: i + 1,
  sender: who(KEYS[i] as string),
  imageData: 'AAAA',
}));

function mount(game: ReturnType<typeof votingView>, youKey: string, send = vi.fn()) {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  const you = who(youKey);
  act(() =>
    root?.render(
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
      />,
    ),
  );
  return { el: host, send };
}

const taps = (el: HTMLElement) => [...el.querySelectorAll<HTMLButtonElement>('.shared-board__tap')];

describe('RoomScreen: 拡大と投票', () => {
  it('絵をタップすると拡大され、Close で閉じる(いつでも)', () => {
    const { el } = mount(lobbyView(2), KEYS[0]);
    expect(el.querySelector('.enlarged')).toBeNull();
    act(() => taps(el)[1]?.click());
    expect(el.querySelector('.enlarged')).not.toBeNull();
    expect(el.querySelector('.enlarged__img')?.getAttribute('src')).toContain('AAAA');
    // lobby では、投票のボタンはない
    expect(el.textContent).not.toContain('Vote for this');
    const close = [...el.querySelectorAll('.enlarged button')].find(
      (b) => b.textContent === 'Close',
    );
    act(() => (close as HTMLButtonElement).click());
    expect(el.querySelector('.enlarged')).toBeNull();
  });

  it('投票の場面: 他の人の絵を拡大すると Vote ができ、押すと vote_submit を送って閉じる', () => {
    const { el, send } = mount(votingView(3), KEYS[0]);
    expect(el.textContent).toContain('Tap a drawing in the upper screen, then vote.');
    expect(el.textContent).toContain('Votes 0/3');
    expect(el.textContent).toContain('Draw: a cat');
    act(() => taps(el)[1]?.click());
    const vote = [...el.querySelectorAll('.enlarged button')].find(
      (b) => b.textContent === 'Vote for this',
    );
    expect(vote).toBeDefined();
    act(() => (vote as HTMLButtonElement).click());
    expect(send).toHaveBeenCalledWith({ type: 'vote_submit', roomId: 'r1', drawingId: 'd1' });
    expect(el.querySelector('.enlarged')).toBeNull();
  });

  it('自分の絵にも Vote が出て、押すと vote_submit を送る(プレイテスト 2)', () => {
    const { el, send } = mount(votingView(3), KEYS[0]);
    act(() => taps(el)[0]?.click());
    expect(el.querySelector('.enlarged')).not.toBeNull();
    const vote = [...el.querySelectorAll('.enlarged button')].find(
      (b) => b.textContent === 'Vote for this',
    );
    expect(vote).toBeDefined();
    act(() => (vote as HTMLButtonElement).click());
    expect(send).toHaveBeenCalledWith({ type: 'vote_submit', roomId: 'r1', drawingId: 'd0' });
  });

  it('投票の場面では room-screen--voting が付き、下の画面にキャンバスがない(プレイテスト 2)', () => {
    const { el } = mount(votingView(3), KEYS[0]);
    expect(el.querySelector('.room-screen')?.classList.contains('room-screen--voting')).toBe(true);
    // 下の画面は、状況の表示だけ(キャンバスの代わりに status-panel)
    expect(el.querySelector('.screen--bottom .status-panel')).not.toBeNull();
  });

  it('投票の場面でなければ、room-screen--voting は付かない', () => {
    const { el } = mount(lobbyView(2), KEYS[0]);
    expect(el.querySelectorAll('.room-screen--voting')).toHaveLength(0);
  });

  it('もう票を入れた人(待っている人)には、Vote が出ない', () => {
    const { el } = mount(votingView(3, [0]), KEYS[0]);
    act(() => taps(el)[1]?.click());
    expect(el.textContent).not.toContain('Vote for this');
    expect(el.textContent).toContain('Voted');
    expect(el.textContent).toContain('Votes 1/3');
  });

  it('ゲームの絵でない絵(lobby のときの絵)には、Vote が出ない', () => {
    const { el } = mount(votingView(2), KEYS[0]);
    act(() => taps(el)[2]?.click()); // d2 は、投票の対象にない
    expect(el.textContent).not.toContain('Vote for this');
  });

  it('終わると、結果が上画面に出る', () => {
    const { el } = mount(finishedVoteView(2, [0, 1], { d0: 1, d1: 1 }), KEYS[0]);
    expect(el.querySelector('.vote-result')).not.toBeNull();
    expect(el.textContent).toContain('Winners');
  });
});
