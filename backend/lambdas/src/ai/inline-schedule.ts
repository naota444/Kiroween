/**
 * Lambda 用の scheduleDelay。
 * Lambda は応答を返すと実行が止まるので、「あとで実行」を待ちの Promise にして pending に積み、
 * ハンドラーが応答を返す前に settleAll(pending) で待つ。
 */
export type InlineSchedule = {
  scheduleDelay: (fn: () => void | Promise<void>, ms: number) => void;
  /** 待っている処理。ハンドラーが持つ pending(送信の完了待ち)と同じ配列を渡すと、まとめて待てる */
  pending: Promise<unknown>[];
};

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

export function createInlineSchedule(
  options: { pending?: Promise<unknown>[]; sleep?: (ms: number) => Promise<void> } = {},
): InlineSchedule {
  const pending = options.pending ?? [];
  const sleep = options.sleep ?? defaultSleep;
  return {
    pending,
    scheduleDelay(fn, ms) {
      // 失敗は握りつぶす(BotService の処理は例外を投げないが、未処理の拒否で Lambda を落とさない)
      pending.push(
        sleep(ms)
          .then(fn)
          .catch(() => undefined),
      );
    },
  };
}

/** pending をすべて待つ。待っている間に増えた処理(ボットの絵の送信など)も待つ */
export async function settleAll(pending: Promise<unknown>[]): Promise<void> {
  let handled = 0;
  while (handled < pending.length) {
    const batch = pending.slice(handled);
    handled = pending.length;
    await Promise.allSettled(batch);
  }
}
