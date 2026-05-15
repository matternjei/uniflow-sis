import React, { useEffect, useMemo, useState } from 'react';
import { UserRole } from '../types';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import { Badge, Button, Card, EmptyState, PageHeader } from '../components/ui';
import { fetchAcademicConfig, fetchDepartments, fetchProgrammes, getRegistrationCompleteness } from '../services/dataService';
import type { RegistrationCompletenessResponse, RegistrationCompletenessStudent } from '../services/api';

const LEVELS = ['100', '200', '300', '400'];

const courseList = (courses: Array<{ code: string; title: string }> = []) => {
  const labels = Array.from(new Set(courses.map(course => `${course.code} - ${course.title}`)));
  return labels.length ? labels.join(', ') : 'None';
};

const rowCourses = (
  row: RegistrationCompletenessStudent,
  snakeKey: 'registered_courses' | 'missing_courses' | 'setup_gaps',
  camelKey: 'registeredCourses' | 'missingCourses' | 'setupGaps',
) => ((row as any)[snakeKey] || (row as any)[camelKey] || []) as Array<{ code: string; title: string }>;

const rowText = (
  row: RegistrationCompletenessStudent,
  snakeKey: string,
  camelKey: string,
) => String((row as any)[snakeKey] || (row as any)[camelKey] || '');

