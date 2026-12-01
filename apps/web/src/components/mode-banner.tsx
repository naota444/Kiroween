import type { RoomMode } from '@doodle-nearby/core';
import { LABELS } from '../labels.js';

type Props = {
  mode: RoomMode | null; // null = モードのない古い部屋。何も出さない
};

/** 上の画面のヘッダーの下に出す、モード名と一行の説明 */
export function ModeBanner({ mode }: Props) {
  if (mode === null) return null;
  const { name, rule } = LABELS.modes[mode];
  return (
    <div className="mode-banner" role="note">
      <span className="mode-banner__name">{name}</span>
      <span className="mode-banner__rule">{rule}</span>
    </div>
  );
}
