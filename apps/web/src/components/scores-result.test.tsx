import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ScoresResult } from './scores-result.js';
import source from './scores-result.tsx?raw';

const red = { color: 'red', icon: 'cat' } as const;
const blue = { color: 'blue', icon: 'dog' } as const;
const green = { color: 'green', icon: 'fox' } as const;

const scores = [
  { identity: red, points: 1 },
  { identity: blue, points: 3 },
  { identity: green, points: 0 },
];

describe('ScoresResult', () => {
  it('点の多い順に並べ、点数を出す(1 は pt、それ以外は pts)', () => {
    const html = renderToString(<ScoresResult scores={scores} winners={[blue]} />);
    const order = ['blue dog', 'red cat', 'green fox'].map((l) =>
      html.indexOf(`aria-label="${l}"`),
    );
    expect(order[0]).toBeLessThan(order[1] as number);
    expect(order[1]).toBeLessThan(order[2] as number);
    expect(html).toContain('3 pts');
    expect(html).toContain('1 pt<');
    expect(html).toContain('0 pts');
  });

  it('勝者の行だけに winner の印が付く。1人なら Winner、同点なら Winners', () => {
    const one = renderToString(<ScoresResult scores={scores} winners={[blue]} />);
    expect(one.match(/scores-result__row--winner/g)).toHaveLength(1);
    expect(one).toContain('Winner');
    expect(one).not.toContain('Winners');
    const tie = renderToString(<ScoresResult scores={scores} winners={[blue, red]} />);
    expect(tie.match(/scores-result__row--winner/g)).toHaveLength(2);
    expect(tie).toContain('Winners');
  });

  it('勝者なしのときは「No winner this time」', () => {
    const html = renderToString(<ScoresResult scores={scores} winners={[]} />);
    expect(html).toContain('No winner this time');
    expect(html).not.toContain('scores-result__row--winner');
  });

  it('scores が null でも落ちず、行は出ない', () => {
    const html = renderToString(<ScoresResult scores={null} winners={[]} />);
    expect(html).not.toContain('<li');
  });

  it('reveal を渡すと、答えと正解者を出す。正解者がいなければ「Nobody guessed it」', () => {
    const won = renderToString(
      <ScoresResult scores={scores} winners={[]} reveal={{ word: 'cat', winner: red }} />,
    );
    expect(won).toContain('The answer was');
    expect(won).toContain('>cat<');
    expect(won).toContain('Guessed by');
    const nobody = renderToString(
      <ScoresResult scores={scores} winners={[]} reveal={{ word: 'dog', winner: null }} />,
    );
    expect(nobody).toContain('Nobody guessed it');
    expect(renderToString(<ScoresResult scores={scores} winners={[]} />)).not.toContain(
      'The answer was',
    );
  });

  it('答えの文字は、タグにならず文字として出る', () => {
    const html = renderToString(
      <ScoresResult scores={null} winners={[]} reveal={{ word: '<i>x</i>', winner: null }} />,
    );
    expect(html).toContain('&lt;i&gt;x&lt;/i&gt;');
  });

  it('元の配列を並べ替えない。入力欄も innerHTML もない', () => {
    renderToString(<ScoresResult scores={scores} winners={[]} />);
    expect(scores.map((s) => s.points)).toEqual([1, 3, 0]);
    const html = renderToString(<ScoresResult scores={scores} winners={[]} />);
    expect(html).not.toMatch(/<input|<textarea|contenteditable|<button/);
    expect(source).not.toMatch(/dangerouslySetInnerHTML|innerHTML/);
  });
});
