import React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import LocalDateTimePicker, {
  applyHour,
  applyMeridiem,
  formatDisplay,
  parseLocalDateTime,
  partsToValue,
} from '../components/ui/LocalDateTimePicker';

describe('LocalDateTimePicker', () => {
  it('renders label and a formatted local date-time value', () => {
    const html = renderToString(
      React.createElement(LocalDateTimePicker, {
        label: 'Open at',
        value: '2026-05-23T19:08',
        onChange: vi.fn(),
      }),
    );

    expect(html).toContain('Open at');
    expect(html).toContain('05/23/2026 07:08 PM');
    expect(html).toContain('aria-haspopup="dialog"');
  });

  it('renders empty state and clear helper text without using a native datetime input', () => {
    const html = renderToString(
      React.createElement(LocalDateTimePicker, {
        label: 'Close at',
        value: '',
        onChange: vi.fn(),
        helperText: 'Pick a local close time.',
      }),
    );

    expect(html).toContain('Close at');
    expect(html).toContain('Select date and time');
    expect(html).toContain('Pick a local close time.');
    expect(html).not.toContain('type="datetime-local"');
  });

  it('parses and formats the schedule local string format', () => {
    const parts = parseLocalDateTime('2026-05-23T19:08');

    expect(parts).toEqual({ year: 2026, month: 5, day: 23, hour: 19, minute: 8 });
    expect(parts ? partsToValue(parts) : '').toBe('2026-05-23T19:08');
    expect(formatDisplay('2026-05-23T07:08')).toBe('05/23/2026 07:08 AM');
    expect(formatDisplay('2026-05-23T19:08')).toBe('05/23/2026 07:08 PM');
  });

  it('keeps hour/minute conversion stable when AM or PM is the final selection', () => {
    const base = { year: 2026, month: 5, day: 23, hour: 7, minute: 5 };
    const hourAdjusted = applyHour(base, 12);
    const pm = applyMeridiem(hourAdjusted, 'PM');
    const am = applyMeridiem(pm, 'AM');

    expect(partsToValue(pm)).toBe('2026-05-23T12:05');
    expect(partsToValue(am)).toBe('2026-05-23T00:05');
  });
});
