import type { ParticipantIdentity } from '@doodle-nearby/core';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  KEYS,
  finishedWhatsThisView,
  lobbyView,
  storyView,
  whatsThisView,
  who,
} from '../game/test-support.js';
import type { AnswerEntry, AnswerRound, BoardDrawing } from '../state/app-state.js';
import { ANSWER_LIST_LABELS, AnswerList, AnswerRounds, answersToShow } from './answer-list.js';
import { mount, type Mounted } from './dom-test-utils.js';
import { RoomScreen } from './room-screen.js';

// キャンバスは、この確認に関係しないので、置き換える(jsdom には canvas の描画がない)
vi.mock('./canvas-pad.js', () => ({ CanvasPad: () => <div data-testid="canvas" /> }));

let mounted: Mounted | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
});

const entry = (id: string, key: string, text: string, correct = false): AnswerEntry => ({
  commentId: id,
  sender: who(key),
  text,
  correct,
});

describe('AnswerList', () => {
  it('名札と答えを、届いた順に並べる。勝った答えにだけ ✓ と Winner が付く', () => {
    const html = renderToString(
      <AnswerList
        entries={[
          entry('a', KEYS[1], 'dog'),
          entry('b', KEYS[2], 'kitty'),
          entry('c', KEYS[1], 'cat', true),
        ]}
      />,
    );
    const order = ['dog', 'kitty', 'cat'].map((t) => html.indexOf(`>${t}<`));
    expect(order[0]).toBeLessThan(order[1] as number);
    expect(order[1]).toBeLessThan(order[2] as number);
    expect(html.match(/answer-list__item--correct/g)).toHaveLength(1);
    expect(html.match(new RegExp(ANSWER_LIST_LABELS.winner, 'g'))).toHaveLength(1);
    expect(html).toContain('aria-label="blue dog"');
    expect(html).toContain('aria-label="green fox"');
  });
  it('本文は HTML として解釈しない', () => {
    const html = renderToString(<AnswerList entries={[entry('a', KEYS[1], '<b>x</b>')]} />);
    expect(html).not.toContain('<b>x</b>');
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;');
  });
  it('答えがなければ No answers yet', () => {
    expect(renderToString(<AnswerList entries={[]} />)).toContain(ANSWER_LIST_LABELS.empty);
  });
});

describe('AnswerRounds(結果の画面)', () => {
  it('全ラウンドを、ラウンドの番号の順に Round n の見出し付きで並べる。答えのないラウンドは出さない', () => {
    const rounds: AnswerRound[] = [
      { drawingId: 'd3', round: 3, entries: [entry('x', KEYS[0], 'sun', true)] },
      { drawingId: 'd1', round: 1, entries: [entry('y', KEYS[1], 'cat', true)] },
      { drawingId: 'd2', round: 2, entries: [] },
    ];
    const html = renderToString(<AnswerRounds rounds={rounds} />);
    expect(html.indexOf('Round 1')).toBeGreaterThanOrEqual(0);
    expect(html.indexOf('Round 1')).toBeLessThan(html.indexOf('Round 3'));
    expect(html).not.toContain('Round 2');
    expect(html.indexOf('>cat<')).toBeLessThan(html.indexOf('>sun<'));
  });
  it('答えが1つもなければ、何も出さない', () => {
    expect(renderToString(<AnswerRounds rounds={[]} />)).toBe('');
  });
});

describe('answersToShow', () => {
  const rounds: AnswerRound[] = [
    { drawingId: 'old', round: 1, entries: [entry('p', KEYS[2], 'cat', true)] },
    { drawingId: 'dr1', round: 2, entries: [entry('q', KEYS[2], 'dog')] },
  ];
  it('推測の場面: 今のラウンド(出題の絵の drawingId)。まだ答えがなければ空', () => {
    expect(answersToShow(whatsThisView(3, 2, 'guessing'), rounds)?.map((e) => e.text)).toEqual([
      'dog',
    ]);
    expect(answersToShow(whatsThisView(3, 2, 'guessing'), [])).toEqual([]);
  });
  it('描く場面: 前のラウンドの答えが公開されている間だけ、前のラウンド', () => {
    const view = whatsThisView(3, 2, 'drawing', { word: 'cat', winner: KEYS[2] });
    expect(answersToShow(view, rounds)?.map((e) => e.text)).toEqual(['cat']);
    expect(answersToShow(whatsThisView(3, 1, 'drawing'), rounds)).toBeNull();
  });
  it('ほかのモード、ロビー、終了、ゲームなしでは null', () => {
    expect(answersToShow(null, rounds)).toBeNull();
    expect(answersToShow(lobbyView(3), rounds)).toBeNull();
    expect(answersToShow(storyView(3, 0), rounds)).toBeNull();
    expect(answersToShow(finishedWhatsThisView([1, 1, 0]), rounds)).toBeNull();
  });
});

