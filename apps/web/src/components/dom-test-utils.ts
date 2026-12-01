import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';

// React の act を使う環境であることを知らせる
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

export type Mounted = {
  container: HTMLElement;
  render: (element: ReactElement) => void;
  unmount: () => void;
};

/** jsdom に部品を描画する(クリックや入力のテスト用)。使い終わったら unmount する */
export function mount(element: ReactElement): Mounted {
  const container = document.createElement('div');
  document.body.append(container);
  const root: Root = createRoot(container);
  act(() => root.render(element));
  return {
    container,
    render: (next) => act(() => root.render(next)),
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

/** ボタンなどをクリックする */
export function click(element: Element): void {
  act(() => {
    element.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
}
