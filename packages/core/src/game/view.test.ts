import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { MAX_MESSAGE_BYTES, PARTICIPANT_COLORS, PARTICIPANT_ICONS } from '../messages.js';
import type { GameState as GameStateMessage } from '../messages.js';
import { parseServerMessage } from '../parser.js';
import { MAX_PARTICIPANTS } from '../messages.js';
import { PANEL_LABELS, SKIP_AFTER_MS } from '../room-modes.js';
import { identityFromKey, playerKey, type GameData, type PlayerKey } from './types.js';
import { toGameView } from './view.js';

const keys = (n: number): PlayerKey[] =>
  Array.from(
    { length: n },
    (_, i) =>
      `${PARTICIPANT_COLORS[i % PARTICIPANT_COLORS.length]}:${PARTICIPANT_ICONS[i % PARTICIPANT_ICONS.length]}`,
  );

const uuid = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;

function voting(n: number): GameData {
  const order = keys(n);
  return {
    phase: 'playing',
    version: 3,
    involved: order,
    stepStartedAt: 1_000,
    order,
    mode: 'theme_contest',
    step: 'voting',
    prompt: 'A cat',
    drawings: Object.fromEntries(order.map((k, i) => [k, uuid(i)])),
    votes: { [order[0] as string]: uuid(1), [order[1] as string]: uuid(2) },
  };
}

function whatsThis(step: 'drawing' | 'guessing' = 'guessing'): GameData {
  const order = keys(4);
  return {
    phase: 'playing',
    version: 5,
    involved: order,
    stepStartedAt: 2_000,
    order,
    mode: 'whats_this',
    round: 2,
    step,
    secretWord: 'ひみつのねこ',
    aliases: ['himitsunoneko', 'secretcat'],
    roundDrawingId: uuid(9),
    scores: { [order[0] as string]: 1, [order[1] as string]: 2 },
    reveal: { word: 'いぬ', winner: order[2] as string },
  };
}

function chain(n: number): GameData {
  const order = keys(n);
  return {
    phase: 'playing',
    version: 7,
    involved: order,
    stepStartedAt: 3_000,
    order,
    mode: 'picture_chain',
    cursor: n - 1,
    step: 'drawing',
    limit: n * 2,
    left: [],
    drawings: order.map((_, i) => (i < n - 1 ? uuid(i) : null)),
    drawers: order.map((_, i) => (i < n - 1 ? (order[i] as string) : null)),
    candidates: order.map((_, i) => (i < n - 1 ? ['secretcat'] : null)),
    readings: order.map((_, i) => (i < n - 1 ? 'secretcat' : null)),
    linkedFrom: order.map(() => null),
    intents: order.map(() => null),
    end: null,
  };
}

function story(n: number): GameData {
  const order = keys(n);
  return {
    phase: 'playing',
    version: 2,
    involved: order,
    stepStartedAt: 4_000,
    order,
    mode: 'story',
    prompt: 'A cat goes on an adventure',
    cursor: 1,
    turn: 1,
    left: [],
    panels: order.map((_, i) => (i === 0 ? uuid(0) : null)),
  };
}

const finished: GameData = {
  phase: 'finished',
  mode: 'whats_this',
  version: 9,
  involved: keys(4),
  result: {
    winners: [keys(4)[1] as string],
    scores: { [keys(4)[1] as string]: 3 },
    tally: null,
    panels: null,
    words: null,
    links: null,
  },
};

const lobby: GameData = { phase: 'lobby', version: 0, involved: [] };

describe('playerKey / identityFromKey', () => {
  it('往復する。未知の色・形式は null', () => {
    const identity = { color: 'blue', icon: 'owl' } as const;
    expect(identityFromKey(playerKey(identity))).toEqual(identity);
    expect(identityFromKey('x:owl')).toBeNull();
    expect(identityFromKey('blue:owl:extra')).toBeNull();
    expect(identityFromKey('blue')).toBeNull();
  });
});

