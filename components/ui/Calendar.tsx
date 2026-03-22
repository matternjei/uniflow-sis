import React from 'react';

export interface CalendarEvent {
  id: string;
  date: string; // YYYY-MM-DD
  title: string;
  type: 'class' | 'exam' | 'clinical' | 'deadline';
}

interface CalendarProps {
  events: CalendarEvent[];
  month: number; // 0-11
  year: number;
  onDayClick?: (date: string, dayEvents: CalendarEvent[]) => void;
  className?: string;
}

const TYPE_DOT: Record<CalendarEvent['type'], string> = {
  class:    'bg-blue-500',
  exam:     'bg-red-500',
  clinical: 'bg-emerald-500',
  deadline: 'bg-amber-500',
};

const DAY_HEADERS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function getDaysInMonth(year: number, month: number) {
  return new Date(year, month + 1, 0).getDate();
}

/** Returns 0=Mon … 6=Sun for the first day of the month */
function firstDayOfWeekMon(year: number, month: number) {
  const day = new Date(year, month, 1).getDay(); // 0=Sun
  return (day + 6) % 7; // shift so Mon=0
}

function toYmd(year: number, month: number, day: number) {
  const mm = String(month + 1).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return `${year}-${mm}-${dd}`;
}

const Calendar: React.FC<CalendarProps> = ({ events, month, year, onDayClick, className }) => {
  const today = new Date();
  const todayStr = toYmd(today.getFullYear(), today.getMonth(), today.getDate());

  const daysInMonth = getDaysInMonth(year, month);
  const startOffset = firstDayOfWeekMon(year, month);

  // Prev-month fill
  const prevMonth = month === 0 ? 11 : month - 1;
  const prevYear  = month === 0 ? year - 1 : year;
  const daysInPrev = getDaysInMonth(prevYear, prevMonth);

  // Build event lookup keyed by YYYY-MM-DD
  const eventMap: Record<string, CalendarEvent[]> = {};
  for (const ev of events) {
    if (!eventMap[ev.date]) eventMap[ev.date] = [];
    eventMap[ev.date].push(ev);
  }

  // Build cells: array of { dateStr, day, inMonth }
  type Cell = { dateStr: string; day: number; inMonth: boolean };
  const cells: Cell[] = [];

  // Leading days from previous month
  for (let i = 0; i < startOffset; i++) {
    const day = daysInPrev - startOffset + 1 + i;
    cells.push({ dateStr: toYmd(prevYear, prevMonth, day), day, inMonth: false });
  }
  // Current month
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({ dateStr: toYmd(year, month, d), day: d, inMonth: true });
  }
  // Trailing days to fill last row
  const nextMonth = month === 11 ? 0 : month + 1;
  const nextYear  = month === 11 ? year + 1 : year;
  let trailing = 1;
  while (cells.length % 7 !== 0) {
    cells.push({ dateStr: toYmd(nextYear, nextMonth, trailing++), day: trailing - 1, inMonth: false });
  }

  return (
    <div className={`w-full ${className ?? ''}`}>
      {/* Day-of-week headers */}
      <div className="grid grid-cols-7 mb-1">
        {DAY_HEADERS.map(h => (
          <div key={h} className="text-center text-xs font-semibold text-slate-500 dark:text-slate-400 py-2">
            {h}
          </div>
        ))}
      </div>

      {/* Day cells */}
      <div className="grid grid-cols-7 gap-px bg-slate-200 dark:bg-slate-700 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700">
        {cells.map(({ dateStr, day, inMonth }) => {
          const dayEvents = eventMap[dateStr] ?? [];
          const isToday = dateStr === todayStr;
          const hasEvents = dayEvents.length > 0;

          return (
            <div
              key={dateStr}
              onClick={() => onDayClick && onDayClick(dateStr, dayEvents)}
              className={`
                bg-white dark:bg-slate-900 min-h-[72px] p-1.5 flex flex-col
                ${onDayClick ? 'cursor-pointer hover:bg-brand-50 dark:hover:bg-brand-900/10 transition-colors' : ''}
                ${!inMonth ? 'opacity-40' : ''}
              `}
            >
              {/* Date number */}
              <span
                className={`
                  inline-flex items-center justify-center w-7 h-7 rounded-full text-sm font-medium self-start
                  ${isToday
                    ? 'ring-2 ring-brand-500 bg-brand-500 text-white'
                    : inMonth
                      ? 'text-slate-700 dark:text-slate-200'
                      : 'text-slate-400 dark:text-slate-600'}
                `}
              >
                {day}
              </span>

              {/* Event dots */}
              {hasEvents && (
                <div className="flex flex-wrap gap-0.5 mt-1">
                  {dayEvents.slice(0, 4).map(ev => (
                    <span
                      key={ev.id}
                      title={ev.title}
                      className={`w-2 h-2 rounded-full flex-shrink-0 ${TYPE_DOT[ev.type]}`}
                    />
                  ))}
                  {dayEvents.length > 4 && (
                    <span className="text-[9px] text-slate-400 leading-tight">+{dayEvents.length - 4}</span>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Legend */}
      <div className="flex flex-wrap gap-4 mt-3 px-1">
        {(Object.entries(TYPE_DOT) as [CalendarEvent['type'], string][]).map(([type, cls]) => (
          <div key={type} className="flex items-center gap-1.5">
            <span className={`w-2.5 h-2.5 rounded-full ${cls}`} />
            <span className="text-xs text-slate-500 dark:text-slate-400 capitalize">{type}</span>
          </div>
        ))}
      </div>
    </div>
  );
};

export default Calendar;
