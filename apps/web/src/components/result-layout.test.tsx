import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { KEYS, finishedStoryView, who } from '../game/test-support.js';
import { ChainResult } from './chain-result.js';
import { ResultLayout } from './result-layout.js';
import { ScoresResult } from './scores-result.js';
import { StoryResult } from './story-result.js';
import { VoteResult } from './vote-result.js';

/** 要約が中身より前にあり、中身が result-layout__body(スクロールの枠)に入っているか */
function expectSummaryFirst(html: string, summaryText: string, bodyText: string) {
  const summary = html.indexOf('result-layout__summary');
  const body = html.indexOf('result-layout__body');
  expect(summary).toBeGreaterThanOrEqual(0);
  expect(body).toBeGreaterThan(summary);
  const s = html.indexOf(summaryText);
  const b = html.indexOf(bodyText, body);
  expect(s).toBeGreaterThan(summary);
  expect(s).toBeLessThan(body);
  expect(b).toBeGreaterThan(body);
}

// Feature: room-modes, 要件 10.9: 結果の画面は、要約が上で、中身がその下(プレイテスト 2)
describe('ResultLayout', () => {
  it('要約と中身を、この順に、別々の枠に入れる', () => {
    const html = renderToString(
      <ResultLayout className="x-result" label="Result" summary={<p>SUMMARY</p>}>
        <p>BODY</p>
      </ResultLayout>,
    );
    expect(html).toContain('class="result-layout x-result"');
    expect(html).toContain('aria-label="Result"');
    expectSummaryFirst(html, 'SUMMARY', 'BODY');
  });

  it('描いて投票: 勝者と AI 審査員の選びが要約、絵と票数が中身', () => {
    const html = renderToString(
      <VoteResult
        prompt="a cat"
        entries={[
          { drawingId: 'd1', sender: who(KEYS[0]), imageData: 'AAAA', votes: 2, winner: true },
        ]}
        winners={[who(KEYS[0])]}
        judge={{ winner: who(KEYS[0]), reason: 'Nice lines' }}
      />,
    );
    expectSummaryFirst(html, 'vote-result__winners', 'vote-result__list');
    expect(html.indexOf('Nice lines')).toBeLessThan(html.indexOf('result-layout__body'));
  });

  it('whats_this: 勝者と点数が要約、渡した中身(答えの一覧)がその下', () => {
    const html = renderToString(
      <ScoresResult
        scores={[
          { identity: who(KEYS[0]), points: 2 },
          { identity: who(KEYS[1]), points: 1 },
        ]}
        winners={[who(KEYS[0])]}
        details={<p>ANSWERS</p>}
      />,
    );
    expectSummaryFirst(html, 'scores-result__list', 'ANSWERS');
    expect(html.indexOf('scores-result__winners')).toBeLessThan(
      html.indexOf('result-layout__body'),
    );
  });

  it('story: お題が要約、コマが中身', () => {
    const view = finishedStoryView(['d1', null, 'd3', 'd4'], 'The Three Little Pigs');
    const html = renderToString(<StoryResult game={view} drawings={[]} />);
    expectSummaryFirst(html, 'The Three Little Pigs', 'story-result__panels');
  });

  it('picture_chain: Turn の数と終わった理由が要約、Turn のカードの並びが中身', () => {
    const base = { linkedFrom: null, candidates: ['cat'], linked: null };
    const html = renderToString(
      <ChainResult
        chain={{
          turns: [
            { drawingId: 'a', drawer: KEYS[0], intent: 'a cat', reading: 'cat', ...base },
            { drawingId: 'b', drawer: KEYS[1], intent: null, reading: 'tiger', ...base },
          ],
          end: { reason: 'limit', turn: 1 },
          unread: 0,
        }}
        images={{ a: 'AAAA', b: 'AAAA' }}
      />,
    );
    expectSummaryFirst(html, '2 turns', 'chain-result__list');
  });
});
