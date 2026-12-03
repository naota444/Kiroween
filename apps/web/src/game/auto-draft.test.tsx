import type { ClientMessage, GameView, ParticipantIdentity } from '@doodle-nearby/core';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, type Mounted } from '../components/dom-test-utils.js';
import { GamePanel } from '../components/game-panel.js';
import { INITIAL_STATE, reducer, type AppAction, type AppState } from '../state/app-state.js';
import { AUTO_DRAFT_LEAD_MS, draftDelay, sendDecision, useAutoDraft } from './auto-draft.js';
import { AUTO_SKIP_MARGIN_MS } from './auto-skip.js';
import { roleOf } from './role.js';
import { KEYS, storyView, votingView, who, whatsThisView } from './test-support.js';

// プレイテスト 4: 時間切れの少し前に、描きかけの絵を送る(判断 44、Property 34)

// CanvasPad は、渡された draftAt と draftKey を記録する偽物にする(jsdom には canvas の描画がない)
const padProps: { draftAt: number | null | undefined; draftKey: number | undefined }[] = [];
vi.mock('../components/canvas-pad.js', () => ({
  CanvasPad: (props: { draftAt?: number | null; draftKey?: number }) => {
    padProps.push({ draftAt: props.draftAt, draftKey: props.draftKey });
    return <div data-testid="canvas" />;
  },
}));

let mounted: Mounted | undefined;
beforeEach(() => {
  vi.useFakeTimers();
  padProps.length = 0;
});
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.useRealTimers();
});

const advance = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });

function Probe(props: { draftAt: number | null; draftKey: number; send: () => void }) {
  useAutoDraft(props);
  return null;
}

describe('draftDelay と sendDecision', () => {
  it('締め切りの 2 秒前まで待つ。過ぎていれば 0', () => {
    expect(AUTO_DRAFT_LEAD_MS).toBe(2_000);
    expect(draftDelay(61_000, 1_000)).toBe(58_000);
    expect(draftDelay(61_000, 59_000)).toBe(0);
    expect(draftDelay(61_000, 70_000)).toBe(0);
  });
  it('自動のときは、空でも大きすぎても何も出さない。手で送るときは今までどおり', () => {
    const ok = { ok: true, imageData: 'AAAA', width: 1, height: 1 } as const;
    expect(sendDecision(ok, true)).toEqual({ send: true, imageData: 'AAAA' });
    expect(sendDecision({ ok: false, reason: 'blank' }, true)).toEqual({
      send: false,
      error: null,
    });
    expect(sendDecision({ ok: false, reason: 'too_large' }, true)).toEqual({
      send: false,
      error: null,
    });
    expect(sendDecision({ ok: false, reason: 'blank' }, false)).toEqual({
      send: false,
      error: 'blank',
    });
  });
});

