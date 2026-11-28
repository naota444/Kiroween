import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { CanvasPad } from './canvas-pad.js';

const noop = vi.fn();

function render(): string {
  return renderToString(
    <CanvasPad roomId="r1" sendStatus="idle" onAction={noop} onSendMessage={noop} />,
  );
}

describe('CanvasPad の額縁', () => {
  it('canvas は額縁の要素の中にある', () => {
    expect(render()).toMatch(/<div class="canvas-frame"><canvas[^>]*class="canvas-pad"/);
  });

  it('額縁は台紙の要素の中にある', () => {
    expect(render()).toMatch(/<div class="canvas-stage"><div class="canvas-frame">/);
  });

  it('額縁と台紙はツールバーより前に出る', () => {
    const html = render();
    expect(html.indexOf('canvas-stage')).toBeLessThan(html.indexOf('class="toolbar"'));
  });
});
