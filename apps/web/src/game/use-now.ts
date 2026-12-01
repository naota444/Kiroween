import { useEffect, useState } from 'react';

/**
 * 現在時刻(epoch ミリ秒)。intervalMs ごとに Date.now() を読み直す。
 * fixed を渡すと、その値に固定する(テスト用。時計を動かさない)
 */
export function useNow(fixed: number | undefined, intervalMs = 1000): number {
  const [now, setNow] = useState(() => fixed ?? Date.now());
  useEffect(() => {
    if (fixed !== undefined) {
      setNow(fixed);
      return undefined;
    }
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [fixed, intervalMs]);
  return now;
}
