import { readFileSync } from 'node:fs';
import path from 'node:path';
import { act } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AnswerBar } from './answer-bar.js';
import source from './answer-bar.tsx?raw';
import { click, mount } from './dom-test-utils.js';

const css = readFileSync(path.resolve(process.cwd(), 'apps/web/src/styles/game.css'), 'utf8');

/** React が管理する input に値を入れる(value のセッターを直接呼んで input イベントを送る) */
function type(input: HTMLInputElement, value: string): void {
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

const inputOf = (el: HTMLElement) => el.querySelector('input') as HTMLInputElement;
const sendOf = (el: HTMLElement) => el.querySelector('button[type="submit"]') as HTMLButtonElement;

describe('AnswerBar(つくり)', () => {
  it('type="text" の input が1つだけ。textarea と contenteditable は使わない', () => {
    const html = renderToString(<AnswerBar onSubmit={() => undefined} />);
    expect(html.match(/<input/g)).toHaveLength(1);
    expect(html).toContain('type="text"');
    expect(html).not.toMatch(/<textarea|contenteditable/);
    expect(source).not.toMatch(/<textarea|contentEditable\s*=|dangerouslySetInnerHTML|innerHTML/i);
  });

  it('文字は 16px 以上(インライン指定と CSS の両方)。上限は 20 文字', () => {
    const html = renderToString(<AnswerBar onSubmit={() => undefined} />);
    expect(html).toContain('font-size:16px');
    expect(html).toContain('maxLength="20"');
    expect(css).toMatch(/\.answer-bar__input\s*\{[^}]*font-size:\s*16px/);
  });

  it('説明とエラーは、渡したときだけ出る。ラベルは英語', () => {
    const plain = renderToString(<AnswerBar onSubmit={() => undefined} />);
    expect(plain).not.toContain('answer-bar__caption');
    expect(plain).not.toContain('role="alert"');
    expect(plain).toContain('Send');
    const html = renderToString(
      <AnswerBar
        onSubmit={() => undefined}
        caption="Write what you will draw (only you can see it)"
        error="That word is not allowed."
      />,
    );
    expect(html).toContain('Write what you will draw (only you can see it)');
    expect(html).toContain('role="alert"');
    expect(html).toContain('That word is not allowed.');
  });
});
describe('AnswerBar(動き)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('空と空白だけでは送れない', () => {
    const onSubmit = vi.fn();
    const view = mount(<AnswerBar onSubmit={onSubmit} />);
    expect(sendOf(view.container).disabled).toBe(true);
    type(inputOf(view.container), '   ');
    expect(sendOf(view.container).disabled).toBe(true);
    view.unmount();
  });

  it('送ると、前後の空白を削った文字列が渡り、入力欄が空になる', () => {
    const onSubmit = vi.fn();
    const view = mount(<AnswerBar onSubmit={onSubmit} />);
    type(inputOf(view.container), '  cat  ');
    click(sendOf(view.container));
    expect(onSubmit).toHaveBeenCalledWith('cat');
    expect(inputOf(view.container).value).toBe('');
    view.unmount();
  });

  it('送ったあとの 2 秒は、送信ボタンが使えない。2 秒たつと使える', () => {
    const onSubmit = vi.fn();
    const view = mount(<AnswerBar onSubmit={onSubmit} />);
    type(inputOf(view.container), 'cat');
    click(sendOf(view.container));
    type(inputOf(view.container), 'dog');
    expect(sendOf(view.container).disabled).toBe(true);
    click(sendOf(view.container));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    act(() => {
      vi.advanceTimersByTime(1_999);
    });
    expect(sendOf(view.container).disabled).toBe(true);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(sendOf(view.container).disabled).toBe(false);
    click(sendOf(view.container));
    expect(onSubmit).toHaveBeenLastCalledWith('dog');
    view.unmount();
  });

  it('cooldownMs で待ち時間を変えられる', () => {
    const view = mount(<AnswerBar onSubmit={() => undefined} cooldownMs={500} />);
    type(inputOf(view.container), 'a');
    click(sendOf(view.container));
    type(inputOf(view.container), 'b');
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(sendOf(view.container).disabled).toBe(false);
    view.unmount();
  });

  it('20 文字(コードポイント)を超える入力は、切られる', () => {
    const view = mount(<AnswerBar onSubmit={() => undefined} />);
    type(inputOf(view.container), 'あ'.repeat(25));
    expect(Array.from(inputOf(view.container).value)).toHaveLength(20);
    type(inputOf(view.container), '\u{1F600}'.repeat(25));
    expect(Array.from(inputOf(view.container).value)).toHaveLength(20);
    view.unmount();
  });

  it('disabled のときは、入力も送信もできない', () => {
    const onSubmit = vi.fn();
    const view = mount(<AnswerBar onSubmit={onSubmit} disabled />);
    expect(inputOf(view.container).disabled).toBe(true);
    expect(sendOf(view.container).disabled).toBe(true);
    view.unmount();
  });

  it('外したあとに、タイマーが残らない', () => {
    const view = mount(<AnswerBar onSubmit={() => undefined} />);
    type(inputOf(view.container), 'a');
    click(sendOf(view.container));
    view.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