describe('useAutoDraft(Property 34)', () => {
  it('締め切りの 2 秒前に1回だけ送る', () => {
    vi.setSystemTime(10_000);
    const send = vi.fn();
    mounted = mount(<Probe draftAt={70_000} draftKey={3} send={send} />);
    advance(57_999);
    expect(send).not.toHaveBeenCalled();
    advance(1);
    expect(send).toHaveBeenCalledTimes(1);
    advance(60_000);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('場面が進んだら(draftKey が変わったら)、前の予約を取り消す', () => {
    vi.setSystemTime(10_000);
    const send = vi.fn();
    mounted = mount(<Probe draftAt={70_000} draftKey={3} send={send} />);
    advance(30_000);
    mounted.render(<Probe draftAt={null} draftKey={4} send={send} />);
    advance(60_000);
    expect(send).not.toHaveBeenCalled();
  });

  it('締め切りがなければ送らない。予約のあとに消えたら(部品がなくなったら)送らない', () => {
    vi.setSystemTime(10_000);
    const send = vi.fn();
    mounted = mount(<Probe draftAt={null} draftKey={1} send={send} />);
    advance(200_000);
    expect(send).not.toHaveBeenCalled();
    mounted.render(<Probe draftAt={70_000} draftKey={2} send={send} />);
    mounted.unmount();
    mounted = undefined;
    advance(200_000);
    expect(send).not.toHaveBeenCalled();
  });

  it('ほかの人の自動スキップ(締め切りの 1 秒後以降)より、少なくとも 3 秒早い', () => {
    expect(AUTO_DRAFT_LEAD_MS + AUTO_SKIP_MARGIN_MS).toBeGreaterThanOrEqual(3_000);
  });
});

describe('GamePanel: 描きかけの絵の予約は、描く番の人だけ', () => {
  function panel(game: GameView, key: string) {
    const you: ParticipantIdentity = who(key);
    padProps.length = 0;
    const m = mount(
      <GamePanel
        game={game}
        role={roleOf(game, you)}
        roomId="r1"
        you={you}
        sendStatus="idle"
        onAction={vi.fn<(a: AppAction) => void>()}
        onSendMessage={vi.fn<(m: ClientMessage) => void>()}
      />,
    );
    const last = padProps.at(-1);
    m.unmount();
    return last;
  }

  it('story の描く番の人には締め切りと version を渡し、ほかの人(待つ人、観戦の人)には渡さない', () => {
    const view = storyView(3, 1, 10_000);
    expect(panel(view, KEYS[1])).toEqual({ draftAt: view.skipAvailableAt, draftKey: view.version });
    expect(panel(view, KEYS[0])).toBeUndefined(); // 待つ人にはキャンバスがない
    expect(panel(view, KEYS[3])).toBeUndefined(); // 観戦の人
  });

  it('whats_this の出題者には渡す。theme_contest の投票の場面では、キャンバスがない', () => {
    const drawing = whatsThisView(3, 1, 'drawing');
    const drawer = KEYS.find((k) => roleOf(drawing, who(k)) === 'drawer') as string;
    expect(panel(drawing, drawer)?.draftAt).toBe(drawing.skipAvailableAt);
    expect(panel(votingView(3), KEYS[0])).toBeUndefined();
  });

  it('theme_contest の描く場面では、まだ出していない人それぞれに渡し、出した人には渡さない', () => {
    const base = votingView(3);
    // KEYS[0] は出した。KEYS[1] と KEYS[2] は、まだ(actors にいる)
    const drawing: GameView = {
      ...base,
      step: 'drawing',
      votes: null,
      actors: [who(KEYS[1]), who(KEYS[2])],
      skipAvailableAt: 70_000,
    };
    expect(panel(drawing, KEYS[1])?.draftAt).toBe(70_000);
    expect(panel(drawing, KEYS[2])?.draftAt).toBe(70_000);
    expect(panel(drawing, KEYS[0])).toBeUndefined();
  });
});

describe('自動で送った絵の失敗は、何も出さない(app-state)', () => {
  const sending = (auto: boolean): AppState =>
    reducer(INITIAL_STATE, auto ? { type: 'send_started', auto: true } : { type: 'send_started' });

  it('断られたら idle に戻り、入口のエラーも出さない', () => {
    const s = reducer(sending(true), {
      type: 'server_message',
      message: { type: 'error', code: 'wrong_phase', message: 'x' },
    });
    expect(s.send).toEqual({ status: 'idle' });
    expect(s.entry.error).toBeNull();
  });

  it('待ちが切れても idle に戻る。手で送った絵は、今までどおり failed', () => {
    expect(reducer(sending(true), { type: 'send_timeout' }).send.status).toBe('idle');
    expect(reducer(sending(false), { type: 'send_timeout' }).send.status).toBe('failed');
    const manual = reducer(sending(false), {
      type: 'server_message',
      message: { type: 'error', code: 'wrong_phase', message: 'x' },
    });
    expect(manual.send.status).toBe('failed');
  });
});
