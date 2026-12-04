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

describe('CanvasPad のパレット', () => {
  it('パレットは額縁と同じ台紙の中で、額縁のあとに並ぶ', () => {
    const html = render();
    const stage = html.indexOf('class="canvas-stage"');
    const frame = html.indexOf('class="canvas-frame"');
    const palette = html.indexOf('class="color-palette"');
    const toolbar = html.indexOf('class="toolbar"');
    expect(stage).toBeLessThan(frame);
    expect(frame).toBeLessThan(palette);
    expect(palette).toBeLessThan(toolbar);
  });

  it('パレットには8色が並び、ツールバーには色が含まれない', () => {
    const html = render();
    const toolbarHtml = html.slice(html.indexOf('class="toolbar"'));
    expect(html.match(/color-palette__swatch(?!-)/g)).toHaveLength(8);
    expect(toolbarHtml).not.toContain('color-palette__swatch');
    expect(toolbarHtml).not.toContain('toolbar__color');
  });

  it('パレットのいちばん下に undo ボタンがあり、最初は戻せる操作がないので押せない', () => {
    const html = render();
    const palette = html.slice(
      html.indexOf('class="color-palette"'),
      html.indexOf('class="toolbar"'),
    );
    expect(palette).toMatch(/class="color-palette__undo" disabled=""[^>]*aria-label="Undo"/);
    expect(html.slice(html.indexOf('class="toolbar"'))).not.toContain('color-palette__undo');
  });
  it('最初はペンの1番目の色(黒)が選ばれている', () => {
    expect(render()).toMatch(/aria-label="black" aria-pressed="true"/);
  });
});
