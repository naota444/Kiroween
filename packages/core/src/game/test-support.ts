import { ROOM_MODES } from '../room-modes.js';
import type { GameContext, GameData, PlayerKey } from './types.js';

/** テスト用の参加者のキー(最大 8 人) */
export const PLAYER_KEYS: readonly PlayerKey[] = [
  'red:cat',
  'blue:dog',
  'green:fox',
  'yellow:owl',
  'purple:bear',
  'orange:panda',
  'pink:rabbit',
  'gray:koala',
];

export const keys = (n: number): PlayerKey[] => PLAYER_KEYS.slice(0, n);

export const LOBBY: GameData = { phase: 'lobby', version: 0, involved: [] };

/** 時計と乱数を固定した GameContext。enabledModes の既定は ['story'](段階2) */
export function makeCtx(overrides: Partial<GameContext> = {}): GameContext {
  return { now: 1_000, random: () => 0.5, enabledModes: ['story'], ...overrides };
}

export const ALL_MODES = ROOM_MODES;

/** 最初の呼び出しだけ first、あとは rest を返す乱数(最初の1回が、モードを選ぶ) */
export function randomStartingWith(first: number, rest = 0.5): () => number {
  let called = false;
  return () => {
    if (called) return rest;
    called = true;
    return first;
  };
}

/** story の playing の状態で、今のコマを描く人 */
export function storyActor(state: GameData): PlayerKey {
  if (state.phase !== 'playing' || state.mode !== 'story') throw new Error('not a story game');
  return state.order[state.cursor] as PlayerKey;
}
