import React, { useState, useEffect, useCallback } from 'react';
import { PageHeader, Card, Badge, Button } from '../components/ui';
import Calendar, { CalendarEvent } from '../components/ui/Calendar';
import { useAuth } from '../context/AuthContext';
import { UserRole, Student, ClassSchedule, ExamTimetableEntry, Announcement } from '../types';
import {
  fetchFullSchedule,
  getStudentExamTimetable,
  fetchAnnouncements,
} from '../services/firebaseService';

// ─── Helpers ────────────────────────────────────────────────────────────────

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const DAY_MAP: Record<string, number> = {
  Sunday: 0, Monday: 1, Tuesday: 2, Wednesday: 3,
  Thursday: 4, Friday: 5, Saturday: 6,
};

function toYmd(year: number, month: number, day: number) {
  return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Expand recurring class schedules into per-day events for the given month/year */
function expandClassesToMonth(
  schedules: ClassSchedule[],
  year: number,
  month: number,
): CalendarEvent[] {
  const events: CalendarEvent[] = [];
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  for (let d = 1; d <= daysInMonth; d++) {
    const date = new Date(year, month, d);
    const dow = date.getDay(); // 0=Sun

    for (const sched of schedules) {
      const schedDow = DAY_MAP[sched.dayOfWeek] ?? -1;
      if (schedDow === dow) {
        const label = sched.courseName ?? sched.courseCode ?? 'Class';
        events.push({
          id: `class-${sched.id}-${d}`,
          date: toYmd(year, month, d),
          title: `${label} (${sched.startTime ?? ''})`,
          type: 'class',
        });
      }
    }
  }
  return events;
}

/** Convert exam timetable entries to CalendarEvents */
function examEntriesToEvents(entries: ExamTimetableEntry[]): CalendarEvent[] {
  return entries
    .filter(e => !!e.date)
    .map(e => ({
      id: `exam-${e.id}`,
      date: e.date as string,
      title: `Exam: ${e.courseName ?? e.courseCode ?? 'Exam'}`,
      type: 'exam' as const,
    }));
}

/** Convert announcements to deadline events using createdAt */
function announcementsToEvents(announcements: Announcement[]): CalendarEvent[] {
  return announcements
    .filter(a => !!a.createdAt)
    .map(a => {
      // createdAt may be a Firestore Timestamp or a string
      let dateStr = '';
      const raw = a.createdAt as unknown;
      if (typeof raw === 'string') {
        dateStr = raw.slice(0, 10);
      } else if (raw && typeof (raw as { toDate?: () => Date }).toDate === 'function') {
        const d = (raw as { toDate: () => Date }).toDate();
        dateStr = toYmd(d.getFullYear(), d.getMonth(), d.getDate());
      }
      return {
        id: `deadline-${a.id}`,
        date: dateStr,
        title: a.title,
        type: 'deadline' as const,
      };
    })
    .filter(e => !!e.date);
}

// ─── Event type filter ────────────────────────────────────────────────────

type FilterType = 'all' | CalendarEvent['type'];

const FILTER_LABELS: { key: FilterType; label: string }[] = [
  { key: 'all',      label: 'All' },
  { key: 'class',    label: 'Classes' },
  { key: 'exam',     label: 'Exams' },
  { key: 'clinical', label: 'Clinical' },
  { key: 'deadline', label: 'Deadlines' },
];

const TYPE_BADGE: Record<CalendarEvent['type'], string> = {
  class:    'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300',
  exam:     'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300',
  clinical: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300',
  deadline: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300',
};

// ─── Component ────────────────────────────────────────────────────────────

const AcademicCalendar: React.FC = () => {
  const { user } = useAuth();
  const now = new Date();

  const [currentMonth, setCurrentMonth] = useState(now.getMonth());
  const [currentYear,  setCurrentYear]  = useState(now.getFullYear());
  const [allEvents,    setAllEvents]    = useState<CalendarEvent[]>([]);
  const [loading,      setLoading]      = useState(true);
  const [filter,       setFilter]       = useState<FilterType>('all');
  const [selectedDay,  setSelectedDay]  = useState<{ date: string; events: CalendarEvent[] } | null>(null);

  const isStudent = user?.role === UserRole.STUDENT;

  const loadEvents = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const collected: CalendarEvent[] = [];

      // Class schedules (expand into current month)
      const schedules = await fetchFullSchedule();
      collected.push(...expandClassesToMonth(schedules, currentYear, currentMonth));

      // Exam timetable
      if (isStudent) {
        const exams = await getStudentExamTimetable(user.id);
        collected.push(...examEntriesToEvents(exams));
      }

      // Announcements as deadlines
      const announcements = await fetchAnnouncements(user.role);
      collected.push(...announcementsToEvents(announcements));

      setAllEvents(collected);
    } finally {
      setLoading(false);
    }
  }, [user, currentMonth, currentYear, isStudent]);

  useEffect(() => {
    loadEvents();
  }, [loadEvents]);

  const prevMonth = () => {
    if (currentMonth === 0) { setCurrentMonth(11); setCurrentYear(y => y - 1); }
    else setCurrentMonth(m => m - 1);
    setSelectedDay(null);
  };

  const nextMonth = () => {
    if (currentMonth === 11) { setCurrentMonth(0); setCurrentYear(y => y + 1); }
    else setCurrentMonth(m => m + 1);
    setSelectedDay(null);
  };

  const filtered = filter === 'all' ? allEvents : allEvents.filter(e => e.type === filter);

  // Current-week events for mobile list view
  const today = new Date();
  const weekStart = new Date(today);
  weekStart.setDate(today.getDate() - ((today.getDay() + 6) % 7)); // Mon
  const weekEnd = new Date(weekStart);
  weekEnd.setDate(weekStart.getDate() + 6);
  const weekEvents = filtered.filter(e => {
    const d = new Date(e.date);
    return d >= weekStart && d <= weekEnd;
  }).sort((a, b) => a.date.localeCompare(b.date));

  return (
    <div className="p-4 md:p-6 space-y-6">
      <PageHeader
        title="Academic Calendar"
        subtitle={`${MONTH_NAMES[currentMonth]} ${currentYear}`}
        actions={
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={prevMonth}>
              <i className="fa-solid fa-chevron-left" />
            </Button>
            <span className="text-sm font-semibold text-slate-700 dark:text-slate-200 min-w-[140px] text-center">
              {MONTH_NAMES[currentMonth]} {currentYear}
            </span>
            <Button variant="outline" size="sm" onClick={nextMonth}>
              <i className="fa-solid fa-chevron-right" />
            </Button>
          </div>
        }
      />

      {/* Filter bar */}
      <div className="flex flex-wrap gap-2">
        {FILTER_LABELS.map(({ key, label }) => (
          <button
            key={key}
            onClick={() => setFilter(key)}
            className={`px-3 py-1.5 rounded-full text-sm font-medium transition-colors border ${
              filter === key
                ? 'bg-brand-600 text-white border-brand-600'
                : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-brand-400'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="flex flex-col lg:flex-row gap-6">
        {/* Calendar grid — hidden on mobile, shown on md+ */}
        <div className="hidden md:block flex-1">
          <Card className="p-4">
            {loading ? (
              <div className="flex items-center justify-center h-64 text-slate-400">
                <i className="fa-solid fa-spinner fa-spin mr-2" /> Loading events…
              </div>
            ) : (
              <Calendar
                events={filtered}
                month={currentMonth}
                year={currentYear}
                onDayClick={(date, dayEvents) => setSelectedDay({ date, events: dayEvents })}
              />
            )}
          </Card>
        </div>

        {/* Mobile: current-week list view */}
        <div className="md:hidden">
          <Card className="p-4">
            <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-200 mb-3">
              This Week's Events
            </h3>
            {loading ? (
              <p className="text-slate-400 text-sm">Loading…</p>
            ) : weekEvents.length === 0 ? (
              <p className="text-slate-400 text-sm">No events this week.</p>
            ) : (
              <div className="space-y-2">
                {weekEvents.map(ev => (
                  <div key={ev.id} className="flex items-start gap-3 py-2 border-b border-slate-100 dark:border-slate-800 last:border-0">
                    <span className={`mt-0.5 px-2 py-0.5 rounded text-[11px] font-semibold ${TYPE_BADGE[ev.type]}`}>
                      {ev.type}
                    </span>
                    <div>
                      <p className="text-sm font-medium text-slate-800 dark:text-slate-100">{ev.title}</p>
                      <p className="text-xs text-slate-400">{ev.date}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>

        {/* Day detail side panel */}
        {selectedDay && (
          <div className="lg:w-72 xl:w-80">
            <Card className="p-4">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                  {selectedDay.date}
                </h3>
                <button
                  onClick={() => setSelectedDay(null)}
                  className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                >
                  <i className="fa-solid fa-xmark" />
                </button>
              </div>
              {selectedDay.events.length === 0 ? (
                <p className="text-sm text-slate-400">No events on this day.</p>
              ) : (
                <div className="space-y-3">
                  {selectedDay.events.map(ev => (
                    <div key={ev.id} className="flex items-start gap-2">
                      <span className={`mt-0.5 px-2 py-0.5 rounded text-[11px] font-semibold flex-shrink-0 ${TYPE_BADGE[ev.type]}`}>
                        {ev.type}
                      </span>
                      <p className="text-sm text-slate-700 dark:text-slate-200">{ev.title}</p>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
        )}
      </div>

      {/* Legend reminder — visible on all sizes */}
      <div className="flex flex-wrap gap-3 text-xs text-slate-500 dark:text-slate-400">
        <span><span className="inline-block w-2 h-2 rounded-full bg-blue-500 mr-1" />Classes</span>
        <span><span className="inline-block w-2 h-2 rounded-full bg-red-500 mr-1" />Exams</span>
        <span><span className="inline-block w-2 h-2 rounded-full bg-emerald-500 mr-1" />Clinical</span>
        <span><span className="inline-block w-2 h-2 rounded-full bg-amber-500 mr-1" />Deadlines</span>
      </div>
    </div>
  );
};

export default AcademicCalendar;
