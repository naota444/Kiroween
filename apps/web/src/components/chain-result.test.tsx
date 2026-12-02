import type { GamePanelView } from '@doodle-nearby/core';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ChainResult } from './chain-result.js';
import source from './chain-result.tsx?raw';

const panel = (drawingId: string | null, word: string | null): GamePanelView => ({
  drawingId,
  label: null,
  word,
});

const panels = [panel('d0', 'りんご'), panel('d1', 'ごりら')];
const images = { d0: 'AAAA', d1: 'BBBB' };

describe('ChainResult', () => {
  it('絵と言葉を、交互に並べる', () => {
    const html = renderToString(<ChainResult panels={panels} images={images} />);
    const positions = ['AAAA', 'りんご', 'BBBB', 'ごりら'].map((s) => html.indexOf(s));
    expect(positions.every((p) => p >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    expect(html.match(/chain-result__step/g)).toHaveLength(2);
  });

  it('i 番目の絵を描いた人の名札を、order から出す。order がなければ出さない', () => {
    const order = [
      { color: 'red', icon: 'cat' },
      { color: 'blue', icon: 'dog' },
    ] as const;
    const html = renderToString(<ChainResult panels={panels} images={images} order={[...order]} />);
    expect(html.indexOf('aria-label="red cat"')).toBeLessThan(html.indexOf('BBBB'));
    expect(html).toContain('aria-label="blue dog"');
    expect(renderToString(<ChainResult panels={panels} images={images} />)).not.toContain(
      'role="img"',
    );
  });

  it('飛ばした絵は「Skipped」、飛ばした言葉("-")は「skipped」と出す', () => {
    const html = renderToString(
      <ChainResult panels={[panel(null, '-'), panel('d1', null)]} images={images} />,
    );
    expect(html).toContain('Skipped');
    expect(html).toContain('>skipped<');
    expect(html).not.toContain('>-<');
    expect(html.match(/chain-result__word/g)).toHaveLength(2); // 言葉がない panel には出ない(class は1か所)
  });

  it('画像がない絵は、表示できないことを出す', () => {
    const html = renderToString(<ChainResult panels={[panel('zzz', 'a')]} images={images} />);
    expect(html).toContain('Can&#x27;t show this drawing');
  });

  it('空の panels でも落ちない', () => {
    expect(renderToString(<ChainResult panels={[]} images={{}} />)).not.toContain(
      'chain-result__step',
    );
  });

  it('言葉の HTML は文字として出る。入力欄も innerHTML もない', () => {
    const html = renderToString(<ChainResult panels={[panel('d0', '<b>x</b>')]} images={images} />);
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;');
    expect(html).not.toContain('<b>');
    expect(html).not.toMatch(/<input|<textarea|contenteditable|<button/);
    expect(source).not.toMatch(/dangerouslySetInnerHTML|innerHTML/);
  });
  it('隣どうしの間に ✓ / ✗ を出し、「Links: n / m」と出す。links は渡されたものを使う(画面で計算しない)', () => {
    const four = [panel('d0', 'a'), panel('d1', 'b'), panel('d2', 'c'), panel('d3', 'd')];
    const html = renderToString(
      <ChainResult panels={four} images={images} links={[true, false, true]} />,
    );
    expect(html).toContain('Links: 2 / 3');
    expect(html.match(/chain-result__link--yes/g)).toHaveLength(2);
    expect(html.match(/chain-result__link--no/g)).toHaveLength(1);
    // 並び: 絵と言葉、✓、絵と言葉、✗、…
    const marks = [...html.matchAll(/(\u2713|\u2717)/g)].map((m) => m[1]);
    expect(marks).toEqual(['\u2713', '\u2717', '\u2713']);
    expect(html.indexOf('>a<')).toBeLessThan(html.indexOf('\u2713'));
    expect(html.indexOf('\u2713')).toBeLessThan(html.indexOf('>b<'));
    expect(html).toContain('aria-label="Linked"');
    expect(html).toContain('aria-label="Not linked"');
  });
  it('links が空なら、Links: 0 / 0 で、✓ も ✗ も出ない。順番は order を繰り返して名札を出す', () => {
    const html = renderToString(<ChainResult panels={panels} images={images} />);
    expect(html).toContain('Links: 0 / 0');
    expect(html).not.toMatch(/\u2713|\u2717/);
    const order = [
      { color: 'red', icon: 'cat' },
      { color: 'blue', icon: 'dog' },
    ] as const;
    const four = [panel('d0', 'a'), panel('d1', 'b'), panel('d2', 'c'), panel('d3', 'd')];
    const named = renderToString(<ChainResult panels={four} images={images} order={[...order]} />);
    expect(named.match(/aria-label="red cat"/g)).toHaveLength(2);
    expect(named.match(/aria-label="blue dog"/g)).toHaveLength(2);
  });
});
