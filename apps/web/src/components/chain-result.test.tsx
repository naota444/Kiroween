import type { ChainResult as ChainData, ChainTurnResult } from '@doodle-nearby/core';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { KEYS } from '../game/test-support.js';
import { ChainResult, endText } from './chain-result.js';
import source from './chain-result.tsx?raw';

const images = { d0: 'AAAA', d1: 'BBBB', d2: 'CCCC' };

const turn = (over: Partial<ChainTurnResult> = {}): ChainTurnResult => ({
  drawingId: 'd0',
  drawer: KEYS[0],
  intent: null,
  reading: null,
  linkedFrom: null,
  candidates: [],
  linked: null,
  ...over,
});

const chain = (turns: ChainTurnResult[], end: ChainData['end'], unread = 0): ChainData => ({
  turns,
  end,
  unread,
});

const render = (c: ChainData) => renderToString(<ChainResult chain={c} images={images} />);

describe('ChainResult: 要約', () => {
  it('Turn の数と、終わった理由(limit)', () => {
    const html = render(chain([turn(), turn({ drawingId: 'd1' })], { reason: 'limit', turn: 1 }));
    expect(html).toContain('2 turns');
    expect(html).toContain('All 2 turns done.');
    expect(render(chain([turn()], { reason: 'limit', turn: 0 }))).toContain('1 turn<');
  });

  it('終わった理由の4種類', () => {
    const turns = [turn({ reading: 'tiger', candidates: ['tiger'] })];
    expect(endText(chain(turns, { reason: 'broken', turn: 0 }))).toBe(
      "Turn 1 didn't link to the one before.",
    );
    expect(endText(chain(turns, { reason: 'repeat', turn: 0 }))).toBe(
      'The AI saw \u201Ctiger\u201D again.',
    );
    expect(endText(chain(turns, { reason: 'limit', turn: 0 }))).toBe('All 1 turns done.');
    expect(endText(chain(turns, { reason: 'left', turn: 0 }))).toBe(
      'Players left, so the chain ended.',
    );
  });

  it("読めなかった Turn があるときだけ「AI couldn't read some drawings」", () => {
    const turns = [turn()];
    expect(render(chain(turns, { reason: 'limit', turn: 0 }, 1))).toContain(
      'AI couldn&#x27;t read some drawings',
    );
    expect(render(chain(turns, { reason: 'limit', turn: 0 }, 0))).not.toContain(
      'read some drawings',
    );
  });
});

describe('ChainResult: Turn のカード', () => {
  it('絵、名札、AI の読み(ほかの候補つき)、つながりを、この順に出す。Intent の行はない(プレイテスト 4)', () => {
    const html = render(
      chain(
        [
          turn({ intent: 'a cat', reading: 'cat', candidates: ['cat'] }),
          turn({
            drawingId: 'd1',
            drawer: KEYS[1],
            intent: 'little cat',
            reading: 'kitten',
            linkedFrom: 'cat',
            candidates: ['kitten', 'cat', 'kitty'],
            linked: true,
          }),
        ],
        { reason: 'limit', turn: 1 },
      ),
    );
    expect(html).not.toContain('Meant:');
    expect(html).not.toContain('a cat');
    expect(html).not.toContain('little cat');
    expect(html).not.toContain('chain-result__intent');
    expect(html).toContain('AI saw: cat');
    expect(html).toContain('AI saw: kitten');
    expect(html).toContain('(also: cat, kitty)');
    expect(html).toContain('cat \u2192 kitten');
    expect(html).toContain('aria-label="Linked"');
    const order = ['AAAA', 'aria-label="red cat"', 'AI saw: cat', 'BBBB', 'AI saw: kitten'];
    const positions = order.map((s) => html.indexOf(s));
    expect(positions.every((p) => p >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });
  it('候補が1つだけなら also を出さない。読めなかった絵は「AI saw: ?」', () => {
    const html = render(
      chain([turn({ reading: 'cat', candidates: ['cat'] }), turn({ drawingId: 'd1' })], {
        reason: 'limit',
        turn: 1,
      }),
    );
    expect(html).not.toContain('also:');
    expect(html).toContain('AI saw: ?');
    expect(html).not.toContain('read this');
  });
  it('✗ で終わった Turn: 読みと、ほかの候補と、Not linked。No answer は出ない', () => {
    const html = render(
      chain(
        [
          turn({ reading: 'apple', candidates: ['apple'] }),
          turn({
            drawingId: 'd1',
            reading: 'dog',
            candidates: ['dog', 'puppy'],
            linked: false,
          }),
        ],
        { reason: 'broken', turn: 1 },
      ),
    );
    expect(html).toContain('AI saw: dog');
    expect(html).toContain('(also: puppy)');
    expect(html).toContain('aria-label="Not linked"');
    expect(html).toContain('\u2717');
    expect(html).not.toContain('No answer');
  });
  it('同じ単語で終わった Turn は「Same word」', () => {
    const html = render(
      chain(
        [
          turn({ reading: 'tiger', candidates: ['tiger'] }),
          turn({
            drawingId: 'd1',
            reading: 'tiger',
            linkedFrom: 'cat',
            candidates: ['tiger'],
            linked: true,
          }),
        ],
        { reason: 'repeat', turn: 1 },
      ),
    );
    expect(html).toContain('aria-label="Same word"');
    expect(html).not.toContain('aria-label="Linked"');
  });
  it('飛ばした Turn は「Skipped」だけ。描いた人の名札を出す。画像がなければ表示できない', () => {
    const html = render(
      chain([turn({ drawingId: null, drawer: null }), turn({ drawingId: 'zzz' })], {
        reason: 'limit',
        turn: 1,
      }),
    );
    expect(html).toContain('Skipped');
    expect(html).toContain('Can&#x27;t show this drawing');
    expect(html.match(/AI saw/g)).toHaveLength(1); // 飛ばした Turn には AI の行がない
    expect(html).toContain('aria-label="red cat"');
  });
  it('空の Turn でも落ちない。読みの HTML は文字として出る。入力欄も innerHTML もない', () => {
    expect(render(chain([], { reason: 'limit', turn: 0 }))).not.toContain('chain-result__step');
    const html = render(
      chain([turn({ reading: '<b>x</b>', candidates: ['<b>x</b>'] })], {
        reason: 'limit',
        turn: 0,
      }),
    );
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;');
    expect(html).not.toContain('<b>');
    expect(html).not.toMatch(/<input|<textarea|contenteditable|<button/);
    expect(source).not.toMatch(/dangerouslySetInnerHTML|innerHTML/);
  });
});
