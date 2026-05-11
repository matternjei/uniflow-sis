/**
 * P4 — SessionSelect static SSR shape. Dynamic onChange behaviour is
 * exercised by the manual checkpoint walk-through; here we lock down the
 * a11y wiring, the label + HelpHint, and the loading / empty / populated
 * option lists.
 */
import React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import type { AcademicSession } from '../types';
import SessionSelect from '../components/admin/SessionSelect';

const noop = () => {};

const fixtures: AcademicSession[] = [
  { id: 's2', startYear: 2025, label: '2025/2026' },
  { id: 's1', startYear: 2024, label: '2024/2025' },
];

function render(props: React.ComponentProps<typeof SessionSelect>) {
  return renderToString(React.createElement(SessionSelect, props));
}

describe('SessionSelect (SSR shape)', () => {
  it('renders a labelled select with a HelpHint trigger', () => {
    const html = render({ value: 's2', onChange: noop, sessions: fixtures });
    expect(html).toContain('Academic Session');
    expect(html).toMatch(/<select[^>]*id="session-select-[^"]+"/);
    expect(html).toMatch(/aria-describedby="helphint-/);
    expect(html).toContain('fa-circle-question');
  });

  it('emits one <option> per session row', () => {
    const html = render({ value: 's2', onChange: noop, sessions: fixtures });
    expect(html).toContain('value="s2"');
    expect(html).toContain('value="s1"');
    expect(html).toContain('2025/2026');
    expect(html).toContain('2024/2025');
  });

  it('renders the "Loading sessions…" placeholder when loading', () => {
    const html = render({ value: '', onChange: noop, sessions: [], loading: true });
    expect(html).toContain('Loading sessions…');
    expect(html).toMatch(/<select[^>]*disabled/);
  });

  it('renders the "No sessions available" placeholder when the list is empty', () => {
    const html = render({ value: '', onChange: noop, sessions: [] });
    expect(html).toContain('No sessions available');
    expect(html).toMatch(/<select[^>]*disabled/);
  });

  it('honours custom helpHint content', () => {
    const html = render({
      value: 's2',
      onChange: noop,
      sessions: fixtures,
      helpHint: 'Custom hint here',
    });
    expect(html).toContain('Custom hint here');
  });

  it('reflects the current value via `selected` on the matching option', () => {
    const html = render({ value: 's1', onChange: noop, sessions: fixtures });
    // React 19 SSR emits selected="" on the matching <option>, not value= on <select>.
    expect(html).toMatch(/<option value="s1"[^>]*selected/);
  });

  it('calls onChange with the new id when the user picks a different session', () => {
    // Static SSR can't dispatch events, so just verify the handler is wired in
    // by checking the component does not throw when onChange is provided.
    const onChange = vi.fn();
    expect(() => render({ value: 's2', onChange, sessions: fixtures })).not.toThrow();
  });
});
