import React, { useState, useEffect, useMemo } from 'react';
import { CourseOffering, CourseType, User, UserRole } from '../types';
import { fetchCourses, fetchStaffUsers } from '../services/firebaseService';
import { mountCourseInstance, assignTutorToMountedCourse, unmountCourseInstance, fetchMountedInstances } from '../services/courseService';
import { Badge, Button, Input } from './ui';

interface MountedCourse {
  id: string;
  academicYear: string;
  semester: string;
  courseId: string;
  courseCode?: string;
  type: CourseType;
  tutorId: string;
  programmeId?: string;
  status: string;
}

const CURRENT_YEAR = '2025/2026';
const SEMESTERS = ['1', '2'];
const COURSE_TYPES: CourseType[] = ['CORE', 'ELECTIVE'];

const AdminCourseMounting: React.FC = () => {
  const [mounted, setMounted] = useState<MountedCourse[]>([]);
  const [catalog, setCatalog] = useState<CourseOffering[]>([]);
  const [staff, setStaff] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);

  // Mount form
  const [year, setYear] = useState(CURRENT_YEAR);
  const [semester, setSemester] = useState('1');
  const [selectedCourse, setSelectedCourse] = useState('');
  const [courseType, setCourseType] = useState<CourseType>('CORE');
  const [selectedTutor, setSelectedTutor] = useState('');
  const [mounting, setMounting] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');

  // Filter
  const [filterSem, setFilterSem] = useState('ALL');
  const [search, setSearch] = useState('');

  const loadData = async () => {
    setLoading(true);
    try {
      const [mountedData, catalogData, staffData] = await Promise.all([
        fetchMountedInstances(),
        fetchCourses(),
        fetchStaffUsers(),
      ]);
      setMounted(mountedData);
      setCatalog(catalogData);
      setStaff(staffData);
    } catch (e) {
      console.error('Failed to load course mounting data:', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadData(); }, []);

  const staffMap = useMemo(() => new Map(staff.map(s => [s.id, s.name])), [staff]);
  const catalogMap = useMemo(() => new Map(catalog.map(c => [c.id, c])), [catalog]);

  const filteredMounted = useMemo(() => {
    let result = mounted;
    if (filterSem !== 'ALL') result = result.filter(m => m.semester === filterSem);
    if (search) {
      const s = search.toLowerCase();
      result = result.filter(m => {
        const cat = catalogMap.get(m.courseId);
        const code = cat?.course?.code || m.courseCode || m.courseId;
        const title = cat?.course?.title || '';
        return code.toLowerCase().includes(s) || title.toLowerCase().includes(s) || m.id.toLowerCase().includes(s);
      });
    }
    return result.sort((a, b) => a.id.localeCompare(b.id));
  }, [mounted, filterSem, search, catalogMap]);

  const handleMount = async () => {
    if (!selectedCourse) return;
    setMounting(true);
    setSuccessMsg('');
    try {
      await mountCourseInstance(year, semester, selectedCourse, courseType, selectedTutor);
      setSuccessMsg('Course mounted successfully!');
      setSelectedCourse('');
      setSelectedTutor('');
      await loadData();
      setTimeout(() => setSuccessMsg(''), 3000);
    } catch (e: any) {
      console.error('Mount failed:', e);
      setSuccessMsg('');
    } finally {
      setMounting(false);
    }
  };

  const handleAssignTutor = async (mountId: string, tutorId: string) => {
    try {
      await assignTutorToMountedCourse(mountId, tutorId);
      setMounted(prev => prev.map(m => m.id === mountId ? { ...m, tutorId } : m));
    } catch (e) {
      console.error('Assign tutor failed:', e);
    }
  };

  const handleUnmount = async (mountId: string) => {
    if (!window.confirm(`Unmount ${mountId}? This will remove the course from this semester.`)) return;
    try {
      await unmountCourseInstance(mountId);
      setMounted(prev => prev.filter(m => m.id !== mountId));
    } catch (e) {
      console.error('Unmount failed:', e);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <i className="fa-solid fa-spinner fa-spin text-2xl text-brand-500 mr-3"></i>
        <span className="text-slate-500">Loading course data...</span>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Mount New Course */}
      <div>
        <h2 className="text-lg font-bold text-slate-900 dark:text-white mb-1">Mount Course to Semester</h2>
        <p className="text-sm text-slate-500 mb-4">Select a course from the catalog and assign it to an academic year and semester.</p>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-bold text-slate-500 uppercase mb-1.5">Academic Year</label>
            <select
              value={year}
              onChange={e => setYear(e.target.value)}
              className="w-full px-3 py-2.5 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-brand-500 focus:border-transparent"
            >
              <option value="2024/2025">2024/2025</option>
              <option value="2025/2026">2025/2026</option>
              <option value="2026/2027">2026/2027</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-500 uppercase mb-1.5">Semester</label>
            <select
              value={semester}
              onChange={e => setSemester(e.target.value)}
              className="w-full px-3 py-2.5 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-brand-500 focus:border-transparent"
            >
              {SEMESTERS.map(s => <option key={s} value={s}>Semester {s}</option>)}
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-500 uppercase mb-1.5">Course Type</label>
            <select
              value={courseType}
              onChange={e => setCourseType(e.target.value as CourseType)}
              className="w-full px-3 py-2.5 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-brand-500 focus:border-transparent"
            >
              {COURSE_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-bold text-slate-500 uppercase mb-1.5">Course</label>
            <select
              value={selectedCourse}
              onChange={e => setSelectedCourse(e.target.value)}
              className="w-full px-3 py-2.5 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-brand-500 focus:border-transparent"
            >
              <option value="">— Select a course —</option>
              {catalog.map(c => (
                <option key={c.id} value={c.id}>
                  {c.course?.code || c.id} — {c.course?.title || 'Untitled'}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-500 uppercase mb-1.5">Assign Tutor (optional)</label>
            <select
              value={selectedTutor}
              onChange={e => setSelectedTutor(e.target.value)}
              className="w-full px-3 py-2.5 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm focus:ring-2 focus:ring-brand-500 focus:border-transparent"
            >
              <option value="">— No tutor —</option>
              {staff.filter(s => s.role === UserRole.TUTOR || s.role === UserRole.HOD).map(s => (
                <option key={s.id} value={s.id}>{s.name} ({s.role})</option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-4 flex items-center gap-4">
          <Button
            variant="primary"
            onClick={handleMount}
            disabled={!selectedCourse || mounting}
            loading={mounting}
            icon="fa-solid fa-plus"
          >
            Mount Course
          </Button>
          {successMsg && <Badge variant="success"><i className="fa-solid fa-check-circle mr-1"></i>{successMsg}</Badge>}
        </div>
      </div>

      {/* Mounted Courses List */}
      <div>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            Mounted Courses
            <span className="ml-2 text-sm font-normal text-slate-500">({filteredMounted.length})</span>
          </h2>
          <div className="flex items-center gap-3">
            <select
              value={filterSem}
              onChange={e => setFilterSem(e.target.value)}
              className="px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm"
            >
              <option value="ALL">All Semesters</option>
              {SEMESTERS.map(s => <option key={s} value={s}>Semester {s}</option>)}
            </select>
            <input
              type="text"
              placeholder="Search courses..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-800 text-slate-900 dark:text-white text-sm placeholder:text-slate-400 w-48"
            />
          </div>
        </div>

        {filteredMounted.length === 0 ? (
          <div className="text-center py-12 text-slate-400">
            <i className="fa-solid fa-inbox text-4xl mb-3"></i>
            <p className="text-sm">No mounted courses found. Use the form above to mount courses.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-700 text-left">
                  <th className="pb-3 pr-4 font-bold text-slate-500 uppercase text-xs">Course</th>
                  <th className="pb-3 pr-4 font-bold text-slate-500 uppercase text-xs">Year</th>
                  <th className="pb-3 pr-4 font-bold text-slate-500 uppercase text-xs">Sem</th>
                  <th className="pb-3 pr-4 font-bold text-slate-500 uppercase text-xs">Type</th>
                  <th className="pb-3 pr-4 font-bold text-slate-500 uppercase text-xs">Tutor</th>
                  <th className="pb-3 font-bold text-slate-500 uppercase text-xs">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredMounted.map(m => {
                  const cat = catalogMap.get(m.courseId);
                  const code = cat?.course?.code || m.courseCode || m.courseId;
                  const title = cat?.course?.title || '';
                  return (
                    <tr key={m.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                      <td className="py-3 pr-4">
                        <div className="font-semibold text-slate-900 dark:text-white">{code}</div>
                        {title && <div className="text-xs text-slate-500 truncate max-w-[200px]">{title}</div>}
                      </td>
                      <td className="py-3 pr-4 text-slate-600 dark:text-slate-400">{m.academicYear}</td>
                      <td className="py-3 pr-4"><Badge variant="info" size="sm">Sem {m.semester}</Badge></td>
                      <td className="py-3 pr-4"><Badge variant={m.type === 'CORE' ? 'primary' : 'warning'} size="sm">{m.type}</Badge></td>
                      <td className="py-3 pr-4">
                        <select
                          value={m.tutorId || ''}
                          onChange={e => handleAssignTutor(m.id, e.target.value)}
                          className="px-2 py-1.5 border border-slate-300 dark:border-slate-600 rounded bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white max-w-[160px]"
                        >
                          <option value="">Unassigned</option>
                          {staff.filter(s => s.role === UserRole.TUTOR || s.role === UserRole.HOD).map(s => (
                            <option key={s.id} value={s.id}>{s.name}</option>
                          ))}
                        </select>
                      </td>
                      <td className="py-3">
                        <button
                          onClick={() => handleUnmount(m.id)}
                          className="p-1.5 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded cursor-pointer"
                          title="Unmount"
                        >
                          <i className="fa-solid fa-trash-can text-xs"></i>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

export default AdminCourseMounting;
