import type { GameView } from '@doodle-nearby/core';
import type { Role } from './role.js';

/**
 * 上下の画面の高さの配分(room-modes 判断 48)。
 * normal: 上下が同じ高さ。voting: 投票と審査の場面(判断 28)。
 * waiting: 下の画面が status-panel だけの人(待つ人、Spectator)。下は帯の高さで、上は1つのスクロール。
 * finished: 結果の画面(判断 40)
 */
export type ScreenLayout = 'normal' | 'voting' | 'waiting' | 'finished';

export function screenLayout(game: GameView | null, role: Role): ScreenLayout {
  if (game === null || game.phase === 'lobby') return 'normal';
  if (game.phase === 'finished') return 'finished';
  if (game.step === 'voting' || game.step === 'judging') return 'voting';
  return role === 'waiting' || role === 'spectator' ? 'waiting' : 'normal';
}