describe('RoomScreen の答えの一覧', () => {
  const drawings: BoardDrawing[] = [
    { drawingId: 'dr1', seq: 1, sender: who(KEYS[0]), imageData: 'AAAA' },
  ];
  function show(
    game: Parameters<typeof RoomScreen>[0]['game'],
    youKey: string,
    answers: AnswerRound[],
  ) {
    const you: ParticipantIdentity = who(youKey);
    mounted = mount(
      <RoomScreen
        roomId="r1"
        roomCode="1234"
        game={game}
        you={you}
        participants={[you]}
        drawings={drawings}
        comment={null}
        sendStatus="idle"
        onAction={vi.fn()}
        onSendMessage={vi.fn()}
        now={5_000}
        answers={answers}
      />,
    );
    return mounted.container;
  }
  const current: AnswerRound[] = [
    { drawingId: 'dr1', round: 1, entries: [entry('a', KEYS[2], 'kitty')] },
  ];
  it('推測の場面で答える人: 出題の絵が拡大され、一覧は拡大表示の中(絵の下)に出る', () => {
    const el = show(whatsThisView(3, 1, 'guessing'), KEYS[1], current);
    const dialog = el.querySelector('.enlarged');
    expect(dialog?.querySelector('.answer-list')?.textContent).toContain('kitty');
    expect(el.querySelector('.room-screen__answers')).toBeNull();
  });
  it('推測の場面の出題者(拡大しない): 一覧は上の画面の帯の下に出る', () => {
    const el = show(whatsThisView(3, 1, 'guessing'), KEYS[0], current);
    expect(el.querySelector('.enlarged')).toBeNull();
    expect(el.querySelector('.room-screen__answers')?.textContent).toContain('kitty');
  });
  it('次のラウンドの描く場面: 答えの帯の下に、前のラウンドの一覧が残る', () => {
    const done: AnswerRound[] = [
      {
        drawingId: 'dr1',
        round: 1,
        entries: [entry('a', KEYS[2], 'kitty'), entry('b', KEYS[1], 'cat', true)],
      },
    ];
    const el = show(
      whatsThisView(3, 2, 'drawing', { word: 'cat', winner: KEYS[1] }),
      KEYS[2],
      done,
    );
    const list = el.querySelector('.room-screen__answers');
    expect(list?.textContent).toContain('kitty');
    expect(list?.querySelector('.answer-list__item--correct')?.textContent).toContain('cat');
  });
  it('結果の画面: 全ラウンドが Round n の見出し付きで、点数といっしょにスクロールの中に並ぶ', () => {
    const all: AnswerRound[] = [
      { drawingId: 'd1', round: 1, entries: [entry('a', KEYS[1], 'cat', true)] },
      { drawingId: 'd2', round: 2, entries: [entry('b', KEYS[0], 'sun', true)] },
      { drawingId: 'd3', round: 3, entries: [entry('c', KEYS[0], 'moon')] },
    ];
    const el = show(finishedWhatsThisView([2, 2, 0]), KEYS[0], all);
    const result = el.querySelector('.scores-result.result-layout');
    // 勝者と点数は要約(上に固定)、答えの一覧は中身(スクロール)に入る(プレイテスト 2)
    const summary = result?.querySelector('.result-layout__summary');
    const body = result?.querySelector('.result-layout__body');
    expect(summary?.querySelector('.scores-result__winners')).not.toBeNull();
    expect(summary?.querySelector('.scores-result__list')).not.toBeNull();
    expect(summary?.querySelector('.answer-list')).toBeNull();
    const titles = [...(body?.querySelectorAll('.answer-list__title') ?? [])].map(
      (h) => h.textContent,
    );
    expect(titles).toEqual(['Round 1', 'Round 2', 'Round 3']);
    expect(el.querySelector('.room-screen__answers')).toBeNull();
  });
  it('ほかのモードでは、一覧を出さない', () => {
    const el = show(storyView(3, 0), KEYS[0], current);
    expect(el.querySelector('.answer-list')).toBeNull();
  });
});
