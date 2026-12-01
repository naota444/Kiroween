import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { finishedStoryView } from '../game/test-support.js';
import type { BoardDrawing } from '../state/app-state.js';
import { StoryResult } from './story-result.js';

const sender = { color: 'red' as const, icon: 'cat' as const };
const drawing = (drawingId: string, imageData: string | null): BoardDrawing => ({
  drawingId,
  seq: 1,
  sender,
  imageData,
});

describe('StoryResult', () => {
  it('コマを順番に並べ、段階の名前を付ける。飛ばしたコマは空き', () => {
    const view = finishedStoryView(['d1', null, 'd3', 'd4']);
    const html = renderToString(
      <StoryResult
        game={view}
        drawings={[drawing('d1', 'AAAA'), drawing('d3', 'BBBB'), drawing('d4', 'CCCC')]}
      />,
    );
    const order = ['1. Beginning', '2. Middle', '3. Twist', '4. Ending'].map((s) =>
      html.indexOf(s),
    );
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(html.match(/story-result__img/g)).toHaveLength(3);
    expect(html).toContain('Skipped');
    expect(html).toContain('data:image/png;base64,AAAA');
  });

  it('2人の story も4コマで、Beginning、Middle、Twist、Ending', () => {
    const html = renderToString(
      <StoryResult game={finishedStoryView(['d1', 'd2', 'd3', 'd4'])} drawings={[]} />,
    );
    expect(html).toContain('1. Beginning');
    expect(html).toContain('4. Ending');
  });

  it('お題を見出しにして、描いた人の名札を各コマに付ける(飛ばしたコマには付かない)', () => {
    const view = finishedStoryView(['d1', null, 'd3', 'd4'], 'A robot learns to cook');
    const blue = { color: 'blue' as const, icon: 'dog' as const };
    const html = renderToString(
      <StoryResult
        game={view}
        drawings={[
          drawing('d1', 'AAAA'),
          { drawingId: 'd3', seq: 2, sender: blue, imageData: 'BBBB' },
          drawing('d4', 'CCCC'),
        ]}
      />,
    );
    expect(html).toMatch(/<h2[^>]*>A robot learns to cook<\/h2>/);
    expect(html).not.toContain('The story</h2>');
    expect(html.match(/role="img"/g)).toHaveLength(3);
    expect(html).toContain('aria-label="blue dog"');
    expect(html).toContain('aria-label="red cat"');
  });

  it('お題がないとき(古い状態)は、見出しが The story になる', () => {
    const view = { ...finishedStoryView(['d1', 'd2', 'd3', 'd4']), prompt: null };
    const html = renderToString(<StoryResult game={view} drawings={[]} />);
    expect(html).toMatch(/<h2[^>]*>The story<\/h2>/);
  });

  it('お題の HTML は、タグにならず文字として出る', () => {
    const view = finishedStoryView(['d1', 'd2', 'd3', 'd4'], '<b>x</b>');
    const html = renderToString(<StoryResult game={view} drawings={[]} />);
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;');
    expect(html).not.toContain('<b>x');
  });

  it('文字入力欄がない', () => {
    const html = renderToString(
      <StoryResult game={finishedStoryView(['d1', 'd2', 'd3', 'd4'])} drawings={[]} />,
    );
    expect(html).not.toContain('<input');
    expect(html).not.toContain('<textarea');
  });
});