const StudentTable: React.FC<{
  title: string;
  rows: RegistrationCompletenessStudent[];
  kind: 'complete' | 'incomplete';
}> = ({ title, rows, kind }) => (
  <Card padding="sm" className="overflow-hidden">
    <div className="flex items-center justify-between gap-3 border-b border-[#bec9c5]/70 px-4 py-3 dark:border-slate-700">
      <div>
        <h2 className="text-sm font-black uppercase tracking-widest text-slate-700 dark:text-slate-200">{title}</h2>
        <p className="text-xs text-slate-500">{rows.length} student{rows.length === 1 ? '' : 's'}</p>
      </div>
      <Badge variant={kind === 'complete' ? 'success' : 'warning'}>{kind === 'complete' ? 'Registered' : 'Unregistered'}</Badge>
    </div>
    {rows.length === 0 ? (
      <div className="p-8">
        <EmptyState icon="fa-solid fa-users" title="No students" description="No students matched the selected filters." />
      </div>
    ) : (
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-[#f1f8f7] text-xs uppercase tracking-wider text-slate-500 dark:bg-slate-900/50">
            <tr>
              <th className="px-4 py-3">Student</th>
              <th className="px-4 py-3">Programme</th>
              <th className="px-4 py-3">Level</th>
              <th className="px-4 py-3">Registered Courses</th>
              {kind === 'incomplete' && <th className="px-4 py-3">Missing Required Courses</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#bec9c5]/60 dark:divide-slate-700">
            {rows.map(row => (
              <tr key={rowText(row, 'student_id', 'studentId')} className="align-top hover:bg-[#f1f8f7]/70 dark:hover:bg-slate-800/40">
                <td className="px-4 py-3">
                  <p className="font-bold text-slate-900 dark:text-white">{rowText(row, 'student_name', 'studentName')}</p>
                  <p className="font-mono text-xs text-slate-500">{rowText(row, 'student_id', 'studentId')}</p>
                </td>
                <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{rowText(row, 'programme_name', 'programmeName')}</td>
                <td className="px-4 py-3 font-bold">{row.level}</td>
                <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">{courseList(rowCourses(row, 'registered_courses', 'registeredCourses'))}</td>
                {kind === 'incomplete' && (
                  <td className="px-4 py-3 text-xs text-amber-700 dark:text-amber-300">
                    {courseList([
                      ...rowCourses(row, 'missing_courses', 'missingCourses'),
                      ...rowCourses(row, 'setup_gaps', 'setupGaps'),
                    ])}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )}
  </Card>
);

const RegistrationStatus: React.FC = () => {
  const { user } = useAuth();
  const { showToast } = useToast();
  const isAdmin = user?.role === UserRole.ADMIN;
  const [academicYear, setAcademicYear] = useState('');
  const [semester, setSemester] = useState('1');
  const [department, setDepartment] = useState('');
  const [programme, setProgramme] = useState('');
  const [level, setLevel] = useState('');
  const [departments, setDepartments] = useState<any[]>([]);
  const [programmes, setProgrammes] = useState<any[]>([]);
  const [data, setData] = useState<RegistrationCompletenessResponse | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    Promise.all([
      fetchAcademicConfig().catch(() => null),
      fetchDepartments().catch(() => []),
      fetchProgrammes().catch(() => []),
    ]).then(([cfg, deptRows, progRows]) => {
      if (cfg) {
        setAcademicYear((cfg as any).academicYear || (cfg as any).academic_year || '');
        setSemester(String((cfg as any).semester || '1'));
      }
      setDepartments(deptRows as any[]);
      setProgrammes(progRows as any[]);
    });
  }, []);

  const filteredProgrammes = useMemo(() => {
    if (!department || !isAdmin) return programmes;
    const selectedProgrammeUnit = programmes.find((p: any) => p.name === department);
    if (selectedProgrammeUnit) return [selectedProgrammeUnit];
    return programmes.filter((p: any) => {
      const deptName = p.departmentName || p.department_name || p.department?.name || '';
      const deptId = String(p.department || p.departmentId || p.department_id || '');
      return deptName === department || deptId === department;
    });
  }, [department, programmes, isAdmin]);

  const load = async () => {
    if (!academicYear || !semester) return;
    setLoading(true);
    try {
      const response = await getRegistrationCompleteness({
        academicYear,
        semester,
        department: isAdmin ? department || undefined : undefined,
        programme: programme || undefined,
        level: level || undefined,
      });
      setData(response);
    } catch (error: any) {
      showToast(error?.message || 'Failed to load registration status.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (academicYear) void load();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [academicYear, semester]);

  return (
    <div className="space-y-5 pb-20">
      <PageHeader
        title="Registration Status"
        subtitle="Verify required-course registration completeness by cohort."
        icon="fa-solid fa-list-check"
        actions={<Button onClick={load} loading={loading} icon="fa-solid fa-rotate">Refresh</Button>}
      />

      <Card padding="sm" className="grid grid-cols-1 gap-3 md:grid-cols-5">
        <label className="text-xs font-bold uppercase text-slate-500">
          Academic Year
          <input value={academicYear} onChange={e => setAcademicYear(e.target.value)} className="mt-1 w-full rounded-xl border border-[#bec9c5] bg-white px-3 py-2 text-sm normal-case dark:border-slate-700 dark:bg-slate-900" />
        </label>
        <label className="text-xs font-bold uppercase text-slate-500">
          Semester
          <select value={semester} onChange={e => setSemester(e.target.value)} className="mt-1 w-full rounded-xl border border-[#bec9c5] bg-white px-3 py-2 text-sm normal-case dark:border-slate-700 dark:bg-slate-900">
            <option value="1">Semester 1</option>
            <option value="2">Semester 2</option>
          </select>
        </label>
        {isAdmin && (
          <label className="text-xs font-bold uppercase text-slate-500">
            Department / Programme Unit
            <select
              value={department}
              onChange={e => {
                setDepartment(e.target.value);
                setProgramme('');
              }}
              className="mt-1 w-full rounded-xl border border-[#bec9c5] bg-white px-3 py-2 text-sm normal-case dark:border-slate-700 dark:bg-slate-900"
            >
              <option value="">All departments</option>
              <optgroup label="Departments">
                {departments.map((d: any) => <option key={d.id || d.code} value={d.name}>{d.name}</option>)}
              </optgroup>
              <optgroup label="Programme units">
                {programmes.map((p: any) => <option key={`programme-${p.id}`} value={p.name}>{p.name}</option>)}
              </optgroup>
            </select>
          </label>
        )}
        <label className="text-xs font-bold uppercase text-slate-500">
          Programme
          <select value={programme} onChange={e => setProgramme(e.target.value)} className="mt-1 w-full rounded-xl border border-[#bec9c5] bg-white px-3 py-2 text-sm normal-case dark:border-slate-700 dark:bg-slate-900">
            <option value="">All programmes</option>
            {filteredProgrammes.map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label className="text-xs font-bold uppercase text-slate-500">
          Level
          <select value={level} onChange={e => setLevel(e.target.value)} className="mt-1 w-full rounded-xl border border-[#bec9c5] bg-white px-3 py-2 text-sm normal-case dark:border-slate-700 dark:bg-slate-900">
            <option value="">All levels</option>
            {LEVELS.map(value => <option key={value} value={value}>{value}</option>)}
          </select>
        </label>
      </Card>

      {data && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <StudentTable title="Registered Students" rows={data.complete || []} kind="complete" />
          <StudentTable title="Unregistered Students" rows={data.incomplete || []} kind="incomplete" />
        </div>
      )}
    </div>
  );
};

export default RegistrationStatus;
