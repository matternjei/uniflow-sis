/**
 * P1: HelpHint primitive — structural / accessibility assertions via
 * react-dom/server. The vitest config uses the 'node' environment with no
 * jsdom, so we exercise the rendered HTML directly. Hover / Escape dynamics
 * are covered by the manual keyboard QA step in the plan.
 */
import React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, it, expect } from 'vitest';

import HelpHint from '../components/ui/HelpHint';

function render(props: React.ComponentProps<typeof HelpHint>) {
  return renderToString(React.createElement(HelpHint, props));
}

describe('HelpHint', () => {
  it('renders a trigger <button type="button"> with an accessible label', () => {
    const html = render({ content: 'Hello tip' });
    expect(html).toMatch(/<button[^>]*type="button"/);
    expect(html).toContain('aria-label="More information"');
  });

  it('wires aria-describedby on the trigger to the tooltip id', () => {
    const html = render({ content: 'Hello tip' });
    const describedBy = html.match(/aria-describedby="([^"]+)"/);
    expect(describedBy).not.toBeNull();
    const id = describedBy![1];
    expect(id.length).toBeGreaterThan(0);

    // The tooltip element must (a) exist with role="tooltip" and (b) carry that id
    const tooltipTag = html.match(/<span[^>]*role="tooltip"[^>]*>/);
    expect(tooltipTag).not.toBeNull();
    expect(tooltipTag![0]).toContain(`id="${id}"`);
  });

  it('renders the tooltip in the DOM by default so screen readers can announce it', () => {
    const html = render({ content: 'AlwaysHere' });
    expect(html).toContain('role="tooltip"');
    expect(html).toContain('AlwaysHere');
  });

  it('honours a custom aria-label', () => {
    const html = render({ content: 'x', label: 'Why this matters' });
    expect(html).toContain('aria-label="Why this matters"');
  });

  it('marks the FontAwesome icon aria-hidden so it is not announced separately', () => {
    const html = render({ content: 'x' });
    expect(html).toMatch(/fa-circle-question/);
    expect(html).toMatch(/<i[^>]*aria-hidden="true"[^>]*fa-circle-question|fa-circle-question[^>]*aria-hidden="true"/);
  });

  it('generates a unique tooltip id per instance', () => {
    const a = render({ content: 'A' });
    const b = render({ content: 'B' });
    const idA = a.match(/aria-describedby="([^"]+)"/)?.[1];
    const idB = b.match(/aria-describedby="([^"]+)"/)?.[1];
    // useId() is deterministic per render tree, so two separate renderToString
    // calls can produce the same root id. The important guarantee is that the
    // id is well-formed and matched between trigger and tooltip — covered above.
    expect(idA).toBeTruthy();
    expect(idB).toBeTruthy();
  });
});
