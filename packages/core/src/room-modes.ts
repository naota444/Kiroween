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

/** 各モードの、遊ぶために必要な人の参加者数。ボットは数えない */
export const MIN_HUMANS: Readonly<Record<RoomMode, number>> = {
  theme_contest: 1,
  picture_chain: 1,
  whats_this: 2, // ボットは答えを送らないため
  story: 1,
  find_the_one: 1,
};

/**
 * 規則が実装済みのモード。段階の途中だけ使う(規則のないモードを Start で選ばないため)。
 * 段階5のあとは ROOM_MODES と同じになる。MIN_HUMANS が 1 のモードを必ず1つ以上入れる
 */
export const ENABLED_MODES: readonly RoomMode[] = ['story'];

/**
 * 人が humans 人のときに遊べるモード(ROOM_MODES の順)。
 * MIN_HUMANS <= humans で、enabled に入っているもの。humans が 1 未満のときは 1 として扱う
 */
export function playableModes(
  humans: number,
  enabled: readonly RoomMode[] = ENABLED_MODES,
): readonly RoomMode[] {
  const count = Number.isFinite(humans) ? Math.max(1, Math.floor(humans)) : 1;
  return ROOM_MODES.filter((mode) => enabled.includes(mode) && MIN_HUMANS[mode] <= count);
}

/**
 * random() は 0 以上 1 未満。playableModes(humans, enabled) から等確率で1つ選ぶ。
 * 範囲外の値は端に収める。選ぶ対象が空なら、MIN_HUMANS が 1 のモードがない enabled なので例外にする
 */
export function pickRoomMode(
  random: () => number,
  humans: number,
  enabled: readonly RoomMode[] = ENABLED_MODES,
): RoomMode {
  const candidates = playableModes(humans, enabled);
  const last = candidates.length - 1;
  if (last < 0) throw new Error('no playable room mode');
  const index = Math.floor(random() * candidates.length);
  return candidates[Math.min(Math.max(index, 0), last)] as RoomMode;
}
/** i 番目(0 から)のコマの段階の番号。floor(i * 4 / n)。範囲外の i は 0〜3 に収める */
export function panelLabelIndex(i: number, n: number): 0 | 1 | 2 | 3 {
  const raw = Math.floor((i * PANEL_LABELS.length) / n);
  const clamped = Math.min(Math.max(raw, 0), PANEL_LABELS.length - 1);
  return clamped as 0 | 1 | 2 | 3;
}
