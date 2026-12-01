import type { GameView } from '@doodle-nearby/core';
import { LABELS } from '../labels.js';

type Props = {
  game: GameView | null; // null = game がない古い部屋。何も出さない
};

/**
 * 上の画面のヘッダーの下に出す帯。
 * lobby の間は、モードがまだ決まっていないことを出す。playing と finished では、モードの名前と一行の説明
 */
export function ModeBanner({ game }: Props) {
  if (game === null) return null;
  if (game.mode === null) {
    return (
      <div className="mode-banner mode-banner--lobby" role="note">
        <span className="mode-banner__tile" aria-hidden="true">
          {'\u{1F3B2}'}
        </span>
        <span className="mode-banner__text">
          <span className="mode-banner__rule">{LABELS.lobbyBanner}</span>
        </span>
      </div>
    );
  }
  const { icon, name, rule } = LABELS.modes[game.mode];
  return (
    <div className={`mode-banner mode-banner--${game.mode}`} role="note">
      <span className="mode-banner__tile" aria-hidden="true">
        {icon}
      </span>
      <span className="mode-banner__text">
        <span className="mode-banner__label" aria-hidden="true">
          MODE
        </span>
        <span className="mode-banner__name">{name}</span>
        <span className="mode-banner__rule">{rule}</span>
      </span>
    </div>
  );
}
