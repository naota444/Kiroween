import { readFileSync } from 'node:fs';
import path from 'node:path';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Tool } from '../canvas/pad-engine.js';
import { PEN_COLORS } from '../canvas/palette.js';
import { ColorPalette } from './color-palette.js';
import { click, mount, type Mounted } from './dom-test-utils.js';

const noop = vi.fn();

function render(tool: Tool, colorIndex: number, canUndo = false): string {
  return renderToString(
    <ColorPalette
      tool={tool}
      colorIndex={colorIndex}
      onSelect={noop}
      canUndo={canUndo}
      onUndo={noop}
    />,
  );
}
const roomCss = readFileSync(path.resolve(process.cwd(), 'apps/web/src/styles/room.css'), 'utf8');
let mounted: Mounted | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
});

describe('ColorPalette', () => {
  it('ペンの8色がすべて並ぶ', () => {
    const html = render('pen', 0);
    expect(html.match(/color-palette__swatch(?!-)/g)).toHaveLength(8);
    for (const name of PEN_COLORS) {
      expect(html).toContain(`aria-label="${name}"`);
    }
  });

  it('選択中の色だけに active が付く', () => {
    const html = render('pen', 3);
    expect(html.match(/color-palette__swatch--active/g)).toHaveLength(1);
    expect(html).toMatch(/aria-label="orange" aria-pressed="true"/);
  });

  it('塗りつぶしを選んでいるときも、選んだ色に active が付く(その色で塗る)', () => {
    const html = render('fill', 6);
    expect(html.match(/color-palette__swatch--active/g)).toHaveLength(1);
    expect(html).toMatch(/aria-label="blue" aria-pressed="true"/);
  });

  it('消しゴムを選んでいるときは、どの色にも active が付かない', () => {
    expect(render('eraser', 3)).not.toContain('color-palette__swatch--active');
  });

  it('色の見分けを色だけに頼らず、名前を aria-label で持つ', () => {
    expect(render('pen', 0)).toContain('aria-label="black"');
  });
  it('undo ボタンは、8色のあと(いちばん下)にあり、aria-label は Undo、印は ↶', () => {
    const html = render('pen', 0, true);
    const lastSwatch = html.lastIndexOf('color-palette__swatch');
    const undo = html.indexOf('class="color-palette__undo"');
    expect(undo).toBeGreaterThan(lastSwatch);
    expect(html).toMatch(/class="color-palette__undo"[^>]*aria-label="Undo"[^>]*>\u21b6<\/button>/);
  });
  it('戻せないときは undo ボタンを押せない。戻せるときは押せる', () => {
    expect(render('pen', 0, false)).toMatch(/class="color-palette__undo" disabled=""/);
    expect(render('pen', 0, true)).not.toMatch(/class="color-palette__undo" disabled/);
  });
  it('undo ボタンを押すと onUndo が呼ばれる', () => {
    const onUndo = vi.fn();
    mounted = mount(
      <ColorPalette tool="pen" colorIndex={0} onSelect={noop} canUndo onUndo={onUndo} />,
    );
    click(mounted.container.querySelector('.color-palette__undo') as Element);
    expect(onUndo).toHaveBeenCalledOnce();
  });
  it('CSS: 台紙が 250px 以下なら2列にして、undo は2列にまたがる(案 B)', () => {
    const i = roomCss.indexOf('@container (max-height: 250px)');
    expect(i).toBeGreaterThanOrEqual(0);
    expect(roomCss).not.toContain('@container (max-height: 220px)');
    expect(
      roomCss.slice(i, roomCss.indexOf('}', roomCss.indexOf('.color-palette__undo', i))),
    ).toMatch(/grid-column: 1 \/ -1/);
  });
});
