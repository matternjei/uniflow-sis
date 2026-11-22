import React, { useEffect, useMemo, useState } from 'react';
import { UserRole } from '../types';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import { Badge, Button, Card, EmptyState, PageHeader } from '../components/ui';
import { fetchAcademicConfig, fetchDepartments, fetchProgrammes, getExamRegister } from '../services/dataService';
import type { ExamRegisterResponse } from '../services/api';

const LEVELS = ['100', '200', '300', '400'];

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] || ch));

const studentCourses = (student: any) =>
  (student.registered_courses || student.registeredCourses || []) as Array<{ code: string; title: string }>;

const academicYearOf = (data: ExamRegisterResponse) =>
  (data as any).academic_year || (data as any).academicYear || '';

const buildRegisterHtml = (data: ExamRegisterResponse) => {
  const courses = data.courses || [];
  const students = data.students || [];
  const courseHeaders = courses.map(course => `<th>${escapeHtml(course.code)}<br><span>${escapeHtml(course.title)}</span></th>`).join('');
  const rows = students.map((student, index) => {
    const registeredCodes = new Set(studentCourses(student).map(course => course.code));
    const cells = courses.map(course => `<td class="sign-cell">${registeredCodes.has(course.code) ? '' : '<span class="not-reg">N/R</span>'}</td>`).join('');
    const photoUrl = (student as any).photo_url || (student as any).photoUrl || '';
    const studentName = (student as any).student_name || (student as any).studentName || '';
    const photo = photoUrl
      ? `<img src="${escapeHtml(photoUrl)}" alt="Photo of ${escapeHtml(studentName)}" />`
      : '<div class="no-photo">NO PHOTO</div>';
    return `<tr>
      <td class="sn">${index + 1}</td>
      <td class="photo">${photo}</td>
      <td class="index">${escapeHtml((student as any).student_id || (student as any).studentId || '')}</td>
      <td class="name">${escapeHtml(studentName)}</td>
      ${cells}
    </tr>`;
  }).join('');
  const academicYear = academicYearOf(data);
  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Exam Register ${escapeHtml(academicYear)} Semester ${escapeHtml(data.semester)}</title>
  <style>
    @page { size: A4 landscape; margin: 10mm; }
    body { font-family: Arial, sans-serif; color: #111827; }
    h1 { font-size: 18px; margin: 0 0 4px; text-transform: uppercase; }
    .meta { font-size: 12px; margin-bottom: 12px; }
    table { width: 100%; border-collapse: collapse; table-layout: fixed; }
    th, td { border: 1px solid #111827; padding: 6px; vertical-align: middle; }
    th { font-size: 10px; text-transform: uppercase; background: #f3f4f6; }
    th span { font-size: 8px; font-weight: normal; text-transform: none; }
    .sn { width: 34px; text-align: center; font-weight: bold; }
    .photo { width: 72px; height: 76px; text-align: center; }
    .photo img, .no-photo { width: 58px; height: 58px; object-fit: cover; border: 1px solid #9ca3af; display: inline-flex; align-items: center; justify-content: center; font-size: 8px; font-weight: bold; }
    .index { width: 120px; font-family: monospace; font-weight: bold; }
    .name { width: 180px; font-weight: bold; }
    .sign-cell { height: 68px; min-width: 120px; }
    .not-reg { color: #9ca3af; font-size: 10px; }
  </style>
</head>
<body>
  <h1>Examination Course Registration Signature Register</h1>
  <div class="meta">Academic Year: <strong>${escapeHtml(academicYear)}</strong> &nbsp; Semester: <strong>${escapeHtml(data.semester)}</strong>${data.department ? ` &nbsp; Department: <strong>${escapeHtml(data.department)}</strong>` : ''}</div>
  ${Number(data.summary.heldOff) > 0 ? `<p>${Number(data.summary.heldOff)} student(s) are not on this register because of an exam hold.</p>` : ''}
  <table>
    <thead><tr><th>SN</th><th>Photo</th><th>Index Number</th><th>Student Name</th>${courseHeaders}</tr></thead>
    <tbody>${rows}</tbody>
  </table>
</body>
</html>`;
};

const ExamRegister: React.FC = () => {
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
  const [data, setData] = useState<ExamRegisterResponse | null>(null);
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
      const response = await getExamRegister({
        academicYear,
        semester,
        department: isAdmin ? department || undefined : undefined,
        programme: programme || undefined,
        level: level || undefined,
      });
      setData(response);
    } catch (error: any) {
      showToast(error?.message || 'Failed to load exam register.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (academicYear) void load();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [academicYear, semester]);

  const download = () => {
    if (!data) return;
    const blob = new Blob([buildRegisterHtml(data)], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Exam_Register_${academicYearOf(data).replace('/', '_')}_S${data.semester}.html`;
    link.click();
    URL.revokeObjectURL(url);
  };
  const students = data?.students || [];
  const courses = data?.courses || [];
  const summary = data?.summary || { students: students.length, courses: courses.length, heldOff:0 };

  return (
    <div className="space-y-5 pb-20">
      <PageHeader
        title="Exam Register"
        subtitle="Download a landscape course-signature register for examination verification."
        icon="fa-solid fa-file-signature"
        actions={<Button onClick={download} disabled={!data || students.length === 0} icon="fa-solid fa-download">Download Register</Button>}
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
        <div className="flex items-end">
          <Button onClick={load} loading={loading} fullWidth icon="fa-solid fa-rotate">Load</Button>
        </div>
      </Card>

      {data ? (
        <Card padding="sm" className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#bec9c5]/70 px-4 py-3 dark:border-slate-700">
            <div>
              <h2 className="text-sm font-black uppercase tracking-widest text-slate-700 dark:text-slate-200">Register Preview</h2>
              <p className="text-xs text-slate-500">{summary.students} student(s), {summary.courses} course column(s)</p>
            </div>
            <Badge variant="info">Landscape Export</Badge>
          </div>
          {summary.heldOff > 0 && (
            <p role="status" aria-live="polite" aria-atomic="true" className="px-4 py-3 text-sm text-slate-600 dark:text-slate-300">
              {`${summary.heldOff} student(s) are not on this register because of an exam hold.`}
            </p>
          )}
          {students.length === 0 ? (
            <div className="p-8">
              <EmptyState icon="fa-solid fa-file-circle-xmark" title="No registered students" description="No course registrations matched the selected filters." />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] text-left text-xs">
                <thead className="bg-[#f1f8f7] uppercase tracking-wider text-slate-500 dark:bg-slate-900/50">
                  <tr>
                    <th className="px-3 py-3">SN</th>
                    <th className="px-3 py-3">Photo</th>
                    <th className="px-3 py-3">Index Number</th>
                    <th className="px-3 py-3">Student Name</th>
                    {courses.map(course => <th key={course.code} className="min-w-32 px-3 py-3">{course.code}</th>)}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#bec9c5]/60 dark:divide-slate-700">
                  {students.map((student, index) => {
                    const registeredCodes = new Set(studentCourses(student).map(course => course.code));
                    const studentName = (student as any).student_name || (student as any).studentName || '';
                    const studentId = (student as any).student_id || (student as any).studentId || '';
                    const photoUrl = (student as any).photo_url || (student as any).photoUrl || '';
                    return (
                      <tr key={studentId} className="align-middle">
                        <td className="px-3 py-3 font-bold">{index + 1}</td>
                        <td className="px-3 py-3">
                          {photoUrl ? (
                            <img src={photoUrl} alt="" className="h-12 w-12 rounded object-cover" />
                          ) : (
                            <div className="flex h-12 w-12 items-center justify-center rounded border border-[#bec9c5] text-[9px] font-black text-slate-400">NO PHOTO</div>
                          )}
                        </td>
                        <td className="px-3 py-3 font-mono font-bold">{studentId}</td>
                        <td className="px-3 py-3 font-bold">{studentName}</td>
                        {courses.map(course => (
                          <td key={course.code} className="h-14 min-w-32 border-l border-[#bec9c5]/60 px-3 py-3 text-slate-400">
                            {registeredCodes.has(course.code) ? 'Signature box' : 'N/R'}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : null}
    </div>
  );
};

export default ExamRegister;
