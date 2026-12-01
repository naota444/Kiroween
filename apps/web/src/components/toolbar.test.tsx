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
  it('太さ3種類、消しゴム、塗りつぶし、全消し、送信のボタンがある', () => {
    const html = render();
    expect(html.match(/toolbar__width-sample/g)).toHaveLength(3);
    expect(html).toContain('Fill');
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

  it('極太(20)を選ぶと、極太のボタンだけに active が付く', () => {
    const html = render({ tool: 'pen', widthIndex: 2 });
    expect(html.match(/toolbar__tool--active/g)).toHaveLength(1);
    expect(html).toMatch(/aria-label="width 20" aria-pressed="true"/);
  });

  it('太さの見本は、実際の線の太さに合わせた四角になる', () => {
    const html = render();
    // 細 4px、太 10px、極太 20px。見本はそれぞれ +2px で、ボタンの中に収まる大きさ
    expect(html).toContain('width:6px;height:6px');
    expect(html).toContain('width:12px;height:12px');
    expect(html).toContain('width:22px;height:22px');
  });

  it('塗りつぶしを選ぶと、塗りつぶしだけに active が付き、太さには付かない', () => {
    const html = render({ tool: 'fill', widthIndex: 1 });
    expect(html.match(/toolbar__tool--active/g)).toHaveLength(1);
    expect(html).toMatch(/toolbar__fill toolbar__tool--active/);
    expect(html).not.toMatch(/aria-label="width 10" aria-pressed="true"/);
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
