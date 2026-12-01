import type { ClientMessage, ParticipantIdentity } from '@doodle-nearby/core';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { KEYS, chainView, finishedChainView, whatsThisView, who } from '../game/test-support.js';
import type { BoardDrawing } from '../state/app-state.js';
import { click, mount, type Mounted } from './dom-test-utils.js';
import { RoomScreen } from './room-screen.js';

vi.mock('./canvas-pad.js', () => ({ CanvasPad: () => <div data-testid="canvas" /> }));

let mounted: Mounted | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
});

const drawings: BoardDrawing[] = ['dr1', 'dr2', 'dr3'].map((id, i) => ({
  drawingId: id,
  seq: i + 1,
  sender: who(KEYS[i] as string),
  imageData: 'AAAA',
}));

type Game = Parameters<typeof RoomScreen>[0]['game'];
type Extra = Partial<Parameters<typeof RoomScreen>[0]>;

function element(game: Game, youKey: string, extra: Extra = {}) {
  const you: ParticipantIdentity = who(youKey);
  return (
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
    />
  );
}
function show(game: Game, youKey: string, extra: Extra = {}) {
  mounted = mount(element(game, youKey, extra));
  return mounted.container;
}
function inputsIn(game: Game, key: string): number {
  const count = show(game, key).querySelectorAll('input').length;
  mounted?.unmount();
  mounted = undefined;
  return count;
}
/** React が管理する input に値を入れて、送信する */
function submitWord(container: HTMLElement, value: string): void {
  const input = container.querySelector('input') as HTMLInputElement;
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  click(container.querySelector('button[type="submit"]') as HTMLButtonElement);
}

