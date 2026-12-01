/** 部屋モード(ミニゲームの種類)と、ゲーム全体で使う定数 */

export const ROOM_MODES = [
  'theme_contest',
  'picture_chain',
  'whats_this',
  'story',
  'find_the_one',
] as const;
export type RoomMode = (typeof ROOM_MODES)[number];

export const COMMENT_MAX_CHARS = 20; // コードポイント
export const COMMENT_INTERVAL_MS = 2_000;
export const SKIP_AFTER_MS = 45_000;
export const PANEL_LABELS = ['Beginning', 'Development', 'Twist', 'Ending'] as const;

/** Start に必要な人の参加者数。ボットは数えない。すべてのモードで同じ */
export const MIN_HUMANS = 2;

/**
 * 規則が実装済みのモード。段階の途中だけ使う(規則のないモードを Start で選ばないため)。
 * 段階5のあとは ROOM_MODES と同じになるが、絵しりとり(picture_chain)は遊び方を作り直すまで、
 * 一時的に外している(作り直したら戻して、ROOM_MODES と同じにする)。モードを必ず1つ以上入れる
 */
export const ENABLED_MODES: readonly RoomMode[] = [
  'story',
  'theme_contest',
  'find_the_one',
  'whats_this',
];

/**
 * random() は 0 以上 1 未満。enabled(既定は ENABLED_MODES)から等確率で1つ選ぶ。
 * 範囲外の値は端に収める。enabled が空なら例外にする
 */
export function pickRoomMode(
  random: () => number,
  enabled: readonly RoomMode[] = ENABLED_MODES,
): RoomMode {
  const last = enabled.length - 1;
  if (last < 0) throw new Error('no enabled room mode');
  const index = Math.floor(random() * enabled.length);
  return enabled[Math.min(Math.max(index, 0), last)] as RoomMode;
}
/**
 * i 番目(0 から)のコマの段階の番号。範囲外の i は 0〜3 に収める。
 * n が 4 以上は floor(i * 4 / n)。n = 3 は 0, 2, 3、n = 2 は 0, 3(最初が Beginning、最後が Ending)
 */
export function panelLabelIndex(i: number, n: number): 0 | 1 | 2 | 3 {
  const last = PANEL_LABELS.length - 1;
  const raw =
    n >= PANEL_LABELS.length
      ? Math.floor((i * PANEL_LABELS.length) / n)
      : n <= 1
        ? 0
        : Math.round((i * last) / (n - 1));
  return Math.min(Math.max(raw, 0), last) as 0 | 1 | 2 | 3;
}
