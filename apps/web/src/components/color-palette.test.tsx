import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { PEN_COLORS } from '../canvas/palette.js';
import { ColorPalette } from './color-palette.js';

const noop = vi.fn();

function render(tool: 'pen' | 'eraser', colorIndex: number): string {
  return renderToString(<ColorPalette tool={tool} colorIndex={colorIndex} onSelect={noop} />);
}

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

  it('消しゴムを選んでいるときは、どの色にも active が付かない', () => {
    expect(render('eraser', 3)).not.toContain('color-palette__swatch--active');
  });

  it('色の見分けを色だけに頼らず、名前を aria-label で持つ', () => {
    expect(render('pen', 0)).toContain('aria-label="black"');
  });
});