// 3人: 番の人は order[cursor % 3]。cursor 1 は KEYS[1]、cursor 2 は KEYS[2]
describe('picture_chain の画面', () => {
  it('入力欄は、word の場面の、番の人だけにある', () => {
    const word = chainView(3, 1, 'word', ['dr1']); // 番の人は order[1]
    const draw = chainView(3, 1, 'draw', ['dr1']);
    expect(inputsIn(word, KEYS[1])).toBe(1);
    expect(inputsIn(word, KEYS[0])).toBe(0);
    expect(inputsIn(word, KEYS[2])).toBe(0);
    expect(inputsIn(draw, KEYS[1])).toBe(0);
    expect(inputsIn(draw, KEYS[2])).toBe(0);
    expect(inputsIn(whatsThisView(3, 1, 'drawing'), KEYS[1])).toBe(0);
  });
  it('word の場面: 「Write what you will draw (only you can see it)」と入力欄。ヒントも前の言葉も出ない', () => {
    const el = show(chainView(3, 1, 'word', ['dr1'], ['りんご']), KEYS[1]);
    expect(el.textContent).toContain('Write what you will draw (only you can see it)');
    expect(el.querySelector('.answer-bar__caption')).not.toBeNull();
    expect(el.textContent).not.toContain('りんご');
    expect(el.textContent).not.toMatch(/Starts with|Draw something that starts/);
    const input = el.querySelector('input') as HTMLInputElement;
    expect(input.getAttribute('type')).toBe('text');
    expect(input.style.fontSize).toBe('16px');
    expect(el.querySelector('textarea, [contenteditable]')).toBeNull();
  });
  it('word の場面は、前の絵が自動で拡大される(閉じられる)。1人目は、拡大する絵がない', () => {
    const el = show(chainView(3, 1, 'word', ['dr1']), KEYS[1]);
    expect(el.querySelector('.enlarged')).not.toBeNull();
    click(el.querySelector('.enlarged button') as HTMLButtonElement);
    expect(el.querySelector('.enlarged')).toBeNull();
    mounted?.unmount();
    const first = show(chainView(3, 0, 'word', []), KEYS[0]);
    expect(first.querySelector('.enlarged')).toBeNull();
    expect(first.querySelector('input')).not.toBeNull();
  });
  it('送った言葉を手元に覚えて、draw の場面で「You are drawing: <word>」と出す', () => {
    const onSendMessage = vi.fn<(message: ClientMessage) => void>();
    const wordView = chainView(3, 1, 'word', ['dr1']);
    mounted = mount(element(wordView, KEYS[1], { onSendMessage }));
    const el = mounted.container;
    submitWord(el, 'ごりら');
    expect(onSendMessage).toHaveBeenCalledWith({
      type: 'comment_submit',
      roomId: 'r1',
      text: 'ごりら',
    });
    // 通ったことは、場面が draw に進んだことで分かる
    mounted.render(element(chainView(3, 1, 'draw', ['dr1']), KEYS[1], { onSendMessage }));
    expect(el.textContent).toContain('You are drawing: ごりら');
    expect(el.querySelector('[data-testid="canvas"]')).not.toBeNull();
    expect(el.querySelector('.enlarged')).not.toBeNull(); // 前の絵の拡大
    // 次の Turn の word の場面になったら、覚えた言葉を捨てる
    mounted.render(element(chainView(3, 2, 'word', ['dr1', 'dr2']), KEYS[1], { onSendMessage }));
    mounted.render(
      element(chainView(3, 4, 'draw', ['dr1', 'dr2', 'dr3']), KEYS[1], { onSendMessage }),
    );
    expect(el.textContent).not.toContain('ごりら');
  });
  it('断られたら、覚えた言葉を捨てる(draw の場面でも出さない)', () => {
    const wordView = chainView(3, 1, 'word', ['dr1']);
    mounted = mount(element(wordView, KEYS[1]));
    const el = mounted.container;
    submitWord(el, 'ばか');
    mounted.render(
      element(wordView, KEYS[1], { answerError: 'That word is not allowed. Try another one.' }),
    );
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('not allowed');
    mounted.render(element(chainView(3, 1, 'draw', ['dr1']), KEYS[1]));
    expect(el.textContent).not.toContain('You are drawing: ばか');
  });
  it('ほかの人の番では、「<名札> is drawing…」だけ。言葉も入力欄もない', () => {
    const el = show(chainView(3, 1, 'word', ['dr1'], ['ひみつ']), KEYS[0]);
    const panel = el.querySelector('.status-panel') as HTMLElement;
    expect(panel.textContent).toContain('is drawing\u2026');
    expect(panel.querySelector('[role="img"]')).not.toBeNull(); // 名札
    expect(el.querySelector('input')).toBeNull();
    expect(el.textContent).not.toContain('ひみつ');
    expect(el.textContent).not.toContain('Waiting for');
  });
  it('結果は、絵と言葉を順に並べ、間に ✓ / ✗ と、「Links: n / m」を出す。飛ばした言葉は skipped', () => {
    const el = show(
      finishedChainView(['dr1', 'dr2', 'dr3'], ['りんご', '-', 'ごりら'], [false, false]),
      KEYS[0],
    );
    const steps = [...el.querySelectorAll('.chain-result__step')];
    expect(steps).toHaveLength(3);
    expect(steps.map((s) => s.querySelector('.chain-result__word')?.textContent)).toEqual([
      'りんご',
      'skipped',
      'ごりら',
    ]);
    expect(steps[0]?.querySelector('img')).not.toBeNull();
    expect(el.textContent).toContain('Links: 0 / 2');
    expect(el.querySelectorAll('.chain-result__link--no')).toHaveLength(2);
  });
  it('つながった数を数える(サーバーの links をそのまま使う)', () => {
    const el = show(
      finishedChainView(['dr1', 'dr2', 'dr3', 'dr1'], ['a', 'b', 'c', 'd'], [true, false, true]),
      KEYS[0],
    );
    expect(el.textContent).toContain('Links: 2 / 3');
    expect(el.querySelectorAll('.chain-result__link--yes')).toHaveLength(2);
    expect(el.textContent).toMatch(/\u2713/);
    expect(el.textContent).toMatch(/\u2717/);
  });
});
