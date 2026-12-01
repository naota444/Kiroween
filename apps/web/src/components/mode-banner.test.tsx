import { renderToString } from 'react-dom/server';
import { ROOM_MODES } from '@doodle-nearby/core';
import { describe, expect, it } from 'vitest';
import { LABELS } from '../labels.js';
import { ModeBanner } from './mode-banner.js';

describe('ModeBanner', () => {
  it.each(ROOM_MODES)('%s: shows the mode name and a one-line rule', (mode) => {
    const html = renderToString(<ModeBanner mode={mode} />);
    const { icon, name, rule } = LABELS.modes[mode];
    expect(html).toContain(icon);
    expect(html).toContain(`mode-banner--${mode}`);
    expect(html).toContain(name.replace("'", '&#x27;'));
    expect(html).toContain(rule);
    expect(html).toContain('role="note"');
  });

  it('hides the decorative tile and label from assistive tech', () => {
    const html = renderToString(<ModeBanner mode="story" />);
    expect(html.match(/aria-hidden="true"/g)).toHaveLength(2);
  });

  it('shows nothing when the room has no mode', () => {
    expect(renderToString(<ModeBanner mode={null} />)).toBe('');
  });

  it('has no text input', () => {
    const html = renderToString(<ModeBanner mode="whats_this" />);
    expect(html).not.toContain('<input');
    expect(html).not.toContain('<textarea');
  });
});
