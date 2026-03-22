import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { fetchStudents } from '../../services/firebaseService';
import { Student, AcademicStanding } from '../../types';
import { Card, Badge, Button } from '../ui';

interface AtRiskStudent {
  id: string;
  name: string;
  studentId?: string;
  reasons: string[];
  severity: 'high' | 'medium';
}

const EarlyWarningWidget: React.FC = () => {
  const navigate = useNavigate();
  const [atRisk, setAtRisk] = useState<AtRiskStudent[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      try {
        const students = await fetchStudents();
        const flagged: AtRiskStudent[] = [];

        students.forEach((s: Student) => {
          const reasons: string[] = [];
          let severity: 'high' | 'medium' = 'medium';

          if (s.cgpa !== undefined && s.cgpa < 1.5) {
            reasons.push(`CGPA ${s.cgpa.toFixed(2)}`);
            if (s.cgpa <= 1.0) severity = 'high';
          }
          if (s.attendanceDaysMissed !== undefined && s.attendanceDaysMissed > 7) {
            const pct = Math.max(0, Math.round(100 - (s.attendanceDaysMissed / 30) * 100));
            if (pct < 75) {
              reasons.push(`Attend. ${pct}%`);
              if (pct < 60) severity = 'high';
            }
          }
          if (s.academicStanding === AcademicStanding.PROBATION || s.academicStanding === AcademicStanding.REPEAT) {
            reasons.push(s.academicStanding);
            severity = 'high';
          }
          if (s.failedCoursesCount !== undefined && s.failedCoursesCount > 2) {
            reasons.push(`${s.failedCoursesCount} fails`);
          }

          if (reasons.length > 0) {
            flagged.push({
              id: s.id,
              name: s.name,
              studentId: s.studentId,
              reasons,
              severity,
            });
          }
        });

        // Sort high severity first, then alphabetically
        flagged.sort((a, b) => {
          if (a.severity !== b.severity) return a.severity === 'high' ? -1 : 1;
          return a.name.localeCompare(b.name);
        });

        setAtRisk(flagged.slice(0, 5));
      } catch (e) {
        console.error('Early warning widget failed:', e);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  if (loading) {
    return (
      <Card>
        <div className="animate-pulse space-y-3">
          <div className="h-4 bg-slate-200 dark:bg-slate-700 rounded w-1/3" />
          <div className="h-3 bg-slate-200 dark:bg-slate-700 rounded w-full" />
          <div className="h-3 bg-slate-200 dark:bg-slate-700 rounded w-5/6" />
          <div className="h-3 bg-slate-200 dark:bg-slate-700 rounded w-4/6" />
        </div>
      </Card>
    );
  }

  if (atRisk.length === 0) return null;

  return (
    <Card className="border-amber-200 dark:border-amber-800/50">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-amber-50 dark:bg-amber-900/20 flex items-center justify-center">
            <i className="fa-solid fa-triangle-exclamation text-amber-600 dark:text-amber-400 text-sm" />
          </div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">Early Warning</h3>
        </div>
        <Button variant="ghost" size="sm" onClick={() => navigate('/early-warning')}>
          View All
        </Button>
      </div>

      <div className="space-y-2">
        {atRisk.map((s) => (
          <div
            key={s.id}
            className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900/50"
          >
            <div className="min-w-0">
              <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                {s.name}
              </p>
              <p className="text-[10px] text-slate-400">{s.studentId || s.id}</p>
            </div>
            <div className="flex items-center gap-1.5 flex-shrink-0">
              {s.reasons.slice(0, 2).map((r) => (
                <Badge key={r} variant={s.severity === 'high' ? 'danger' : 'warning'} size="sm">
                  {r}
                </Badge>
              ))}
              {s.reasons.length > 2 && (
                <Badge variant="neutral" size="sm">+{s.reasons.length - 2}</Badge>
              )}
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
};

export default EarlyWarningWidget;
