import type { ChainResult, ParticipantIdentity } from '@doodle-nearby/core';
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

type Game = Parameters<typeof RoomScreen>[0]['game'];
type Extra = Partial<Parameters<typeof RoomScreen>[0]>;

function element(game: Game, youKey: string, extra: Extra = {}) {
  const you: ParticipantIdentity = who(youKey);
  return (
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
    />
  );
}
function show(game: Game, youKey: string, extra: Extra = {}) {
  mounted = mount(element(game, youKey, extra));
  return mounted.container;
}
function inputsIn(game: Game, key: string): number {
  const count = show(game, key).querySelectorAll('input').length;
  mounted?.unmount();
  mounted = undefined;
  return count;
}

// 3人: drawing と reading の番の人は order[cursor % 3]。naming(Intent の入力)はプレイテスト 4 でやめた
describe('picture_chain の画面', () => {
  it('しりとりには、どの場面にも、誰にも入力欄がない(プレイテスト 4)', () => {
    const drawing = chainView(3, 1, 'drawing', ['dr1']);
    const reading = chainView(3, 1, 'reading', ['dr1', 'dr2']);
    for (const key of [KEYS[0], KEYS[1], KEYS[2]]) {
      expect(inputsIn(drawing, key)).toBe(0);
      expect(inputsIn(reading, key)).toBe(0);
    }
    expect(inputsIn(whatsThisView(3, 1, 'drawing'), KEYS[1])).toBe(0);
  });
  it('drawing: 番の人はキャンバスと「Turn n/m」。前の絵が自動で拡大される。1人目は拡大する絵がない', () => {
    const el = show(chainView(3, 1, 'drawing', ['dr1']), KEYS[1]);
    expect(el.querySelector('[data-testid="canvas"]')).not.toBeNull();
    expect(el.textContent).toContain('Turn 2/6');
    expect(el.querySelector('input')).toBeNull();
    expect(el.querySelector('.enlarged')).not.toBeNull();
    click(el.querySelector('.enlarged button') as HTMLButtonElement);
    expect(el.querySelector('.enlarged')).toBeNull();
    mounted?.unmount();
    const first = show(chainView(3, 0, 'drawing', []), KEYS[0]);
    expect(first.querySelector('.enlarged')).toBeNull();
    expect(first.querySelector('[data-testid="canvas"]')).not.toBeNull();
  });

  it('drawing: 前の Turn が飛ばされていたら、その前の絵を拡大する', () => {
    const el = show(chainView(3, 2, 'drawing', ['dr1', null]), KEYS[2]);
    expect(el.querySelector('.enlarged')).not.toBeNull();
  });

  it('drawing: ほかの人には、「<名札> is drawing…」だけ。入力欄も読みもない', () => {
    const el = show(chainView(3, 1, 'drawing', ['dr1'], ['applez']), KEYS[0]);
    const panel = el.querySelector('.status-panel') as HTMLElement;
    expect(panel.textContent).toContain('is drawing\u2026');
    expect(panel.querySelector('[role="img"]')).not.toBeNull();
    expect(el.querySelector('input')).toBeNull();
    expect(el.textContent).not.toContain('applez');
    expect(el.textContent).not.toContain('Waiting for');
  });

  it('reading: 全員に「The AI is looking at the drawing…」。キャンバスも入力欄もなく、読みは出ない', () => {
    const view = chainView(3, 1, 'reading', ['dr1', 'dr2'], ['applez', 'eaglez']);
    for (const key of [KEYS[0], KEYS[1], KEYS[2]]) {
      const el = show(view, key);
      expect(el.textContent).toContain('The AI is looking at the drawing\u2026');
      expect(el.querySelector('input')).toBeNull();
      expect(el.querySelector('[data-testid="canvas"]')).toBeNull();
      expect(el.textContent).not.toMatch(/applez|eaglez/);
      mounted?.unmount();
      mounted = undefined;
    }
  });

  const finished = (end: ChainResult['end'], unread = 0): ChainResult => ({
    turns: [
      {
        drawingId: 'dr1',
        drawer: KEYS[0],
        intent: 'a cat',
        reading: 'cat',
        linkedFrom: null,
        candidates: ['cat', 'kitty'],
        linked: null,
      },
      {
        drawingId: 'dr2',
        drawer: KEYS[1],
        intent: 'a dog',
        reading: 'dog',
        linkedFrom: null,
        candidates: ['dog'],
        linked: false,
      },
    ],
    end,
    unread,
  });

  it('結果: 要約(Turn の数と終わった理由)と、Turn のカード(AI の読み、✗)。Intent は出ない', () => {
    const el = show(finishedChainView(finished({ reason: 'broken', turn: 1 })), KEYS[0]);
    expect(el.querySelector('.result-layout__summary')?.textContent).toContain('2 turns');
    expect(el.querySelector('.result-layout__summary')?.textContent).toContain(
      "Turn 2 didn't link to the one before.",
    );
    const steps = [...el.querySelectorAll('.chain-result__step')];
    expect(steps).toHaveLength(2);
    expect(el.textContent).not.toContain('Meant:'); // サーバーは intent を常に null にする
    expect(steps[0]?.textContent).toContain('AI saw: cat (also: kitty)');
    expect(steps[1]?.textContent).toContain('AI saw: dog');
    expect(el.querySelectorAll('.chain-result__mark--no')).toHaveLength(1);
    expect(steps[0]?.querySelector('img')).not.toBeNull();
    expect(el.textContent).not.toContain('read some drawings');
  });

  it("結果: 読めなかった絵があれば、要約に「AI couldn't read some drawings」", () => {
    const el = show(finishedChainView(finished({ reason: 'limit', turn: 1 }, 1)), KEYS[0]);
    expect(el.querySelector('.result-layout__summary')?.textContent).toContain(
      "AI couldn't read some drawings",
    );
  });
});
