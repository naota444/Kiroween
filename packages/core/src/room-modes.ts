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
export const SKIP_AFTER_MS = 60_000; // プレイテスト 4 で 45 秒から変えた
export const PANEL_LABELS = ['Beginning', 'Middle', 'Twist', 'Ending'] as const;

/** Start に必要な人の参加者数。ボットは数えない。MODE_MIN_HUMANS の最小値と同じ */
export const MIN_HUMANS = 2;
/**
 * モードごとに、Start で選べる人の参加者数の下限(プレイテスト 2)。
 * whats_this は 3(2人では答える人が1人しかおらず、当てる競争にならないため)。ほかは 2。
 * 下限は Start のときだけに使う(途中で人が減っても、ゲームは続ける)
 */
export const MODE_MIN_HUMANS: Readonly<Record<RoomMode, number>> = {
  theme_contest: 2,
  picture_chain: 2,
  whats_this: 3,
  story: 2,
  find_the_one: 2,
};
/** enabled のうち、人が humans 人のときに Start で選べるモード(順番は enabled のまま) */
export function eligibleModes(enabled: readonly RoomMode[], humans: number): RoomMode[] {
  return enabled.filter((mode) => MODE_MIN_HUMANS[mode] <= humans);
}

/**
 * Start で選ぶモード。モードを必ず1つ以上入れる。
 * プレイテスト 1 で find_the_one を外した(theme_contest との違いが分からなかったため)。
 * find_the_one は ROOM_MODES、パーサー、規則に残す(保存済みの古い部屋の状態を読めるように)
 */
export const ENABLED_MODES: readonly RoomMode[] = [
  'story',
  'theme_contest',
  'whats_this',
  'picture_chain',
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
