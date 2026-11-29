import { afterEach, describe, expect, it, vi } from 'vitest';
import { createInlineSchedule, settleAll } from './inline-schedule.js';

afterEach(() => {
  vi.useRealTimers();
});

describe('createInlineSchedule', () => {
  it('puts the wait in pending, and runs the work when it is awaited', async () => {
    vi.useFakeTimers();
    const { scheduleDelay, pending } = createInlineSchedule();
    const work = vi.fn();
    scheduleDelay(work, 3000);
    expect(pending).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(2999);
    expect(work).not.toHaveBeenCalled();
    const settled = settleAll(pending);
    await vi.advanceTimersByTimeAsync(1);
    await settled;
    expect(work).toHaveBeenCalledTimes(1);
  });

  it('uses the given sleep with the requested delay', async () => {
    const sleep = vi.fn(async () => undefined);
    const { scheduleDelay, pending } = createInlineSchedule({ sleep });
    const work = vi.fn();
    scheduleDelay(work, 1234);
    await settleAll(pending);
    expect(sleep).toHaveBeenCalledWith(1234);
    expect(work).toHaveBeenCalledTimes(1);
  });

  it('shares the pending array it is given (the handler waits once for everything)', async () => {
    const shared: Promise<unknown>[] = [Promise.resolve()];
    const { scheduleDelay, pending } = createInlineSchedule({
      pending: shared,
      sleep: async () => undefined,
    });
    expect(pending).toBe(shared);
    scheduleDelay(() => undefined, 1);
    expect(shared).toHaveLength(2);
  });

  it('does not reject when the work fails, and does not leave an unhandled rejection', async () => {
    const { scheduleDelay, pending } = createInlineSchedule({ sleep: async () => undefined });
    scheduleDelay(() => {
      throw new Error('boom');
    }, 1);
    scheduleDelay(async () => {
      throw new Error('async boom');
    }, 1);
    await expect(Promise.all(pending)).resolves.toEqual([undefined, undefined]);
  });
});

describe('settleAll', () => {
  it('resolves at once when nothing is pending', async () => {
    await expect(settleAll([])).resolves.toBeUndefined();
  });

  it('also waits for work that is added while it waits', async () => {
    const order: string[] = [];
    const pending: Promise<unknown>[] = [];
    // 本物の待ち。2つ目は、1つ目が終わったあとにまだ待っている長さにする
    const { scheduleDelay } = createInlineSchedule({ pending });
    scheduleDelay(() => {
      order.push('first');
      // 最初の処理の中で、さらに処理が積まれる(ボットの絵の送信が、配布の送信を積むのと同じ)
      scheduleDelay(() => {
        order.push('second');
      }, 40);
    }, 1);
    await settleAll(pending);
    expect(order).toEqual(['first', 'second']);
  });
  it('waits for rejected and fulfilled promises alike', async () => {
    const pending: Promise<unknown>[] = [Promise.reject(new Error('x')), Promise.resolve(1)];
    await expect(settleAll(pending)).resolves.toBeUndefined();
  });
});
