import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { click, mount } from './dom-test-utils.js';
import { VoteResult, type VoteEntry } from './vote-result.js';
import source from './vote-result.tsx?raw';

const red = { color: 'red', icon: 'cat' } as const;
const blue = { color: 'blue', icon: 'dog' } as const;

const entries: VoteEntry[] = [
  { drawingId: 'a', sender: red, imageData: 'AAAA', votes: 1, winner: false },
  { drawingId: 'b', sender: blue, imageData: 'BBBB', votes: 3, winner: true },
];

describe('VoteResult', () => {
  it('お題と勝者を出し、絵を票の多い順に並べ、票数を出す', () => {
    const html = renderToString(<VoteResult prompt="a cat" entries={entries} winners={[blue]} />);
    expect(html).toContain('a cat');
    expect(html).toContain('Winner');
    expect(html).not.toContain('Winners');
    expect(html.indexOf('BBBB')).toBeLessThan(html.indexOf('AAAA'));
    expect(html).toContain('3 votes');
    expect(html).toContain('1 vote<');
    expect(html.match(/vote-result__item--winner/g)).toHaveLength(1);
  });

  it('同点で勝者が複数のときは「Winners」と全員の名札を出す', () => {
    const html = renderToString(
      <VoteResult prompt={null} entries={entries} winners={[red, blue]} />,
    );
    expect(html).toContain('Winners');
    expect(html).toContain('aria-label="red cat"');
    expect(html).toContain('aria-label="blue dog"');
  });

  it('勝者なしのときは「No winner this time」。お題がなければお題の行を出さない', () => {
    const html = renderToString(<VoteResult prompt={null} entries={[]} winners={[]} />);
    expect(html).toContain('No winner this time');
    expect(html).not.toContain('vote-result__prompt');
  });

  it('画像がない絵は、表示できないことを出す', () => {
    const html = renderToString(
      <VoteResult
        prompt={null}
        entries={[{ drawingId: 'x', sender: null, imageData: null, votes: 0, winner: false }]}
        winners={[]}
      />,
    );
    expect(html).toContain('Can&#x27;t show this drawing');
    expect(html).toContain('0 votes');
  });

  it('onEnlarge を渡すと、絵をタップして drawingId が渡る。渡さなければボタンにならない', () => {
    const onEnlarge = vi.fn();
    const view = mount(
      <VoteResult prompt={null} entries={entries} winners={[blue]} onEnlarge={onEnlarge} />,
    );
    const thumbs = view.container.querySelectorAll('.vote-result__thumb');
    expect(thumbs).toHaveLength(2);
    click(thumbs[0] as Element);
    expect(onEnlarge).toHaveBeenCalledWith('b');
    view.unmount();
    expect(
      renderToString(<VoteResult prompt={null} entries={entries} winners={[]} />),
    ).not.toContain('<button');
  });

  it('文字入力欄がなく、HTML を直接差し込まず、元の配列を並べ替えない', () => {
    const html = renderToString(<VoteResult prompt="x" entries={entries} winners={[]} />);
    expect(html).not.toMatch(/<input|<textarea|contenteditable/);
    expect(source).not.toMatch(/dangerouslySetInnerHTML|innerHTML/);
    expect(entries.map((e) => e.drawingId)).toEqual(['a', 'b']);
  });
});
