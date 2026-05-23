import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { DayPicker } from 'react-day-picker';

interface LocalDateTimePickerProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  error?: string;
  helperText?: string;
  id?: string;
}

export interface DateParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

const HOURS = Array.from({ length: 12 }, (_, index) => index + 1);
const MINUTES = Array.from({ length: 12 }, (_, index) => index * 5);
const POPOVER_WIDTH = 320;
const POPOVER_HEIGHT = 340;

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

export function parseLocalDateTime(value: string): DateParts | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const [, y, m, d, h, min] = match;
  const parts = {
    year: Number(y),
    month: Number(m),
    day: Number(d),
    hour: Number(h),
    minute: Number(min),
  };
  const parsed = new Date(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute);
  if (
    parsed.getFullYear() !== parts.year
    || parsed.getMonth() !== parts.month - 1
    || parsed.getDate() !== parts.day
    || parsed.getHours() !== parts.hour
    || parsed.getMinutes() !== parts.minute
  ) {
    return null;
  }
  return parts;
}

export function partsToValue(parts: DateParts): string {
  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}T${pad(parts.hour)}:${pad(parts.minute)}`;
}

function partsToDate(parts: DateParts): Date {
  return new Date(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute);
}

export function defaultParts(): DateParts {
  const now = new Date();
  const roundedMinutes = Math.round(now.getMinutes() / 5) * 5;
  if (roundedMinutes === 60) {
    now.setHours(now.getHours() + 1, 0, 0, 0);
  } else {
    now.setMinutes(roundedMinutes, 0, 0);
  }
  return {
    year: now.getFullYear(),
    month: now.getMonth() + 1,
    day: now.getDate(),
    hour: now.getHours(),
    minute: now.getMinutes(),
  };
}

export function formatDisplay(value: string): string {
  const parts = parseLocalDateTime(value);
  if (!parts) return 'Select date and time';
  const suffix = parts.hour >= 12 ? 'PM' : 'AM';
  const hour12 = parts.hour % 12 || 12;
  return `${pad(parts.month)}/${pad(parts.day)}/${parts.year} ${pad(hour12)}:${pad(parts.minute)} ${suffix}`;
}

export function toHour12(hour24: number): number {
  return hour24 % 12 || 12;
}

export function applyHour(parts: DateParts, hour12: number): DateParts {
  const isPm = parts.hour >= 12;
  const hour = isPm ? (hour12 % 12) + 12 : hour12 % 12;
  return { ...parts, hour };
}

export function applyMeridiem(parts: DateParts, meridiem: 'AM' | 'PM'): DateParts {
  const hour12 = toHour12(parts.hour);
  return {
    ...parts,
    hour: meridiem === 'PM' ? (hour12 % 12) + 12 : hour12 % 12,
  };
}

function sameDate(a: DateParts | null, b: DateParts | null): boolean {
  return !!a && !!b && a.year === b.year && a.month === b.month && a.day === b.day;
}

const LocalDateTimePicker: React.FC<LocalDateTimePickerProps> = ({
  label,
  value,
  onChange,
  disabled = false,
  error,
  helperText,
  id,
}) => {
  const generatedId = useId();
  const inputId = id || generatedId;
  const errorId = error ? `${inputId}-error` : undefined;
  const helperId = helperText && !error ? `${inputId}-helper` : undefined;
  const describedBy = [errorId, helperId].filter(Boolean).join(' ') || undefined;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const parsedValue = useMemo(() => parseLocalDateTime(value), [value]);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<DateParts>(() => parsedValue ?? defaultParts());
  const [popoverPosition, setPopoverPosition] = useState<{ top: number; left: number } | null>(null);

  useEffect(() => {
    if (!open) setDraft(parsedValue ?? defaultParts());
  }, [open, parsedValue]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!containerRef.current?.contains(target) && !popoverRef.current?.contains(target)) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  const positionPopover = () => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const margin = 12;
    const spaceBelow = window.innerHeight - rect.bottom;
    const opensUp = spaceBelow < POPOVER_HEIGHT + margin && rect.top > spaceBelow;
    const maxTop = Math.max(margin, window.innerHeight - POPOVER_HEIGHT - margin);
    const top = opensUp
      ? Math.max(margin, Math.min(rect.top - POPOVER_HEIGHT - 8, maxTop))
      : Math.max(margin, Math.min(rect.bottom + 8, maxTop));
    const left = Math.min(Math.max(margin, rect.left), window.innerWidth - POPOVER_WIDTH - margin);
    setPopoverPosition({ top, left });
  };

  const toggleOpen = () => {
    if (disabled) return;
    if (open) {
      setOpen(false);
      return;
    }
    positionPopover();
    setOpen(true);
  };

  const selectedDate = partsToDate(draft);
  const selectedMeridiem = draft.hour >= 12 ? 'PM' : 'AM';

  const commit = (next: DateParts, shouldClose = false) => {
    setDraft(next);
    onChange(partsToValue(next));
    if (shouldClose) setOpen(false);
  };

  const clear = () => {
    onChange('');
    setOpen(false);
  };

  return (
    <div ref={containerRef} className="relative w-full">
      <label htmlFor={inputId} className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
        {label}
      </label>
      <button
        id={inputId}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-describedby={describedBy}
        disabled={disabled}
        onClick={toggleOpen}
        className={`w-full rounded-xl border bg-white px-3.5 py-2.5 text-left text-sm text-slate-900 transition-all duration-200 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-slate-700 dark:text-white ${
          error ? 'border-red-400 dark:border-red-500' : 'border-[#bec9c5] dark:border-slate-600'
        }`}
      >
        <span className="flex items-center justify-between gap-3">
          <span className={value ? 'font-semibold' : 'text-slate-400 dark:text-slate-500'}>{formatDisplay(value)}</span>
          <i className="fa-solid fa-calendar-days text-slate-400" aria-hidden="true" />
        </span>
      </button>
      {error && <p id={errorId} role="alert" className="mt-1 text-xs text-red-500 dark:text-red-400">{error}</p>}
      {helperText && !error && <p id={helperId} className="mt-1 text-xs text-slate-500 dark:text-slate-400">{helperText}</p>}

      {open && typeof document !== 'undefined' && createPortal((
        <div
          ref={popoverRef}
          role="dialog"
          aria-label={`${label} picker`}
          style={{
            top: popoverPosition?.top,
            left: popoverPosition?.left,
            width: POPOVER_WIDTH,
          }}
          className="fixed z-50 max-h-[340px] overflow-y-auto rounded-xl border border-[#bec9c5]/80 bg-white p-3 shadow-xl shadow-brand-950/15 dark:border-slate-700 dark:bg-slate-900"
        >
          <DayPicker
            mode="single"
            selected={selectedDate}
            onSelect={(date) => {
              if (!date) return;
              setDraft(current => ({
                ...current,
                year: date.getFullYear(),
                month: date.getMonth() + 1,
                day: date.getDate(),
              }));
            }}
            month={new Date(draft.year, draft.month - 1)}
            onMonthChange={(month) => {
              setDraft(current => ({ ...current, year: month.getFullYear(), month: month.getMonth() + 1 }));
            }}
            classNames={{
              root: 'rdp-root text-xs',
              month: 'space-y-2',
              month_caption: 'flex h-7 items-center justify-center text-sm font-bold text-slate-900 dark:text-white',
              nav: 'absolute right-3 top-3 flex gap-1',
              button_previous: 'h-7 w-7 rounded-md text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800',
              button_next: 'h-7 w-7 rounded-md text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800',
              weekdays: 'grid grid-cols-7 gap-0.5 text-center text-[10px] font-bold uppercase text-slate-500',
              weekday: 'py-0.5',
              week: 'grid grid-cols-7 gap-0.5',
              day: 'h-7 w-7 rounded-md text-xs text-slate-700 hover:bg-brand-50 hover:text-brand-800 dark:text-slate-200 dark:hover:bg-slate-800',
              selected: 'bg-brand-700 !text-white hover:bg-brand-700 dark:bg-brand-500',
              today: 'font-black text-brand-700 dark:text-brand-300',
              outside: 'text-slate-300 dark:text-slate-600',
              disabled: 'cursor-not-allowed opacity-40',
            }}
          />

          <div className="mt-3 rounded-lg border border-slate-100 bg-slate-50 p-2 dark:border-slate-800 dark:bg-slate-950/40">
            <p className="mb-2 text-[11px] font-bold uppercase text-slate-500">Time</p>
            <div className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
              <label className="text-[11px] font-semibold text-slate-500">
                Hour
                <select
                  value={toHour12(draft.hour)}
                  onChange={(event) => setDraft(current => applyHour(current, Number(event.target.value)))}
                  className="mt-1 h-9 w-full rounded-md border border-slate-200 bg-white px-2 text-sm font-bold text-slate-800 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                >
                  {HOURS.map(hour => <option key={hour} value={hour}>{hour}</option>)}
                </select>
              </label>
              <label className="text-[11px] font-semibold text-slate-500">
                Minute
                <select
                  value={draft.minute}
                  onChange={(event) => setDraft(current => ({ ...current, minute: Number(event.target.value) }))}
                  className="mt-1 h-9 w-full rounded-md border border-slate-200 bg-white px-2 text-sm font-bold text-slate-800 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                >
                  {MINUTES.map(minute => <option key={minute} value={minute}>{pad(minute)}</option>)}
                </select>
              </label>
              <div>
                <p className="mb-1 text-[11px] font-semibold text-slate-500">AM/PM</p>
                <div className="grid grid-cols-2 overflow-hidden rounded-md border border-slate-200 dark:border-slate-700">
                  {(['AM', 'PM'] as const).map(meridiem => (
                    <button
                      key={meridiem}
                      type="button"
                      onClick={() => commit(applyMeridiem(draft, meridiem), true)}
                      className={`h-9 px-3 text-xs font-black ${selectedMeridiem === meridiem ? 'bg-brand-700 text-white' : 'bg-white text-slate-700 hover:bg-brand-50 dark:bg-slate-900 dark:text-slate-200'}`}
                    >
                      {meridiem}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <p className="mt-2 text-xs font-semibold text-slate-600 dark:text-slate-300">{formatDisplay(partsToValue(draft))}</p>
          </div>

          <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-100 pt-2 dark:border-slate-800">
            <button type="button" onClick={clear} className="text-xs font-bold text-red-600 hover:underline dark:text-red-400">
              Clear
            </button>
            <div className="flex gap-2">
              <button type="button" onClick={() => setOpen(false)} className="rounded-lg px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800">
                Cancel
              </button>
              <button type="button" onClick={() => commit(draft, true)} className="rounded-lg bg-brand-700 px-3 py-2 text-xs font-bold text-white hover:bg-brand-800">
                Apply
              </button>
            </div>
          </div>

          <span className="sr-only" aria-live="polite">
            {sameDate(parsedValue, draft) ? 'Selected date unchanged' : `Selected ${formatDisplay(partsToValue(draft))}`}
          </span>
        </div>
      ), document.body)}
    </div>
  );
};

export default LocalDateTimePicker;
