import { identityFromKey, toGameView } from '@doodle-nearby/core';
import type { ChainResult, GameData, GameView, ParticipantIdentity } from '@doodle-nearby/core';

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
    prompt: 'A cat goes on an adventure',
    cursor,
    turn: cursor % n,
    left: [],
    panels: Array.from({ length: Math.max(n, 4) }, () => null),
  };
  return toGameView(state, n);
}

export function finishedStoryView(
  panels: (string | null)[],
  prompt = 'A cat goes on an adventure',
): GameView {
  return toGameView(
    {
      phase: 'finished',
      mode: 'story',
      prompt,
      version: 5,
      involved: [...KEYS].slice(0, panels.length),
      result: { winners: [], scores: null, tally: null, panels, words: null, links: null },
    },
    panels.length,
  );
}

/** theme_contest が投票の場面。drawings は、人 i 番目(0 から)が出した絵の drawingId(`d<i>`) */
export function votingView(n: number, voted: number[] = [], prompt = 'a cat'): GameView {
  const order = KEYS.slice(0, n) as unknown as string[];
  const drawings = Object.fromEntries(order.map((k, i) => [k, `d${i}`]));
  const votes = Object.fromEntries(voted.map((i) => [order[i] as string, `d${(i + 1) % n}`]));
  return toGameView(
    {
      phase: 'playing',
      version: 3,
      involved: order,
      stepStartedAt: 1_000,
      order,
      mode: 'theme_contest',
      step: 'voting',
      prompt,
      drawings,
      votes,
    },
    n,
  );
}

/** theme_contest が終わった。winners は人の番号、tally は drawingId ごとの票数 */
export function finishedVoteView(
  n: number,
  winners: number[],
  tally: Record<string, number>,
): GameView {
  return toGameView(
    {
      phase: 'finished',
      mode: 'theme_contest',
      version: 6,
      involved: [...KEYS].slice(0, n),
      result: {
        winners: winners.map((i) => KEYS[i] as string),
        scores: null,
        tally,
        panels: null,
        words: null,
        links: null,
      },
    },
    n,
  );
}

/** whats_this が playing。ラウンド round(1 から)の出題者は order[round-1]。step は drawing か guessing */
export function whatsThisView(
  n: number,
  round: number,
  step: 'drawing' | 'guessing',
  reveal: { word: string; winner: string | null } | null = null,
): GameView {
  const order = KEYS.slice(0, n) as unknown as string[];
  return toGameView(
    {
      phase: 'playing',
      version: 2,
      involved: order,
      stepStartedAt: 1_000,
      order,
      mode: 'whats_this',
      round,
      step,
      secretWord: 'cat',
      aliases: [],
      roundDrawingId: step === 'guessing' ? 'dr1' : null,
      scores: Object.fromEntries(order.map((k) => [k, 0])),
      reveal,
    },
    n,
  );
}

export function finishedWhatsThisView(scores: number[]): GameView {
  const order = KEYS.slice(0, scores.length) as unknown as string[];
  const map = Object.fromEntries(order.map((k, i) => [k, scores[i] as number]));
  const max = Math.max(0, ...scores);
  return toGameView(
    {
      phase: 'finished',
      mode: 'whats_this',
      version: 9,
      involved: order,
      result: {
        winners: max === 0 ? [] : order.filter((k) => map[k] === max),
        scores: map,
        tally: null,
        panels: null,
        words: null,
        links: null,
      },
    },
    scores.length,
  );
}

/**
 * picture_chain が playing。drawings は描かれた絵の drawingId、readings は AI の読み(GameView には出ない)。
 * step は drawing、reading、naming。drawing と reading の番の人は order[cursor % n]、naming は Turn の絵を描いた人
 */
export function chainView(
  n: number,
  cursor: number,
  step: 'drawing' | 'reading' | 'naming',
  drawings: (string | null)[],
  readings: string[] = [],
): GameView {
  const order = KEYS.slice(0, n) as unknown as string[];
  return toGameView(
    {
      phase: 'playing',
      version: 2,
      involved: order,
      stepStartedAt: 1_000,
      order,
      mode: 'picture_chain',
      cursor,
      step,
      limit: n * 2,
      left: [],
      drawings,
      drawers: drawings.map((d, i) => (d === null ? null : (order[i % n] as string))),
      candidates: drawings.map((_, i) =>
        readings[i] === undefined ? null : [readings[i] as string],
      ),
      readings: drawings.map((_, i) => readings[i] ?? null),
      linkedFrom: drawings.map(() => null),
      intents: drawings.map(() => null),
      end: step === 'naming' ? { reason: 'limit', turn: drawings.length - 1 } : null,
    },
    n,
  );
}

/** picture_chain が finished。結果(chain)をそのまま渡す */
export function finishedChainView(chain: ChainResult): GameView {
  return toGameView(
    {
      phase: 'finished',
      mode: 'picture_chain',
      version: 9,
      involved: [...KEYS].slice(0, Math.max(2, chain.turns.length)),
      result: {
        winners: [],
        scores: null,
        tally: null,
        panels: chain.turns.map((t) => t.drawingId),
        words: null,
        links: null,
        chain,
      },
    },
    chain.turns.length,
  );
}
/** theme_contest が審査の場面(n 人。互いに票が割れて、人 0 と人 1 の絵が同点) */
export function judgingView(n = 2, prompt = 'a cat'): GameView {
  const order = KEYS.slice(0, n) as unknown as string[];
  const drawings = Object.fromEntries(order.map((k, i) => [k, `d${i}`]));
  return toGameView(
    {
      phase: 'playing',
      version: 4,
      involved: order,
      stepStartedAt: 1_000,
      order,
      mode: 'theme_contest',
      step: 'judging',
      prompt,
      drawings,
      votes: { [order[0] as string]: 'd1', [order[1] as string]: 'd0' },
    },
    n,
  );
}

/** 審査のあと finished。winner は人の番号。reason が null なら、審査員が使えなかった(同点のまま) */
export function finishedJudgedView(n: number, winner: number, reason: string | null): GameView {
  const keys = KEYS.slice(0, n) as unknown as string[];
  const tally = { d0: 1, d1: 1 };
  return toGameView(
    {
      phase: 'finished',
      mode: 'theme_contest',
      version: 7,
      involved: keys,
      result: {
        winners:
          reason === null ? [keys[0] as string, keys[1] as string] : [keys[winner] as string],
        scores: null,
        tally,
        panels: null,
        words: null,
        links: null,
        judge: reason === null ? null : { winner: keys[winner] as string, reason },
      },
    },
    n,
  );
}

/** story が finished で、stay の人(キー)が「もう1回」を選んでいる。n は部屋にいる人の数 */
export function finishedStayView(n: number, stay: string[], version = 9): GameView {
  const involved = [...KEYS].slice(0, n);
  return toGameView(
    {
      phase: 'finished',
      mode: 'story',
      version,
      involved,
      prompt: 'The Three Little Pigs',
      result: {
        winners: [],
        scores: null,
        tally: null,
        panels: ['d1', 'd2', 'd3', 'd4'],
        words: null,
        links: null,
      },
      stay,
    },
    n,
  );
}
