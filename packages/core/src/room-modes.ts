/** 部屋モード(ミニゲームの種類)と、ゲーム全体で使う定数 */

export const ROOM_MODES = [
  'theme_contest',
  'picture_chain',
  'whats_this',
  'story',
  'find_the_one',
] as const;
export type RoomMode = (typeof ROOM_MODES)[number];

export const MIN_PLAYERS = 4;
export const COMMENT_MAX_CHARS = 20; // コードポイント
export const COMMENT_INTERVAL_MS = 2_000;
export const SKIP_AFTER_MS = 45_000;
export const GAME_BOT_DELAY_MS = { min: 500, max: 1_200 } as const;
export const MAX_BOT_ACTIONS = 5;
export const PANEL_LABELS = ['Beginning', 'Development', 'Twist', 'Ending'] as const;

/** random() は 0 以上 1 未満。5つを等確率で選ぶ。範囲外の値は端に収める */
export function pickRoomMode(random: () => number): RoomMode {
  const index = Math.floor(random() * ROOM_MODES.length);
  const clamped = Math.min(Math.max(index, 0), ROOM_MODES.length - 1);
  return ROOM_MODES[clamped] as RoomMode;
}

/** i 番目(0 から)のコマの段階の番号。floor(i * 4 / n)。範囲外の i は 0〜3 に収める */
export function panelLabelIndex(i: number, n: number): 0 | 1 | 2 | 3 {
  const raw = Math.floor((i * PANEL_LABELS.length) / n);
  const clamped = Math.min(Math.max(raw, 0), PANEL_LABELS.length - 1);
  return clamped as 0 | 1 | 2 | 3;
}
