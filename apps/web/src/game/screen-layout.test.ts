import { GAME_STEPS, type GameView } from '@doodle-nearby/core';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { roleOf, type Role } from './role.js';
import { screenLayout } from './screen-layout.js';
import {
  KEYS,
  chainView,
  finishedStoryView,
  judgingView,
  lobbyView,
  storyView,
  votingView,
  who,
  whatsThisView,
} from './test-support.js';

const ROLES: readonly Role[] = [
  'none',
  'lobby',
  'finished',
  'drawer',
  'answerer',
  'voter',
  'waiting',
  'spectator',
];

describe('screenLayout(判断 48)', () => {
  it('game がない部屋と lobby は normal、finished は finished', () => {
    expect(screenLayout(null, 'none')).toBe('normal');
    expect(screenLayout(lobbyView(2), 'lobby')).toBe('normal');
    expect(screenLayout(finishedStoryView(['a', null]), 'finished')).toBe('finished');
  });

  it('投票と審査の場面は、役割によらず voting', () => {
    const voting = votingView(3);
    for (const key of KEYS) {
      expect(screenLayout(voting, roleOf(voting, who(key)))).toBe('voting');
    }
    expect(screenLayout(judgingView(), 'waiting')).toBe('voting');
  });

  it('whats_this: 描く場面は描く人だけ normal、推測の場面は描いた人が waiting で、答える人は normal', () => {
    const drawing = whatsThisView(3, 1, 'drawing');
    const guessing = whatsThisView(3, 1, 'guessing');
    const layouts = (view: GameView) =>
      KEYS.slice(0, 3).map((key) => [
        roleOf(view, who(key)),
        screenLayout(view, roleOf(view, who(key))),
      ]);
    for (const [role, layout] of [...layouts(drawing), ...layouts(guessing)]) {
      expect(layout).toBe(role === 'waiting' ? 'waiting' : 'normal');
    }
    expect(layouts(drawing).filter(([, layout]) => layout === 'waiting')).toHaveLength(2);
    expect(layouts(guessing).filter(([, layout]) => layout === 'waiting')).toHaveLength(1);
  });

  it('story: 描く人は normal、ほかの人と Spectator は waiting', () => {
    const view = storyView(3, 1);
    expect(screenLayout(view, roleOf(view, who(KEYS[1])))).toBe('normal');
    expect(screenLayout(view, roleOf(view, who(KEYS[0])))).toBe('waiting');
    expect(screenLayout(view, roleOf(view, who(KEYS[3])))).toBe('waiting'); // Spectator
  });

  it('picture_chain: 描く場面は描く人以外が waiting、AI が読んでいる場面は全員 waiting', () => {
    const drawing = chainView(3, 1, 'drawing', ['d1', null, null]);
    expect(screenLayout(drawing, roleOf(drawing, who(KEYS[1])))).toBe('normal');
    expect(screenLayout(drawing, roleOf(drawing, who(KEYS[0])))).toBe('waiting');
    const reading = chainView(3, 1, 'reading', ['d1', 'd2', null]);
    for (const key of KEYS.slice(0, 3)) {
      expect(screenLayout(reading, roleOf(reading, who(key)))).toBe('waiting');
    }
  });

  it('Property 36: playing では、waiting になるのは waiting と spectator の人だけで、投票と審査の場面ではならない', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...GAME_STEPS),
        fc.constantFrom(...ROLES),
        fc.constantFrom('story', 'whats_this', 'picture_chain', 'theme_contest'),
        (step, role, mode) => {
          const view = { ...storyView(3, 0), step, mode } as GameView;
          const layout = screenLayout(view, role);
          const listening = role === 'waiting' || role === 'spectator';
          const voting = step === 'voting' || step === 'judging';
          expect(layout === 'waiting').toBe(listening && !voting);
          expect(layout === 'voting').toBe(voting);
          if (role === 'drawer') expect(layout).toBe(voting ? 'voting' : 'normal');
        },
      ),
      { numRuns: 300 },
    );
  });
});
