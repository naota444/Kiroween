import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { Toolbar } from './toolbar.js';

const noop = vi.fn();

function render(overrides: Partial<Parameters<typeof Toolbar>[0]> = {}): string {
  return renderToString(
    <Toolbar
      tool="pen"
      widthIndex={0}
      hasContent={false}
      sendStatus="idle"
      sendError={null}
      onSet={noop}
      onClearAll={noop}
      onSend={noop}
      {...overrides}
    />,
  );
}

describe('Toolbar', () => {
  it('太さ2種類、消しゴム、全消し、送信のボタンがある', () => {
    const html = render();
    expect(html.match(/toolbar__width-sample/g)).toHaveLength(2);
    expect(html).toContain('Erase');
    expect(html).toContain('Clear');
    expect(html).toContain('Send');
  });

  it('色のボタンは含まない(色は額縁の脇のパレットに出る)', () => {
    expect(render()).not.toContain('toolbar__color');
  });

  it('選択中の太さだけに active が付く', () => {
    const html = render({ tool: 'pen', widthIndex: 1 });
    expect(html.match(/toolbar__tool--active/g)).toHaveLength(1);
    expect(html).toMatch(/aria-label="width 10" aria-pressed="true"/);
  });

  it('消しゴムを選ぶと、消しゴムだけに active が付く', () => {
    const html = render({ tool: 'eraser' });
    expect(html.match(/toolbar__tool--active/g)).toHaveLength(1);
    expect(html).toMatch(/toolbar__eraser toolbar__tool--active/);
  });

  it('描いた内容がないとき Send は disabled、あるとき有効', () => {
    expect(render({ hasContent: false })).toMatch(/<button[^>]*disabled=""[^>]*>Send<\/button>/);
    expect(render({ hasContent: true })).not.toMatch(/<button[^>]*disabled=""[^>]*>Send<\/button>/);
  });

  it('送信中は Send が disabled になる', () => {
    expect(render({ hasContent: true, sendStatus: 'sending' })).toMatch(
      /<button[^>]*disabled=""[^>]*>Send<\/button>/,
    );
  });

  it('エラー文言は専用の欄に出る', () => {
    const html = render({ sendError: 'Draw something first.' });
    expect(html).toMatch(/toolbar__error[^>]*>Draw something first\.</);
  });
});
