import React, { useState, useEffect, useMemo } from 'react';
import { useAuth } from '../context/AuthContext';
import { fetchStudentRegisteredCourseIds, fetchStudentResults, fetchAcademicConfig } from '../services/firebaseService';
import { AcademicResult, ResultStatus } from '../types';
import { COURSE_CATALOG_MOCK } from '../services/mockData';
import { PageHeader, Card, Button, Badge, EmptyState } from '../components/ui';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Cell } from 'recharts';

const GRADE_POINTS: Record<string, number> = {
  'A': 4.0, 'B+': 3.5, 'B': 3.0, 'C+': 2.5,
  'C': 2.0, 'D+': 1.5, 'D': 1.0, 'E': 0.0, 'F': 0.0,
};

const GRADE_THRESHOLDS = [
  { min: 80, grade: 'A' },
  { min: 75, grade: 'B+' },
  { min: 70, grade: 'B' },
  { min: 65, grade: 'C+' },
  { min: 60, grade: 'C' },
  { min: 55, grade: 'D+' },
  { min: 50, grade: 'D' },
  { min: 40, grade: 'E' },
  { min: 0, grade: 'F' },
];

const scoreToGrade = (score: number): string => {
  for (const t of GRADE_THRESHOLDS) {
    if (score >= t.min) return t.grade;
  }
  return 'F';
};

interface CourseInput {
  courseCode: string;
  courseTitle: string;
  credits: number;
  quiz: number;
  midsem: number;
  exam: number;
}

