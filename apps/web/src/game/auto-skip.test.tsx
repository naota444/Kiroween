import type { ClientMessage, GameView, ParticipantIdentity } from '@doodle-nearby/core';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KEYS, chainView, judgingView, storyView, who, whatsThisView } from './test-support.js';
import { mount, type Mounted } from '../components/dom-test-utils.js';
import {
  AUTO_SKIP_MARGIN_MS,
  AUTO_SKIP_MAX_TRIES,
  AUTO_SKIP_RETRY_MS,
  AUTO_SKIP_STAGGER_MS,
  autoSkipDelay,
  useAutoSkip,
} from './auto-skip.js';

let mounted: Mounted | undefined;
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.useRealTimers();
});

function Probe(props: {
  game: GameView | null;
  you: ParticipantIdentity | null;
  send: (m: ClientMessage) => void;
}) {
  const { gaveUp } = useAutoSkip({ ...props, roomId: 'r1' });
  return <span data-testid="gave-up">{gaveUp ? 'yes' : 'no'}</span>;
}

const advance = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });
const gaveUp = (el: HTMLElement) => el.textContent === 'yes';

describe('autoSkipDelay', () => {
  it('skipAvailableAt に、余裕と、順番 × ずらしを足す。過ぎていれば 0', () => {
    expect(autoSkipDelay(10_000, 0, 10_000)).toBe(AUTO_SKIP_MARGIN_MS);
    expect(autoSkipDelay(10_000, 2, 10_000)).toBe(AUTO_SKIP_MARGIN_MS + 2 * AUTO_SKIP_STAGGER_MS);
    expect(autoSkipDelay(10_000, 1, 5_000)).toBe(
      5_000 + AUTO_SKIP_MARGIN_MS + AUTO_SKIP_STAGGER_MS,
    );
    expect(autoSkipDelay(10_000, 0, 99_000)).toBe(0);
  });
  it('値は決めたとおり(余裕 1 秒、ずらし 1.5 秒、再送 5 秒、最大 6 回)', () => {
    expect([
      AUTO_SKIP_MARGIN_MS,
      AUTO_SKIP_STAGGER_MS,
      AUTO_SKIP_RETRY_MS,
      AUTO_SKIP_MAX_TRIES,
    ]).toEqual([1_000, 1_500, 5_000, 6]);
  });
});

