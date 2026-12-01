import type { RoomMode } from '@doodle-nearby/core';
import { LABELS } from '../labels.js';

type Props = {
  mode: RoomMode | null; // null = モードのない古い部屋。何も出さない
};

/** 上の画面のヘッダーの下に出す、モードの強調表示(色つきタイルと大きな名前、一行の説明) */
export function ModeBanner({ mode }: Props) {
  if (mode === null) return null;
  const { icon, name, rule } = LABELS.modes[mode];
  return (
    <div className={`mode-banner mode-banner--${mode}`} role="note">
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
