/** 残りがこの秒数以下になったら、目立つ色にする(点滅はしない。プレイテスト 4、判断 45) */
export const COUNTDOWN_WARN_SECONDS = 10;

/** 締め切り(skipAvailableAt)までの残りの秒。切り上げ、0 より小さくしない */
export function secondsLeft(skipAvailableAt: number, nowMs: number): number {
  return Math.max(0, Math.ceil((skipAvailableAt - nowMs) / 1000));
}

/** 秒を m:ss にする(例: 42 → 0:42、60 → 1:00) */
export function formatCountdown(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** 残りが少ない(10 秒以下)か */
export function isCountdownWarning(seconds: number): boolean {
  return seconds <= COUNTDOWN_WARN_SECONDS;
}
