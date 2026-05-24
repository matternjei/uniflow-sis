import React, { useCallback, useMemo, useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import { UserRole, CourseOffering, CourseType } from '../types';
import { Navigate } from 'react-router-dom';
import {
    getAllCourses,
    addCourse,
    updateCourse,
    deleteCourse,
    fetchDepartments,
    fetchProgrammeCourses,
    fetchProgrammes,
    seedCoursesCatalog,
} from '../services/dataService';
import { Department, Programme, ProgrammeCourse } from '../types';
import { PageHeader, Badge, Button, Card, Modal, EmptyState, Skeleton, ConfirmDialog } from '../components/ui';
import { useDebouncedValue } from '../hooks/useDebouncedValue';

interface CourseForm {
  code: string;
  title: string;
  credits: number;
  department: string;
  type: CourseType;
  description: string;
}

const EMPTY_FORM: CourseForm = {
  code: '',
  title: '',
  credits: 3,
  department: 'Nursing',
  type: 'CORE',
  description: ''
};

export const COURSE_CATALOG_PAGE_SIZE = 25;

export function buildCourseProgrammeMap(
  programmeCourses: ProgrammeCourse[],
  programmes: Programme[],
): Record<string, string[]> {
  const programmeNameById = new Map(programmes.map(programme => [String(programme.id), programme.name]));
  const tagsByCourse: Record<string, Set<string>> = {};

  for (const mapping of programmeCourses) {
    const courseId = String(mapping.courseId || '');
    if (!courseId) continue;
    const programmeName = programmeNameById.get(String(mapping.programmeId)) ?? `Programme ${mapping.programmeId}`;
    const tag = `${programmeName} · L${mapping.levelId}/S${mapping.semesterNumber}`;
    if (!tagsByCourse[courseId]) tagsByCourse[courseId] = new Set<string>();
    tagsByCourse[courseId].add(tag);
  }

  return Object.fromEntries(
    Object.entries(tagsByCourse).map(([courseId, tags]) => [courseId, Array.from(tags).sort()]),
  );
}

export function filterCourseCatalog(
  courses: CourseOffering[],
  search: string,
  courseProgrammeMap: Record<string, string[]> = {},
): CourseOffering[] {
  const query = search.trim().toLowerCase();
  if (!query) return courses;
  return courses.filter(c => {
    const programmeText = (courseProgrammeMap[String(c.id)] ?? []).join(' ').toLowerCase();
    return (
      c.course.code.toLowerCase().includes(query) ||
      c.course.title.toLowerCase().includes(query) ||
      c.course.department.toLowerCase().includes(query) ||
      programmeText.includes(query)
    );
  });
}

export function paginateCourseCatalog(courses: CourseOffering[], page: number, pageSize = COURSE_CATALOG_PAGE_SIZE) {
  const totalPages = Math.max(1, Math.ceil(courses.length / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  return {
    totalPages,
    safePage,
    visibleCourses: courses.slice((safePage - 1) * pageSize, safePage * pageSize),
  };
}

const CourseCatalog: React.FC = () => {
  const { user, isLoading: authLoading } = useAuth();
  const { showToast } = useToast();
  const [courses, setCourses] = useState<CourseOffering[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasLoadedData, setHasLoadedData] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [editingCourse, setEditingCourse] = useState<CourseOffering | null>(null);
  const [form, setForm] = useState<CourseForm>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 300);
  const [page, setPage] = useState(1);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [programmes, setProgrammes] = useState<Programme[]>([]);
  const [programmeCourses, setProgrammeCourses] = useState<ProgrammeCourse[]>([]);
  const [pendingAction, setPendingAction] = useState<(() => void) | null>(null);
  const [confirmConfig, setConfirmConfig] = useState<{title: string; message: string; variant: 'danger' | 'warning' | 'info'} | null>(null);

  const canManageCatalog = user?.role === UserRole.ADMIN;

  const load = useCallback(async () => {
    if (!canManageCatalog) return;
    try {
      setLoading(true);
      setLoadError(null);
      const departmentsPromise = fetchDepartments();
      const programmesPromise = fetchProgrammes();
      const programmeCoursesPromise = fetchProgrammeCourses();
      await seedCoursesCatalog();
      const [data, depts, programmeRows, programmeCourseRows] = await Promise.all([
        getAllCourses(),
        departmentsPromise,
        programmesPromise,
        programmeCoursesPromise,
      ]);
      setCourses(data.sort((a, b) => a.course.code.localeCompare(b.course.code)));
      setDepartments(depts);
      setProgrammes(programmeRows);
      setProgrammeCourses(programmeCourseRows);
      setHasLoadedData(true);
    } catch (err) {
      console.error('Failed to load course catalog:', err);
      setLoadError('Failed to load course catalog.');
      showToast('Failed to load course catalog.', 'error');
    } finally {
      setLoading(false);
    }
  }, [canManageCatalog, showToast]);

  useEffect(() => {
    if (!authLoading && canManageCatalog) {
      load();
    }
  }, [authLoading, canManageCatalog, load]);

  const openModal = (course?: CourseOffering) => {
    if (course) {
      setEditingCourse(course);
      setForm({
        code: course.course.code,
        title: course.course.title,
        credits: course.course.credits,
        department: course.course.department,
        type: course.type,
        description: course.course.description || ''
      });
    } else {
      setEditingCourse(null);
      setForm({ ...EMPTY_FORM, department: departments[0]?.name ?? '' });
    }
    setShowModal(true);
  };

  const handleSave = async () => {
    if (!form.code.trim() || !form.title.trim()) {
      showToast('Course code and title are required.', 'warning');
      return;
    }
    setSaving(true);
    const courseId = editingCourse?.id || `c_${form.code.replace(/\s/g, '')}`;
    // Flat payload for Django CourseSerializer
    const courseData = {
      code: form.code.trim().toUpperCase(),
      title: form.title.trim(),
      credits: form.credits,
      department: form.department.trim(),
      description: form.description.trim() || '',
    };
    // Local state uses CourseOffering shape for UI consistency
    const courseOffering: CourseOffering = {
      id: courseId,
      course: courseData,
      tutorId: '',
      tutorName: 'Unassigned',
      semester: '1',
      year: new Date().getFullYear(),
      enrolled: 0,
      capacity: 120,
      schedule: '',
      type: form.type
    };
    try {
      if (editingCourse) {
        await updateCourse(courseId, courseData);
        setCourses(prev => prev.map(c => c.id === courseId ? courseOffering : c).sort((a, b) => a.course.code.localeCompare(b.course.code)));
      } else {
        await addCourse(courseData);
        setCourses(prev => [...prev, courseOffering].sort((a, b) => a.course.code.localeCompare(b.course.code)));
      }
      setShowModal(false);
    } catch (err) {
      console.error('Failed to save course:', err);
      showToast('Failed to save course. Please try again.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = (course: CourseOffering) => {
    setPendingAction(() => async () => {
      try {
        await deleteCourse(course.id);
        setCourses(prev => prev.filter(c => c.id !== course.id));
      } catch (err) {
        console.error('Failed to delete course:', err);
        showToast('Failed to delete course.', 'error');
      }
    });
    setConfirmConfig({ title: 'Delete Course', message: `Delete "${course.course.code} — ${course.course.title}"? This cannot be undone.`, variant: 'danger' });
  };

  const courseProgrammeMap = useMemo(
    () => buildCourseProgrammeMap(programmeCourses, programmes),
    [programmeCourses, programmes],
  );
  const programmeMappedCount = useMemo(
    () => new Set(programmeCourses.map(mapping => String(mapping.courseId))).size,
    [programmeCourses],
  );
  const filtered = useMemo(
    () => filterCourseCatalog(courses, debouncedSearch, courseProgrammeMap),
    [courseProgrammeMap, courses, debouncedSearch],
  );
  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, courses.length]);
  const { totalPages, safePage, visibleCourses } = useMemo(
    () => paginateCourseCatalog(filtered, page),
    [filtered, page],
  );

  if (!authLoading && !canManageCatalog) {
    return <Navigate to="/" replace />;
  }

  if ((authLoading || loading) && !hasLoadedData) {
    return (
      <div className="space-y-5 pb-20">
        <PageHeader
          title="Course Catalog"
          subtitle="Loading courses..."
        />
        <Card padding="none" variant="panel">
          <div className="p-4 border-b border-[#bec9c5]/60 dark:border-slate-700">
            <Skeleton variant="rectangular" width="100%" height="40px" className="max-w-sm rounded-xl" />
          </div>
          <div className="p-4 space-y-3">
            {[0, 1, 2, 3, 4].map((row) => (
              <div key={row} className="grid grid-cols-6 gap-4">
                {[0, 1, 2, 3, 4, 5].map((cell) => (
                  <Skeleton key={cell} variant="text" width={cell === 1 ? '90%' : '70%'} />
                ))}
              </div>
            ))}
          </div>
        </Card>
      </div>
    );
  }

  if (loadError && !hasLoadedData) {
    return (
      <div className="space-y-5 pb-20">
        <PageHeader title="Course Catalog" subtitle="Course catalog could not be loaded." />
        <Card>
          <div className="flex flex-col items-center justify-center gap-3 py-16 text-center">
            <i className="fa-solid fa-triangle-exclamation text-2xl text-red-500" />
            <p className="text-sm text-slate-600 dark:text-slate-300">{loadError}</p>
            <Button variant="secondary" onClick={load} icon="fa-solid fa-rotate-right">
              Retry
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-20">
      <PageHeader
        title="Course Catalog"
        subtitle={`${courses.length} course${courses.length !== 1 ? 's' : ''} in the system · ${programmeMappedCount} mapped to programme curricula.`}
        actions={
          <div className="flex items-center gap-3">
            {loading && (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500">
                <i className="fa-solid fa-spinner fa-spin text-brand-600" aria-hidden="true" />
                Refreshing
              </span>
            )}
            <Button variant="primary" icon={<i className="fa-solid fa-plus"></i>} onClick={() => openModal()}>
              Add Course
            </Button>
          </div>
        }
      />

      {loadError && hasLoadedData && (
        <Card className="border-red-200 bg-red-50 dark:border-red-900/60 dark:bg-red-950/20">
          <div className="flex items-center justify-between gap-3 text-sm text-red-700 dark:text-red-300">
            <span>{loadError}</span>
            <button type="button" className="font-semibold underline" onClick={load}>Retry</button>
          </div>
        </Card>
      )}

      <Card padding="none" variant="panel">
        <div className="p-4 border-b border-[#bec9c5]/60 dark:border-slate-700">
            <input
              type="text"
              placeholder="Search by code, title, department, or programme..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="w-full max-w-sm px-3 py-2 rounded-xl border border-[#bec9c5] dark:border-slate-700 bg-[#f1f8f7] dark:bg-slate-900 text-slate-900 dark:text-white text-sm"
          />
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            title={search ? 'No courses match your search.' : 'No courses in catalog. Click Add Course to begin.'}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#f1f8f7] dark:bg-slate-900/50 text-slate-500 dark:text-slate-400 font-medium">
                <tr>
                  <th className="px-6 py-4">Code</th>
                    <th className="px-6 py-4">Title</th>
                    <th className="px-6 py-4">Department</th>
                    <th className="px-6 py-4">Programmes</th>
                    <th className="px-6 py-4 text-center">Credits</th>
                    <th className="px-6 py-4 text-center">Type</th>
                  <th className="px-6 py-4 text-right">Actions</th>
                </tr>
              </thead>
                <tbody className="divide-y divide-[#bec9c5]/50 dark:divide-slate-700">
                {visibleCourses.map(course => (
                  <tr key={course.id} className="hover:bg-[#f1f8f7]/80 dark:hover:bg-slate-800/50">
                      <td className="px-6 py-4 font-mono font-bold text-slate-700 dark:text-slate-300">{course.course.code}</td>
                      <td className="px-6 py-4 text-slate-900 dark:text-white">{course.course.title}</td>
                      <td className="px-6 py-4 text-slate-600 dark:text-slate-400">{course.course.department}</td>
                      <td className="px-6 py-4">
                        <div className="flex max-w-md flex-wrap gap-1.5">
                          {(courseProgrammeMap[String(course.id)] ?? []).length > 0 ? (
                            (courseProgrammeMap[String(course.id)] ?? []).map(tag => (
                              <span
                                key={tag}
                                className="inline-flex items-center rounded-full border border-brand-200 bg-brand-50 px-2 py-0.5 text-[11px] font-semibold text-brand-800 dark:border-brand-900/60 dark:bg-brand-950/30 dark:text-brand-200"
                              >
                                {tag}
                              </span>
                            ))
                          ) : (
                            <span className="text-xs text-slate-400">Not mapped</span>
                          )}
                        </div>
                      </td>
                      <td className="px-6 py-4 text-center">{course.course.credits}</td>
                    <td className="px-6 py-4 text-center">
                      <Badge variant={course.type === 'CORE' ? 'danger' : 'neutral'} size="sm">
                        {course.type}
                      </Badge>
                    </td>
                    <td className="px-6 py-4 text-right flex gap-2 justify-end">
                      <Button variant="outline" size="sm" icon={<i className="fa-solid fa-pen"></i>} onClick={() => openModal(course)}>Edit</Button>
                      <Button variant="danger" size="sm" icon={<i className="fa-solid fa-trash"></i>} onClick={() => handleDelete(course)}>Delete</Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {filtered.length > COURSE_CATALOG_PAGE_SIZE && (
                <div className="flex items-center justify-between border-t border-[#bec9c5]/50 px-4 py-3 text-xs text-slate-500 dark:border-slate-700">
                  <span>
                    Showing {(safePage - 1) * COURSE_CATALOG_PAGE_SIZE + 1}-{Math.min(safePage * COURSE_CATALOG_PAGE_SIZE, filtered.length)} of {filtered.length}
                  </span>
                <div className="flex items-center gap-2">
                  <Button variant="ghost" size="sm" onClick={() => setPage(p => Math.max(1, p - 1))} disabled={safePage <= 1}>
                    Previous
                  </Button>
                  <span className="font-semibold text-slate-700 dark:text-slate-200">Page {safePage} / {totalPages}</span>
                  <Button variant="ghost" size="sm" onClick={() => setPage(p => Math.min(totalPages, p + 1))} disabled={safePage >= totalPages}>
                    Next
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </Card>

      {/* Add / Edit Modal */}
      <Modal
        isOpen={showModal}
        onClose={() => setShowModal(false)}
        title={editingCourse ? 'Edit Course' : 'Add Course'}
        size="md"
        footer={
          <div className="flex gap-3 justify-end">
            <Button variant="secondary" onClick={() => setShowModal(false)}>Cancel</Button>
            <Button variant="primary" onClick={handleSave} loading={saving}>
              {editingCourse ? 'Save Changes' : 'Add Course'}
            </Button>
          </div>
        }
      >
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Course Code</label>
                  <input
                    value={form.code}
                    onChange={e => setForm({ ...form, code: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-[#bec9c5] dark:border-slate-700 bg-[#f1f8f7] dark:bg-slate-800 text-slate-900 dark:text-white text-sm font-mono"
                    placeholder="e.g. NSG 101"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Credits</label>
                  <input
                    type="number" min={1} max={6}
                    value={form.credits}
                    onChange={e => setForm({ ...form, credits: parseInt(e.target.value) || 1 })}
                    className="w-full px-3 py-2 rounded-xl border border-[#bec9c5] dark:border-slate-700 bg-[#f1f8f7] dark:bg-slate-800 text-slate-900 dark:text-white text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Title</label>
                <input
                  value={form.title}
                  onChange={e => setForm({ ...form, title: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-[#bec9c5] dark:border-slate-700 bg-[#f1f8f7] dark:bg-slate-800 text-slate-900 dark:text-white text-sm"
                  placeholder="Full course title"
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Department</label>
                  <select
                    value={form.department}
                    onChange={e => setForm({ ...form, department: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-[#bec9c5] dark:border-slate-700 bg-[#f1f8f7] dark:bg-slate-800 text-slate-900 dark:text-white text-sm"
                  >
                    <option value="">-- Select Department --</option>
                    {departments.map(d => (
                      <option key={d.id} value={d.name}>{d.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Type</label>
                  <select
                    value={form.type}
                    onChange={e => setForm({ ...form, type: e.target.value as CourseType })}
                    className="w-full px-3 py-2 rounded-xl border border-[#bec9c5] dark:border-slate-700 bg-[#f1f8f7] dark:bg-slate-800 text-slate-900 dark:text-white text-sm"
                  >
                    <option value="CORE">Core</option>
                    <option value="ELECTIVE">Elective</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Description (optional)</label>
                <textarea
                  value={form.description}
                  onChange={e => setForm({ ...form, description: e.target.value })}
                  rows={2}
                  className="w-full px-3 py-2 rounded-xl border border-[#bec9c5] dark:border-slate-700 bg-[#f1f8f7] dark:bg-slate-800 text-slate-900 dark:text-white text-sm resize-none"
                />
              </div>
            </div>
      </Modal>
      <ConfirmDialog
        isOpen={!!confirmConfig}
        onConfirm={() => { pendingAction?.(); setPendingAction(null); setConfirmConfig(null); }}
        onCancel={() => { setPendingAction(null); setConfirmConfig(null); }}
        title={confirmConfig?.title || ''}
        message={confirmConfig?.message || ''}
        variant={confirmConfig?.variant || 'danger'}
        confirmLabel="Delete"
      />
    </div>
  );
};

export default CourseCatalog;
