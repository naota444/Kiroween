import type { GameView } from '@doodle-nearby/core';
import { formatCountdown, isCountdownWarning, secondsLeft } from '../game/countdown.js';
import { useNow } from '../game/use-now.js';
import { LABELS } from '../labels.js';

type Props = {
  game: GameView | null;
  /** テスト用: 現在時刻を固定する。省略すると、500 ms ごとに読み直す */
  now?: number;
};

/**
 * playing の場面の締め切り(skipAvailableAt)までの残り時間(m:ss)。全員に同じものを出す(プレイテスト 4、判断 45)。
 * 締め切りがないとき(lobby、finished)は何も出さない。読み上げは毎秒しない(aria-live なし)
 */
export function Countdown({ game, now }: Props) {
  const current = useNow(now, 500);
  if (game === null || game.phase !== 'playing' || game.skipAvailableAt === null) return null;
  const seconds = secondsLeft(game.skipAvailableAt, current);
  const text = formatCountdown(seconds);
  const warn = isCountdownWarning(seconds);
  return (
    <span
      className={`countdown${warn ? ' countdown--warn' : ''}`}
      aria-label={`${LABELS.timeLeft} ${text}`}
    >
      {text}
    </span>
  );
}
