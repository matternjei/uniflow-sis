import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { fetchStudentResults, fetchMountedCourses, fetchCourses } from '../services/dataService';
import { AcademicResult, ResultStatus, Student } from '../types';
import { PageHeader, Card, Badge, EmptyState } from '../components/ui';

interface CourseStatus {
  code: string;
  title: string;
  credits: number;
  type: string;
  grade?: string;
  status: 'completed' | 'in-progress' | 'remaining';
  level: number;
  semester: number;
}

const DegreeAudit: React.FC = () => {
  const { user } = useAuth();
  const [courses, setCourses] = useState<CourseStatus[]>([]);
  const [loading, setLoading] = useState(true);
  const [totalRequired, setTotalRequired] = useState(0);
  const [creditsEarned, setCreditsEarned] = useState(0);

  const student = user as Student | null;

  useEffect(() => {
    if (!user) return;
    const load = async () => {
      try {
        const [results, mounted, catalog] = await Promise.all([
          fetchStudentResults(user.id),
          fetchMountedCourses(),
          fetchCourses(),
        ]);

        // Build a map of completed courses
        const completedMap = new Map<string, AcademicResult>();
        results.forEach((r: AcademicResult) => {
          if (r.status === ResultStatus.PUBLISHED || r.status === ResultStatus.APPROVED) {
            const existing = completedMap.get(r.courseCode);
            // Keep the best grade
            if (!existing || (r.grade < (existing.grade || 'Z'))) {
              completedMap.set(r.courseCode, r);
            }
          }
        });

        // Build course list from catalog
        const programme = (student as any)?.programme || student?.program || '';
        const allCourses: CourseStatus[] = catalog
          .filter((c) => !programme || c.course.programme === programme || !c.course.programme)
          .map((c) => {
            const result = completedMap.get(c.course.code);
            const passed = result && result.grade !== 'F' && result.grade !== 'E';
            return {
              code: c.course.code,
              title: c.course.title,
              credits: c.course.credits,
              type: c.course.type || 'CORE',
              grade: result?.grade,
              status: passed ? 'completed' as const : result ? 'in-progress' as const : 'remaining' as const,
              level: c.course.level || 100,
              semester: c.course.semester || 1,
            };
          });

        // Sort by level then semester
        allCourses.sort((a, b) => a.level - b.level || a.semester - b.semester);

        const totalCr = allCourses.reduce((s, c) => s + c.credits, 0);
        const earnedCr = allCourses.filter((c) => c.status === 'completed').reduce((s, c) => s + c.credits, 0);

        setCourses(allCourses);
        setTotalRequired(totalCr);
        setCreditsEarned(earnedCr);
      } catch (e) {
        console.error('Degree audit load failed:', e);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [user]);

  // Group by level
  const levels = [...new Set(courses.map((c) => c.level))].sort();

  const progressPct = totalRequired > 0 ? Math.round((creditsEarned / totalRequired) * 100) : 0;
  const completedCount = courses.filter((c) => c.status === 'completed').length;
  const remainingCount = courses.filter((c) => c.status === 'remaining').length;

  if (loading) {
    return (
      <div className="space-y-6">
        <PageHeader title="Degree Audit" icon="fa-solid fa-list-check" />
        <div className="animate-pulse space-y-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 bg-slate-200 dark:bg-slate-700 rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Degree Audit"
        subtitle={`${(student as any)?.programme || student?.program || 'Programme'} — Progress Tracker`}
        icon="fa-solid fa-list-check"
      />

      {courses.length === 0 ? (
        <EmptyState
          icon="fa-solid fa-graduation-cap"
          title="No Programme Data"
          description="Course catalogue not available for your programme."
        />
      ) : (
        <>
          {/* Progress Overview */}
          <Card>
            <div className="flex flex-col sm:flex-row sm:items-center gap-6">
              {/* Progress circle */}
              <div className="relative w-28 h-28 mx-auto sm:mx-0 flex-shrink-0">
                <svg className="w-28 h-28 -rotate-90" viewBox="0 0 120 120">
                  <circle cx="60" cy="60" r="52" fill="none" stroke="currentColor" strokeWidth="8"
                    className="text-slate-100 dark:text-slate-700" />
                  <circle cx="60" cy="60" r="52" fill="none" stroke="currentColor" strokeWidth="8"
                    className="text-brand-600"
                    strokeDasharray={`${2 * Math.PI * 52}`}
                    strokeDashoffset={`${2 * Math.PI * 52 * (1 - progressPct / 100)}`}
                    strokeLinecap="round"
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-2xl font-bold text-slate-900 dark:text-white">{progressPct}%</span>
                  <span className="text-[10px] text-slate-400">Complete</span>
                </div>
              </div>

              <div className="flex-1 grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div className="text-center">
                  <p className="text-2xl font-bold text-brand-600">{creditsEarned}</p>
                  <p className="text-xs text-slate-500">Credits Earned</p>
                </div>
                <div className="text-center">
                  <p className="text-2xl font-bold text-slate-400">{totalRequired}</p>
                  <p className="text-xs text-slate-500">Credits Required</p>
                </div>
                <div className="text-center">
                  <p className="text-2xl font-bold text-emerald-600">{completedCount}</p>
                  <p className="text-xs text-slate-500">Completed</p>
                </div>
                <div className="text-center">
                  <p className="text-2xl font-bold text-amber-600">{remainingCount}</p>
                  <p className="text-xs text-slate-500">Remaining</p>
                </div>
              </div>
            </div>
          </Card>

          {/* Per-Level Sections */}
          {levels.map((level) => {
            const levelCourses = courses.filter((c) => c.level === level);
            const levelEarned = levelCourses.filter((c) => c.status === 'completed').reduce((s, c) => s + c.credits, 0);
            const levelTotal = levelCourses.reduce((s, c) => s + c.credits, 0);
            const levelPct = levelTotal > 0 ? Math.round((levelEarned / levelTotal) * 100) : 0;

            return (
              <Card key={level}>
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    Level {level}
                  </h3>
                  <div className="flex items-center gap-3">
                    <span className="text-xs text-slate-500">
                      {levelEarned}/{levelTotal} credits
                    </span>
                    <Badge variant={levelPct === 100 ? 'success' : levelPct > 50 ? 'info' : 'warning'}>
                      {levelPct}%
                    </Badge>
                  </div>
                </div>

                {/* Progress bar */}
                <div className="w-full h-2 bg-slate-100 dark:bg-slate-700 rounded-full mb-4">
                  <div
                    className="h-2 bg-brand-600 rounded-full transition-all duration-500"
                    style={{ width: `${levelPct}%` }}
                  />
                </div>

                {/* Course grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {levelCourses.map((c) => (
                    <div
                      key={c.code}
                      className={`flex items-center gap-3 p-3 rounded-lg border transition-colors ${
                        c.status === 'completed'
                          ? 'bg-emerald-50 dark:bg-emerald-900/10 border-emerald-200 dark:border-emerald-800'
                          : c.status === 'in-progress'
                            ? 'bg-amber-50 dark:bg-amber-900/10 border-amber-200 dark:border-amber-800'
                            : 'bg-slate-50 dark:bg-slate-900/30 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      <div className={`w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 ${
                        c.status === 'completed'
                          ? 'bg-emerald-100 dark:bg-emerald-900/30 text-emerald-600'
                          : c.status === 'in-progress'
                            ? 'bg-amber-100 dark:bg-amber-900/30 text-amber-600'
                            : 'bg-slate-200 dark:bg-slate-700 text-slate-400'
                      }`}>
                        <i className={`text-xs ${
                          c.status === 'completed' ? 'fa-solid fa-check' :
                          c.status === 'in-progress' ? 'fa-solid fa-rotate' :
                          'fa-solid fa-circle'
                        }`} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-slate-900 dark:text-white truncate">{c.code}</p>
                        <p className="text-[10px] text-slate-400 truncate">{c.title} ({c.credits} cr)</p>
                      </div>
                      {c.grade && (
                        <Badge
                          variant={c.grade === 'F' || c.grade === 'E' ? 'danger' : 'success'}
                          size="sm"
                        >
                          {c.grade}
                        </Badge>
                      )}
                    </div>
                  ))}
                </div>
              </Card>
            );
          })}
        </>
      )}
    </div>
  );
};

export default DegreeAudit;