describe('toGameView', () => {
  it('lobby は、モードがなく(null)、version だけで、空の項目を持つ', () => {
    const view = toGameView(lobby, 4);
    expect(view).toMatchObject({
      mode: null,
      humans: 4,
      phase: 'lobby',
      version: 0,
      order: [],
      actors: [],
      panels: [],
      skipAvailableAt: null,
      result: null,
    });
  });

  it('skipAvailableAt は stepStartedAt + SKIP_AFTER_MS', () => {
    expect(toGameView(story(4), 4).skipAvailableAt).toBe(4_000 + SKIP_AFTER_MS);
  });

  it('story: お題が prompt に入り、順番を繰り返すコマでは turn の人が actors になる。終わっても prompt が残る', () => {
    const order = keys(2);
    const playing: GameData = {
      phase: 'playing',
      version: 5,
      involved: order,
      stepStartedAt: 4_000,
      order,
      mode: 'story',
      prompt: 'A robot learns to cook',
      cursor: 2,
      turn: 0,
      left: [],
      panels: [uuid(0), uuid(1), null, null],
    };
    const view = toGameView(playing, 2);
    expect(view.prompt).toBe('A robot learns to cook');
    expect(view).toMatchObject({ round: 3, rounds: 4 });
    expect(view.actors).toEqual([identityFromKey(order[0] as string)]);
    expect(view.panels.map((p) => p.label)).toEqual(['Beginning', 'Middle', 'Twist', 'Ending']);
    const done: GameData = {
      phase: 'finished',
      mode: 'story',
      version: 9,
      involved: order,
      prompt: 'A robot learns to cook',
      result: {
        winners: [],
        scores: null,
        tally: null,
        panels: [uuid(0), null, null, null],
        words: null,
        links: null,
      },
    };
    expect(toGameView(done, 2).prompt).toBe('A robot learns to cook');
    expect(toGameView({ ...done, prompt: undefined }, 2).prompt).toBeNull();
  });

  it('story: 今のコマの人が actors で、段階の名前が付く', () => {
    const view = toGameView(story(5), 4);
    expect(view.step).toBe('turn');
    expect(view.actors).toEqual([identityFromKey(keys(5)[1] as string)]);
    expect(view.round).toBe(2);
    expect(view.rounds).toBe(5);
    expect(view.panels.map((p) => p.label)).toEqual([
      PANEL_LABELS[0],
      PANEL_LABELS[0],
      PANEL_LABELS[1],
      PANEL_LABELS[2],
      PANEL_LABELS[3],
    ]);
    expect(view.panels[1]?.drawingId).toBeNull();
  });

  it('Property 6: 投票中の votes は cast と needed だけ', () => {
    fc.assert(
      fc.property(fc.integer({ min: 2, max: MAX_PARTICIPANTS }), (n) => {
        const view = toGameView(voting(n), 4);
        expect(view.votes).toEqual({ cast: 2, needed: n });
        expect(Object.keys(view.votes ?? {}).sort()).toEqual(['cast', 'needed']);
        // 票の drawingId の対応は、どこにも出ない。まだ票を入れていない人が actors になる
        expect(view.actors).toHaveLength(n - 2);
      }),
    );
  });

  it('whats_this: 秘密の言葉と Alias は JSON のどこにも含まれない', () => {
    for (const state of [whatsThis(), whatsThis('drawing')]) {
      const json = JSON.stringify(toGameView(state, 4));
      expect(json).not.toContain('ひみつのねこ');
      expect(json).not.toContain('himitsunoneko');
      expect(json).not.toContain('secretcat');
      expect(json).not.toContain('secretWord');
      expect(json).not.toContain('aliases');
      expect(toGameView(state, 4).prompt).toBeNull();
    }
  });

  it('whats_this: reveal のとき答えと勝者が入る。出題者以外が actors', () => {
    const view = toGameView(whatsThis(), 4);
    expect(view.reveal).toEqual({ word: 'いぬ', winner: identityFromKey(keys(4)[2] as string) });
    expect(view.actors).toHaveLength(3);
    expect(view.actors).not.toContainEqual(identityFromKey(keys(4)[1] as string));
    expect(view.scores).toHaveLength(4);
  });

  it('connectionId と involved は JSON に含まれない', () => {
    const states = [lobby, voting(4), whatsThis(), chain(4), story(4), finished];
    for (const state of states) {
      const json = JSON.stringify(toGameView(state, 4));
      expect(json).not.toContain('connectionId');
      expect(json).not.toContain('involved');
    }
  });

  it('finished: result を載せ、点数を並べる', () => {
    const view = toGameView(finished, 4);
    expect(view.phase).toBe('finished');
    expect(view.result?.winners).toHaveLength(1);
    expect(view.scores).toEqual([{ identity: identityFromKey(keys(4)[1] as string), points: 3 }]);
    expect(view.step).toBeNull();
  });

  it('picture_chain: drawing の番の人は order[cursor % 人数]。候補と Reading は出ない(Property 28)', () => {
    const view = toGameView(chain(4), 4);
    expect(view.step).toBe('drawing');
    expect(view.actors).toEqual([identityFromKey(keys(4)[3] as string)]);
    expect(view.hint).toBeNull();
    expect(view.panels).toHaveLength(4);
    expect(view.panels.every((p) => p.word === null)).toBe(true);
    expect(view.rounds).toBe(8);
    expect(JSON.stringify(view)).not.toContain('secretcat');
  });
  it('picture_chain: reading の間は、番の人がいない', () => {
    const state = { ...chain(4), step: 'reading' } as GameData;
    expect(toGameView(state, 4).actors).toEqual([]);
  });
  it('humans は、渡した人の参加者数がそのまま入る(どの状態でも)', () => {
    for (const humans of [0, 1, 2, 8]) {
      for (const state of [lobby, story(4), voting(4), whatsThis(), chain(4), finished]) {
        expect(toGameView(state, humans).humans).toBe(humans);
      }
    }
  });

  it('playing と finished の View は、状態の mode を持つ', () => {
    expect(toGameView(story(4), 4).mode).toBe('story');
    expect(toGameView(voting(4), 4).mode).toBe('theme_contest');
    expect(toGameView(whatsThis(), 4).mode).toBe('whats_this');
    expect(toGameView(chain(4), 4).mode).toBe('picture_chain');
    expect(toGameView(finished, 4).mode).toBe('whats_this');
  });

  it('どの View も、parseServerMessage を通って同じ形で戻る', () => {
    const cases: GameData[] = [lobby, story(5), voting(5), whatsThis(), chain(5), finished];
    for (const state of cases) {
      const message: GameStateMessage = {
        type: 'game_state',
        roomId: 'r1',
        view: toGameView(state, 4),
      };
      expect(parseServerMessage(JSON.stringify(message))).toEqual({ ok: true, value: message });
    }
  });

  it('最大人数の picture_chain の game_state は MAX_MESSAGE_BYTES に収まる', () => {
    const message: GameStateMessage = {
      type: 'game_state',
      roomId: uuid(0),
      view: toGameView(chain(MAX_PARTICIPANTS), 4),
    };
    const bytes = new TextEncoder().encode(JSON.stringify(message)).length;
    expect(bytes).toBeLessThan(MAX_MESSAGE_BYTES);
  });
});
