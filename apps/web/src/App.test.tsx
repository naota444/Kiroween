import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { App } from './App.js';

describe('App', () => {
  it('起動直後は入口画面で、位置を探していることを表示する', () => {
    expect(renderToString(<App />)).toContain('Finding rooms near you');
  });

  it('横向き用の警告文を含む', () => {
    expect(renderToString(<App />)).toContain('Please turn your phone upright.');
  });

  it('文字入力欄・音・動画の要素を含まない', () => {
    const html = renderToString(<App />);
    expect(html).not.toContain('<input');
    expect(html).not.toContain('<textarea');
    expect(html).not.toContain('contenteditable');
    expect(html).not.toContain('<audio');
    expect(html).not.toContain('<video');
  });
});
