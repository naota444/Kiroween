import { renderToString } from 'react-dom/server';
import { ROOM_MODES, toGameView } from '@doodle-nearby/core';
import { describe, expect, it } from 'vitest';
import { lobbyView } from '../game/test-support.js';
import { LABELS } from '../labels.js';
import { ModeBanner } from './mode-banner.js';

const playing = (mode: (typeof ROOM_MODES)[number]) =>
  toGameView(
    {
      phase: 'finished',
      mode,
      version: 3,
      involved: [],
      result: { winners: [], scores: null, tally: null, panels: null, words: null, links: null },
    },
    2,
  );

describe('ModeBanner', () => {
  it.each(ROOM_MODES)('%s: shows the mode name and a one-line rule', (mode) => {
    const html = renderToString(<ModeBanner game={playing(mode)} />);
    const { icon, name, rule } = LABELS.modes[mode];
    expect(html).toContain(icon);
    expect(html).toContain(`mode-banner--${mode}`);
    expect(html).toContain(name.replace("'", '&#x27;'));
    // HTML では、引用符が文字参照になる
    expect(html).toContain(
      rule.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll("'", '&#x27;'),
    );
    expect(html).toContain('role="note"');
  });

  it('lobby: shows that the game is chosen at Start, and no mode name', () => {
    const html = renderToString(<ModeBanner game={lobbyView(2)} />);
    expect(html).toContain('The game is chosen when someone presses Start.');
    expect(html).toContain('mode-banner--lobby');
    for (const mode of ROOM_MODES) {
      expect(html).not.toContain(LABELS.modes[mode].rule);
    }
  });

  it('hides the decorative tile and label from assistive tech', () => {
    const html = renderToString(<ModeBanner game={playing('story')} />);
    expect(html.match(/aria-hidden="true"/g)).toHaveLength(2);
  });

  it('shows nothing when the room has no game (an old room)', () => {
    expect(renderToString(<ModeBanner game={null} />)).toBe('');
  });

  it('has no text input', () => {
    const html = renderToString(<ModeBanner game={playing('whats_this')} />);
    expect(html).not.toContain('<input');
    expect(html).not.toContain('<textarea');
  });
});
