import { readFileSync } from 'node:fs';
import path from 'node:path';
import { renderToString } from 'react-dom/server';
import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { click, mount } from './dom-test-utils.js';
import { EnlargedDrawing } from './enlarged-drawing.js';
import source from './enlarged-drawing.tsx?raw';

const noop = (): void => undefined;

// vitest はルートから動かす。CSS は ?raw だと空になるので、ファイルを直接読む
const css = readFileSync(path.resolve(process.cwd(), 'apps/web/src/styles/game.css'), 'utf8');

describe('EnlargedDrawing', () => {
  it('絵を data URL で出し、閉じるボタンがある。投票のボタンは、渡さなければ出ない', () => {
    const html = renderToString(<EnlargedDrawing imageData="AAAA" onClose={noop} />);
    expect(html).toContain('src="data:image/png;base64,AAAA"');
    expect(html).toContain('Close');
    expect(html).not.toContain('Vote for this');
    expect(html).toContain('role="dialog"');
  });

  it('描いた人の名札は、渡したときだけ出る', () => {
    const withSender = renderToString(
      <EnlargedDrawing imageData="AAAA" sender={{ color: 'red', icon: 'cat' }} onClose={noop} />,
    );
    expect(withSender).toContain('aria-label="red cat"');
    expect(renderToString(<EnlargedDrawing imageData="AAAA" onClose={noop} />)).not.toContain(
      'aria-label="red cat"',
    );
  });

  it('画像がないとき(null)は、表示できないことを出す', () => {
    const html = renderToString(<EnlargedDrawing imageData={null} onClose={noop} />);
    expect(html).toContain('Can&#x27;t show this drawing');
    expect(html).not.toContain('<img');
  });

  it('onVote を渡すと「Vote for this」が出て、押すと呼ばれる', () => {
    const onVote = vi.fn();
    const view = mount(<EnlargedDrawing imageData="AAAA" onClose={noop} onVote={onVote} />);
    const button = view.container.querySelector<HTMLButtonElement>('.enlarged__vote');
    expect(button?.textContent).toBe('Vote for this');
    click(button as HTMLButtonElement);
    expect(onVote).toHaveBeenCalledTimes(1);
    view.unmount();
  });

  it('投票済み(voted)は、投票のボタンが押せず「Voted」と出る', () => {
    const onVote = vi.fn();
    const view = mount(<EnlargedDrawing imageData="AAAA" onClose={noop} onVote={onVote} voted />);
    const button = view.container.querySelector<HTMLButtonElement>('.enlarged__vote');
    expect(button?.disabled).toBe(true);
    expect(button?.textContent).toBe('Voted');
    click(button as HTMLButtonElement);
    expect(onVote).not.toHaveBeenCalled();
    view.unmount();
  });

  it('閉じるボタンと Escape キーで onClose が呼ばれる。背景のクリックでは呼ばれない', () => {
    const onClose = vi.fn();
    const view = mount(<EnlargedDrawing imageData="AAAA" onClose={onClose} />);
    click(view.container.querySelector('.enlarged') as Element);
    click(view.container.querySelector('.enlarged__img') as Element);
    expect(onClose).not.toHaveBeenCalled();
    click(view.container.querySelector('.enlarged__close') as Element);
    expect(onClose).toHaveBeenCalledTimes(1);
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(onClose).toHaveBeenCalledTimes(2);
    view.unmount();
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(onClose).toHaveBeenCalledTimes(2); // 外したあとは呼ばれない
  });

  it('caption は、渡したときだけ、テキストとして出る', () => {
    const html = renderToString(
      <EnlargedDrawing imageData="AAAA" onClose={noop} caption="Previous panel" />,
    );
    expect(html).toContain('enlarged__caption');
    expect(html).toContain('Previous panel');
    expect(renderToString(<EnlargedDrawing imageData="AAAA" onClose={noop} />)).not.toContain(
      'enlarged__caption',
    );
  });

  it('文字入力欄がなく、HTML を直接差し込まない', () => {
    const html = renderToString(
      <EnlargedDrawing
        imageData="AAAA"
        onClose={noop}
        onVote={noop}
        sender={{ color: 'blue', icon: 'dog' }}
      />,
    );
    expect(html).not.toMatch(/<input|<textarea|contenteditable/);
    expect(source).not.toMatch(/dangerouslySetInnerHTML|innerHTML/);
  });

  it('オーバーレイと絵は、タッチを受けない(受けるのはボタンだけ)', () => {
    expect(css).toMatch(/\.enlarged\s*\{[^}]*pointer-events:\s*none/);
    expect(css).toMatch(/\.enlarged__actions \.btn\s*\{[^}]*pointer-events:\s*auto/);
  });
});