describe('useAutoSkip(Property 29: 画面側)', () => {
  // storyView(3, 0, 10_000): stepStartedAt 10_000 なので、skipAvailableAt は 55_000。order は KEYS の順
  const at = 10_000 + 45_000;

  it('時刻の前は送らない。時刻 + 余裕で、1番目の人が送る', () => {
    vi.setSystemTime(at - 2_000);
    const send = vi.fn();
    mounted = mount(<Probe game={storyView(3, 0, 10_000)} you={who(KEYS[0])} send={send} />);
    advance(2_999);
    expect(send).not.toHaveBeenCalled();
    advance(1);
    expect(send).toHaveBeenCalledWith({ type: 'game_skip', roomId: 'r1' });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('order の i 番目の人は、i × 1.5 秒だけ遅れて送る', () => {
    vi.setSystemTime(at);
    const sends = [0, 1, 2].map(() => vi.fn());
    const mounts = [0, 1, 2].map((i) =>
      mount(<Probe game={storyView(3, 0, 10_000)} you={who(KEYS[i] as string)} send={sends[i]!} />),
    );
    try {
      advance(AUTO_SKIP_MARGIN_MS);
      expect(sends.map((s) => s.mock.calls.length)).toEqual([1, 0, 0]);
      advance(AUTO_SKIP_STAGGER_MS);
      expect(sends.map((s) => s.mock.calls.length)).toEqual([1, 1, 0]);
      advance(AUTO_SKIP_STAGGER_MS);
      expect(sends.map((s) => s.mock.calls.length)).toEqual([1, 1, 1]);
    } finally {
      for (const m of mounts) m.unmount();
    }
  });

  it('新しい version が届いたら、予約を取り消して、新しい場面で予約し直す', () => {
    vi.setSystemTime(at - 500);
    const send = vi.fn();
    mounted = mount(<Probe game={storyView(3, 0, 10_000)} you={who(KEYS[1])} send={send} />);
    advance(1_000);
    // 先に誰かがスキップして、場面が進んだ(version と skipAvailableAt が新しくなる)
    const next = { ...storyView(3, 1, at), version: 2 };
    mounted.render(<Probe game={next} you={who(KEYS[1])} send={send} />);
    advance(AUTO_SKIP_MARGIN_MS + 2 * AUTO_SKIP_STAGGER_MS + 40_000);
    expect(send).not.toHaveBeenCalled();
    // 新しい場面の時刻(at + 45 秒)を過ぎると、送る
    vi.setSystemTime(at + 45_000);
    mounted.render(
      <Probe
        game={{ ...next, version: 3, skipAvailableAt: at + 45_000 }}
        you={who(KEYS[1])}
        send={send}
      />,
    );
    advance(AUTO_SKIP_MARGIN_MS + AUTO_SKIP_STAGGER_MS);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('送って 5 秒たっても version が変わらなければ、送り直す。6 回で止めて、あきらめる', () => {
    vi.setSystemTime(at);
    const send = vi.fn();
    mounted = mount(<Probe game={storyView(3, 0, 10_000)} you={who(KEYS[0])} send={send} />);
    const el = mounted.container;
    advance(AUTO_SKIP_MARGIN_MS);
    expect(send).toHaveBeenCalledTimes(1);
    expect(gaveUp(el)).toBe(false);
    for (let i = 2; i <= AUTO_SKIP_MAX_TRIES; i += 1) {
      advance(AUTO_SKIP_RETRY_MS - 1);
      expect(send).toHaveBeenCalledTimes(i - 1);
      advance(1);
      expect(send).toHaveBeenCalledTimes(i);
    }
    expect(gaveUp(el)).toBe(true);
    advance(AUTO_SKIP_RETRY_MS * 3);
    expect(send).toHaveBeenCalledTimes(AUTO_SKIP_MAX_TRIES);
  });

  it('画面の時計が早くても、時刻が過ぎてから、送り直しで届く(version が変わるまで続く)', () => {
    vi.setSystemTime(at - 20_000);
    const send = vi.fn();
    mounted = mount(<Probe game={storyView(3, 0, 10_000)} you={who(KEYS[0])} send={send} />);
    advance(21_000);
    expect(send).toHaveBeenCalledTimes(1);
    mounted.render(
      <Probe game={{ ...storyView(3, 1, at), version: 2 }} you={who(KEYS[0])} send={send} />,
    );
    advance(AUTO_SKIP_RETRY_MS * 2);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('観戦の人(order にいない)、lobby、finished、game なしでは送らない', () => {
    vi.setSystemTime(at + 100_000);
    const send = vi.fn();
    mounted = mount(<Probe game={storyView(2, 0, 10_000)} you={who(KEYS[3])} send={send} />);
    advance(100_000);
    mounted.render(<Probe game={null} you={who(KEYS[0])} send={send} />);
    advance(100_000);
    mounted.render(<Probe game={storyView(2, 0, 10_000)} you={null} send={send} />);
    advance(100_000);
    expect(send).not.toHaveBeenCalled();
  });

  it('描いて投票、whats_this、しりとりの reading と naming でも、同じように送る', () => {
    const views = [
      judgingView(2),
      whatsThisView(3, 1, 'drawing'),
      chainView(3, 1, 'reading', ['dr1', 'dr2']),
      chainView(3, 1, 'naming', ['dr1', 'dr2', 'dr3']),
    ];
    for (const view of views) {
      expect(view.skipAvailableAt).not.toBeNull();
      vi.setSystemTime((view.skipAvailableAt ?? 0) + 1);
      const send = vi.fn();
      const m = mount(<Probe game={view} you={who(KEYS[0])} send={send} />);
      advance(AUTO_SKIP_MARGIN_MS);
      expect(send, `${view.mode}:${view.step}`).toHaveBeenCalledTimes(1);
      m.unmount();
    }
  });
});