const GpaPredictor: React.FC = () => {
  const { user } = useAuth();
  const [courses, setCourses] = useState<CourseInput[]>([]);
  const [loading, setLoading] = useState(true);
  const [currentGpa, setCurrentGpa] = useState(0);

  useEffect(() => {
    if (!user) return;
    const load = async () => {
      try {
        const config = await fetchAcademicConfig();
        const regIds = await fetchStudentRegisteredCourseIds(user.id, config.academicYear, config.semester);

        // Build course inputs from registered courses
        const inputs: CourseInput[] = regIds.map((mountId) => {
          const parts = mountId.split('_');
          const code = parts.slice(2).join('_');
          const catalogEntry = COURSE_CATALOG_MOCK.find((c) => c.course.code === code);
          return {
            courseCode: code,
            courseTitle: catalogEntry?.course.title || code,
            credits: catalogEntry?.course.credits || 3,
            quiz: 0,
            midsem: 0,
            exam: 0,
          };
        });
        setCourses(inputs);

        // Calculate current CGPA from all published results
        const results = await fetchStudentResults(user.id);
        let totalPoints = 0;
        let totalCredits = 0;
        results.forEach((r: AcademicResult) => {
          if (r.status === ResultStatus.PUBLISHED || r.status === ResultStatus.APPROVED) {
            const cat = COURSE_CATALOG_MOCK.find((c) => c.course.code === r.courseCode);
            if (cat) {
              const cr = cat.course.credits;
              totalPoints += (GRADE_POINTS[r.grade] || 0) * cr;
              totalCredits += cr;
            }
          }
        });
        setCurrentGpa(totalCredits > 0 ? totalPoints / totalCredits : 0);
      } catch (e) {
        console.error('GPA Predictor load failed:', e);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [user]);

  const updateScore = (index: number, field: 'quiz' | 'midsem' | 'exam', value: number) => {
    setCourses((prev) => {
      const updated = [...prev];
      updated[index] = { ...updated[index], [field]: value };
      return updated;
    });
  };

  const projectedGpa = useMemo(() => {
    let totalPoints = 0;
    let totalCredits = 0;
    courses.forEach((c) => {
      const total = c.quiz + c.midsem + c.exam;
      const grade = scoreToGrade(total);
      totalPoints += GRADE_POINTS[grade] * c.credits;
      totalCredits += c.credits;
    });
    return totalCredits > 0 ? totalPoints / totalCredits : 0;
  }, [courses]);

  const chartData = [
    { name: 'Current CGPA', value: Number(currentGpa.toFixed(2)), fill: '#0ea5e9' },
    { name: 'Projected GPA', value: Number(projectedGpa.toFixed(2)), fill: projectedGpa >= currentGpa ? '#059669' : '#ef4444' },
  ];

  if (loading) {
    return (
      <div className="space-y-6">
        <PageHeader title="GPA Predictor" icon="fa-solid fa-calculator" />
        <div className="animate-pulse space-y-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-20 bg-slate-200 dark:bg-slate-700 rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="GPA Predictor"
        subtitle="Enter expected scores to project your semester GPA"
        icon="fa-solid fa-calculator"
      />

      {courses.length === 0 ? (
        <EmptyState
          icon="fa-solid fa-book-open"
          title="No Registered Courses"
          description="Register for courses first to use the GPA predictor."
        />
      ) : (
        <>
          {/* Chart comparison */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <Card className="lg:col-span-1">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-4">GPA Comparison</h3>
              <ResponsiveContainer width="100%" height={200}>
                <BarChart data={chartData} barSize={48}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                  <YAxis domain={[0, 4]} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="value" radius={[6, 6, 0, 0]}>
                    {chartData.map((entry, idx) => (
                      <Cell key={idx} fill={entry.fill} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
              <div className="flex items-center justify-between mt-4 pt-4 border-t border-slate-100 dark:border-slate-700">
                <div className="text-center">
                  <p className="text-2xl font-bold text-brand-600">{currentGpa.toFixed(2)}</p>
                  <p className="text-[10px] text-slate-400 uppercase tracking-wider">Current</p>
                </div>
                <div className="text-center">
                  <i className={`fa-solid fa-arrow-${projectedGpa >= currentGpa ? 'up text-emerald-500' : 'down text-red-500'} text-lg`} />
                </div>
                <div className="text-center">
                  <p className={`text-2xl font-bold ${projectedGpa >= currentGpa ? 'text-emerald-600' : 'text-red-600'}`}>
                    {projectedGpa.toFixed(2)}
                  </p>
                  <p className="text-[10px] text-slate-400 uppercase tracking-wider">Projected</p>
                </div>
              </div>
            </Card>

            {/* Course score inputs */}
            <div className="lg:col-span-2 space-y-3">
              <div className="hidden md:grid grid-cols-12 gap-2 px-4 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                <div className="col-span-4">Course</div>
                <div className="col-span-2 text-center">Quiz (30)</div>
                <div className="col-span-2 text-center">Midsem (30)</div>
                <div className="col-span-2 text-center">Exam (40)</div>
                <div className="col-span-1 text-center">Total</div>
                <div className="col-span-1 text-center">Grade</div>
              </div>

              {courses.map((c, i) => {
                const total = c.quiz + c.midsem + c.exam;
                const grade = scoreToGrade(total);
                const gp = GRADE_POINTS[grade];
                return (
                  <Card key={c.courseCode} padding="sm">
                    <div className="grid grid-cols-12 gap-2 items-center">
                      <div className="col-span-12 md:col-span-4">
                        <p className="font-medium text-sm text-slate-900 dark:text-white">{c.courseCode}</p>
                        <p className="text-[10px] text-slate-400 truncate">{c.courseTitle} ({c.credits} cr)</p>
                      </div>
                      <div className="col-span-4 md:col-span-2">
                        <label className="text-[10px] text-slate-400 md:hidden">Quiz</label>
                        <input
                          type="number"
                          min={0}
                          max={30}
                          value={c.quiz || ''}
                          onChange={(e) => updateScore(i, 'quiz', Math.min(30, Math.max(0, Number(e.target.value) || 0)))}
                          className="w-full px-2 py-1.5 text-sm text-center rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:outline-none"
                          placeholder="0"
                        />
                      </div>
                      <div className="col-span-4 md:col-span-2">
                        <label className="text-[10px] text-slate-400 md:hidden">Midsem</label>
                        <input
                          type="number"
                          min={0}
                          max={30}
                          value={c.midsem || ''}
                          onChange={(e) => updateScore(i, 'midsem', Math.min(30, Math.max(0, Number(e.target.value) || 0)))}
                          className="w-full px-2 py-1.5 text-sm text-center rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:outline-none"
                          placeholder="0"
                        />
                      </div>
                      <div className="col-span-4 md:col-span-2">
                        <label className="text-[10px] text-slate-400 md:hidden">Exam</label>
                        <input
                          type="number"
                          min={0}
                          max={40}
                          value={c.exam || ''}
                          onChange={(e) => updateScore(i, 'exam', Math.min(40, Math.max(0, Number(e.target.value) || 0)))}
                          className="w-full px-2 py-1.5 text-sm text-center rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 focus:outline-none"
                          placeholder="0"
                        />
                      </div>
                      <div className="col-span-6 md:col-span-1 text-center">
                        <span className="text-sm font-bold text-slate-900 dark:text-white">{total}</span>
                      </div>
                      <div className="col-span-6 md:col-span-1 text-center">
                        <Badge variant={gp >= 3.0 ? 'success' : gp >= 2.0 ? 'info' : gp >= 1.0 ? 'warning' : 'danger'}>
                          {grade}
                        </Badge>
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>
          </div>

          {/* Legend */}
          <Card padding="sm">
            <div className="flex flex-wrap gap-3 text-xs text-slate-500">
              <span className="font-bold text-slate-700 dark:text-slate-300">Grading Scale:</span>
              {GRADE_THRESHOLDS.map((t) => (
                <span key={t.grade}>{t.grade} = {t.min}+</span>
              ))}
            </div>
          </Card>
        </>
      )}
    </div>
  );
};

export default GpaPredictor;
