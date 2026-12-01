import { identityFromKey, toGameView } from '@doodle-nearby/core';
import type { GameData, GameView, ParticipantIdentity } from '@doodle-nearby/core';

export const KEYS = ['red:cat', 'blue:dog', 'green:fox', 'yellow:owl'] as const;

export function who(key: string): ParticipantIdentity {
  const identity = identityFromKey(key);
  if (identity === null) throw new Error(`bad key ${key}`);
  return identity;
}

export const lobbyView = (humans: number): GameView =>
  toGameView({ phase: 'lobby', version: 0, involved: [] }, humans);

/** story が playing。order は KEYS の先頭 n 人で、cursor 番目のコマの人が描く */
export function storyView(n: number, cursor: number, stepStartedAt = 1_000): GameView {
  const order = KEYS.slice(0, n) as unknown as string[];
  const state: GameData = {
    phase: 'playing',
    version: 1,
    involved: order,
    stepStartedAt,
    order,
    mode: 'story',
    cursor,
    panels: order.map(() => null),
  };
  return toGameView(state, n);
}

export function finishedStoryView(panels: (string | null)[]): GameView {
  return toGameView(
    {
      phase: 'finished',
      mode: 'story',
      version: 5,
      involved: [...KEYS].slice(0, panels.length),
      result: { winners: [], scores: null, tally: null, panels, words: null },
    },
    panels.length,
  );
}
