import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { finishedVoteView } from '../game/test-support.js';
import type { BoardDrawing } from '../state/app-state.js';
import { VoteResult } from './vote-result.js';

const red = { color: 'red' as const, icon: 'cat' as const };
const blue = { color: 'blue' as const, icon: 'dog' as const };
const drawing = (drawingId: string, sender: BoardDrawing['sender']): BoardDrawing => ({
  drawingId,
  seq: 1,
  sender,
  imageData: 'AAAA',
});
const drawings = [drawing('d0', red), drawing('d1', blue)];

describe('VoteResult', () => {
  it('勝者が1人: 勝者の名札と、絵ごとの票数が出る', () => {
    const html = renderToString(
      <VoteResult game={finishedVoteView(2, [0], { d0: 2, d1: 1 })} drawings={drawings} />,
    );
    expect(html).toContain('Winner');
    expect(html).not.toContain('Tie');
    expect(html).toContain('aria-label="red cat"');
    expect(html).toContain('Votes 2');
    expect(html).toContain('Votes 1');
    expect(html).toContain('data:image/png;base64,AAAA');
  });

  it('同点(2人が1票ずつ): 両方が勝者として並ぶ', () => {
    const html = renderToString(
      <VoteResult game={finishedVoteView(2, [0, 1], { d0: 1, d1: 1 })} drawings={drawings} />,
    );
    expect(html).toContain('Tie');
    expect(html.match(/vote-result__winners/g)).toHaveLength(1);
    expect(html.split('aria-label="blue dog"').length).toBeGreaterThan(2); // 勝者と、絵の送り主
    expect(html.match(/Votes 1/g)).toHaveLength(2);
  });

  it('勝者なし', () => {
    const html = renderToString(
      <VoteResult game={finishedVoteView(2, [], { d0: 0, d1: 0 })} drawings={drawings} />,
    );
    expect(html).toContain('No winner this time.');
  });

  it('文字入力欄がない', () => {
    const html = renderToString(
      <VoteResult game={finishedVoteView(2, [0], { d0: 1, d1: 0 })} drawings={drawings} />,
    );
    expect(html).not.toContain('<input');
    expect(html).not.toContain('<textarea');
  });
});
