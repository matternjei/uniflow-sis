import React, { useState, useEffect } from 'react';
import { Student, AcademicStanding, GpaSnapshot } from '../types';
import { fetchStudentRegistrations, fetchGpaHistory } from '../services/firebaseService';
import { Card } from './ui';
import Timeline, { TimelineEvent } from './ui/Timeline';

interface StudentTimelineProps {
  student: Student;
}

function formatTimestamp(ts: any): string {
  if (!ts) return '';
  if (typeof ts === 'string') return ts;
  if (ts?.toDate) return ts.toDate().toISOString();
  if (ts?.seconds) return new Date(ts.seconds * 1000).toISOString();
  return String(ts);
}

function formatDisplayDate(iso: string): string {
  if (!iso) return 'Unknown date';
  try {
    return new Date(iso).toLocaleDateString('en-GB', {
      day: 'numeric', month: 'short', year: 'numeric',
    });
  } catch {
    return iso;
  }
}

const TimelineSkeleton: React.FC = () => (
  <div className="space-y-6 animate-pulse p-1">
    {[...Array(4)].map((_, i) => (
      <div key={i} className="flex gap-4 items-start">
        <div className="w-6 h-6 rounded-full bg-slate-200 dark:bg-slate-700 flex-shrink-0 mt-1" />
        <div className="flex-1 space-y-2">
          <div className="h-3 bg-slate-100 dark:bg-slate-700 rounded w-1/4" />
          <div className="h-4 bg-slate-200 dark:bg-slate-600 rounded w-2/3" />
          <div className="h-3 bg-slate-100 dark:bg-slate-700 rounded w-1/2" />
        </div>
      </div>
    ))}
  </div>
);

const StudentTimeline: React.FC<StudentTimelineProps> = ({ student }) => {
  const [events, setEvents] = useState<TimelineEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    const buildTimeline = async () => {
      setLoading(true);
      setError(null);
      try {
        const [registrations, gpaHistory] = await Promise.all([
          fetchStudentRegistrations(student.studentId),
          fetchGpaHistory(student.studentId),
        ]);

        if (cancelled) return;

        const builtEvents: TimelineEvent[] = [];

        // 1. Admission event
        const admissionIso = formatTimestamp(student.createdAt);
        if (admissionIso) {
          builtEvents.push({
            id: 'admission',
            date: formatDisplayDate(admissionIso),
            title: 'Admitted to Programme',
            description: `${student.program} — Level ${student.level}`,
            icon: 'fa-solid fa-user-plus',
            variant: 'success',
            _sortKey: admissionIso,
          } as any);
        }

        // 2. Semester registrations
        const seenSemesters = new Set<string>();
        for (const reg of registrations as any[]) {
          const semKey = reg.semesterId ?? `${reg.academicYear ?? ''}_${reg.semester ?? ''}`;
          if (!semKey || seenSemesters.has(semKey)) continue;
          seenSemesters.add(semKey);

          const regIso = formatTimestamp(reg.registeredAt ?? reg.createdAt) || admissionIso;
          builtEvents.push({
            id: `reg_${semKey}`,
            date: formatDisplayDate(regIso),
            title: `Course Registration — ${reg.academicYear ?? ''} Semester ${reg.semester ?? ''}`,
            description: reg.status ? `Status: ${reg.status}` : undefined,
            icon: 'fa-solid fa-clipboard-check',
            variant: 'info',
            _sortKey: regIso,
          } as any);
        }

        // 3. GPA snapshots
        for (const snap of gpaHistory as GpaSnapshot[]) {
          const snapIso = typeof snap.timestamp === 'string' ? snap.timestamp : formatTimestamp(snap.timestamp);
          const gpa = snap.semesterGpa;
          const gpaVariant: TimelineEvent['variant'] = gpa >= 3.0 ? 'success' : gpa >= 2.0 ? 'warning' : 'danger';
          builtEvents.push({
            id: `gpa_${snap.id}`,
            date: formatDisplayDate(snapIso),
            title: `GPA Snapshot — ${snap.academicYear} Sem ${snap.semester}`,
            description: `Semester GPA: ${gpa.toFixed(2)}  |  CGPA: ${snap.cgpa.toFixed(2)}  |  Credits: ${snap.creditsAttempted}`,
            icon: 'fa-solid fa-chart-line',
            variant: gpaVariant,
            _sortKey: snapIso,
          } as any);
        }

        // 4. Academic standing warning (if currently on probation / dismissed)
        if (
          student.academicStanding === AcademicStanding.PROBATION ||
          student.academicStanding === AcademicStanding.DISMISSED
        ) {
          const standingIso = formatTimestamp(student.updatedAt) || admissionIso;
          builtEvents.push({
            id: 'standing_warning',
            date: formatDisplayDate(standingIso),
            title: `Academic Standing: ${student.academicStanding.replace(/_/g, ' ')}`,
            description: 'Student is currently under academic review.',
            icon: 'fa-solid fa-triangle-exclamation',
            variant: 'danger',
            _sortKey: standingIso,
          } as any);
        }

        // 5. Graduation
        if (student.status === 'Alumni' || student.status === 'Graduated') {
          const gradIso = formatTimestamp(student.updatedAt) || admissionIso;
          builtEvents.push({
            id: 'graduation',
            date: formatDisplayDate(gradIso),
            title: 'Graduated',
            description: `Completed ${student.program}`,
            icon: 'fa-solid fa-graduation-cap',
            variant: 'success',
            _sortKey: gradIso,
          } as any);
        }

        // Sort descending by date (newest first)
        builtEvents.sort((a, b) => {
          const ka = (a as any)._sortKey ?? '';
          const kb = (b as any)._sortKey ?? '';
          return kb.localeCompare(ka);
        });

        // Strip internal sort key
        const cleanEvents: TimelineEvent[] = builtEvents.map(({ _sortKey, ...rest }: any) => rest);
        setEvents(cleanEvents);
      } catch (err) {
        if (!cancelled) {
          console.error('StudentTimeline: failed to build timeline', err);
          setError('Failed to load timeline data. Please try again.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    buildTimeline();
    return () => { cancelled = true; };
  }, [student.studentId, student.createdAt, student.academicStanding, student.status, student.updatedAt]);

  return (
    <Card
      padding="md"
      header={
        <div className="flex items-center gap-2">
          <i className="fa-solid fa-timeline text-brand-500" />
          <h3 className="text-sm font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider">
            Academic Timeline
          </h3>
        </div>
      }
    >
      {loading ? (
        <TimelineSkeleton />
      ) : error ? (
        <div className="flex items-center gap-3 py-6 text-red-500 dark:text-red-400 text-sm">
          <i className="fa-solid fa-circle-exclamation text-lg flex-shrink-0" />
          <span>{error}</span>
        </div>
      ) : (
        <Timeline events={events} className="mt-2" />
      )}
    </Card>
  );
};

export default StudentTimeline;
