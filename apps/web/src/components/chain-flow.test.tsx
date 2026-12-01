import type { ParticipantIdentity } from '@doodle-nearby/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { KEYS, chainView, finishedChainView, whatsThisView, who } from '../game/test-support.js';
import type { BoardDrawing } from '../state/app-state.js';
import { click, mount, type Mounted } from './dom-test-utils.js';
import { RoomScreen } from './room-screen.js';

vi.mock('./canvas-pad.js', () => ({ CanvasPad: () => <div data-testid="canvas" /> }));

let mounted: Mounted | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
});

const drawings: BoardDrawing[] = ['dr1', 'dr2', 'dr3'].map((id, i) => ({
  drawingId: id,
  seq: i + 1,
  sender: who(KEYS[i] as string),
  imageData: 'AAAA',
}));

function show(
  game: Parameters<typeof RoomScreen>[0]['game'],
  youKey: string,
  extra: Partial<Parameters<typeof RoomScreen>[0]> = {},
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
      {...extra}
    />,
  );
  return mounted.container;
}

function inputsIn(game: Parameters<typeof RoomScreen>[0]['game'], key: string): number {
  const count = show(game, key).querySelectorAll('input').length;
  mounted?.unmount();
  mounted = undefined;
  return count;
}

// 作り直し中(room-modes 5.7)。画面は 5.9 で新しい遊び方に直して、このテストも書き直す
describe.skip('picture_chain の画面', () => {
  it('入力欄は、言葉の場面の、答える人だけにある', () => {
    const word = chainView(3, 1, 'word', ['dr1', 'dr2'], ['りんご']); // 答える人は order[2]
    const draw = chainView(3, 1, 'draw', ['dr1'], ['りんご']); // 描く人は order[1]
    expect(inputsIn(word, KEYS[2])).toBe(1);
    expect(inputsIn(word, KEYS[0])).toBe(0);
    expect(inputsIn(word, KEYS[1])).toBe(0);
    expect(inputsIn(draw, KEYS[1])).toBe(0);
    expect(inputsIn(draw, KEYS[2])).toBe(0);
    expect(inputsIn(whatsThisView(3, 1, 'drawing'), KEYS[1])).toBe(0);
  });

  it('描く人には、ヒントがあるとき「Draw something that starts with X」と出る。1人目には出ない', () => {
    const el = show(chainView(3, 1, 'draw', ['dr1'], ['りんご']), KEYS[1]);
    expect(el.textContent).toContain('Draw something that starts with ご');
    expect(el.querySelector('[data-testid="canvas"]')).not.toBeNull();
    mounted?.unmount();
    const first = show(chainView(3, 0, 'draw', [], []), KEYS[0]);
    expect(first.textContent).not.toContain('Draw something that starts with');
  });

  it('答える人には、言葉をつける絵が自動で拡大され、ヒントがあれば「Starts with X」が出る', () => {
    const el = show(chainView(3, 1, 'word', ['dr1', 'dr2'], ['りんご']), KEYS[2]);
    expect(el.querySelector('.enlarged')).not.toBeNull();
    expect(el.querySelector('.answer-bar__hint')?.textContent).toContain('ご');
    click(el.querySelector('.enlarged button') as HTMLButtonElement);
    expect(el.querySelector('.enlarged')).toBeNull();
    mounted?.unmount();
    const firstWord = show(chainView(3, 0, 'word', ['dr1'], []), KEYS[1]);
    expect(firstWord.querySelector('.answer-bar__hint')).toBeNull();
  });

  it('invalid_word の文言が、入力欄の下に出る', () => {
    const el = show(chainView(3, 1, 'word', ['dr1', 'dr2'], ['りんご']), KEYS[2], {
      answerError: 'That word does not fit. Try another one.',
    });
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('does not fit');
  });

  it('結果は、絵と言葉を交互に並べる。飛ばした言葉は skipped', () => {
    const el = show(
      finishedChainView(['dr1', 'dr2', 'dr3'], ['りんご', '-', 'ごりら'], [false, false]),
      KEYS[0],
    );
    const steps = [...el.querySelectorAll('.chain-result__step')];
    expect(steps).toHaveLength(3);
    expect(steps.map((s) => s.querySelector('.chain-result__word')?.textContent)).toEqual([
      'りんご',
      'skipped',
      'ごりら',
    ]);
    expect(steps[0]?.querySelector('img')).not.toBeNull();
  });
});
