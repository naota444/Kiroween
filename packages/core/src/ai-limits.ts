/** AI を呼ぶ間隔の下限(部屋ごと)。ミリ秒 */
export const AI_CALL_WINDOW_MS = 20_000;
/** 1 日あたりの AI 呼び出し回数の既定の上限 */
export const AI_DAILY_CAP_DEFAULT = 2_000;
/** 設定で指定できる上限の最大値 */
export const AI_DAILY_CAP_MAX = 100_000;

/** 環境変数の値から 1 日の上限を決める。0〜AI_DAILY_CAP_MAX の整数(10進の数字のみ)以外は既定値 */
export function parseAiDailyCap(raw: string | undefined): number {
  if (raw === undefined || !/^\d+$/.test(raw)) return AI_DAILY_CAP_DEFAULT;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value > AI_DAILY_CAP_MAX) return AI_DAILY_CAP_DEFAULT;
  return value;
}

/** UTC の日付キー(YYYY-MM-DD) */
export function utcDayKey(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}
