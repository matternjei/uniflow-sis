import React, { useState, useEffect } from 'react';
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
    seedCoursesCatalog,
} from '../services/dataService';
import { Department } from '../types';
import { PageHeader, Badge, Button, Card, Modal, EmptyState, PageLoader, ConfirmDialog } from '../components/ui';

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

const CourseCatalog: React.FC = () => {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [courses, setCourses] = useState<CourseOffering[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editingCourse, setEditingCourse] = useState<CourseOffering | null>(null);
  const [form, setForm] = useState<CourseForm>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');
  const [departments, setDepartments] = useState<Department[]>([]);
  const [pendingAction, setPendingAction] = useState<(() => void) | null>(null);
  const [confirmConfig, setConfirmConfig] = useState<{title: string; message: string; variant: 'danger' | 'warning' | 'info'} | null>(null);

  if (user?.role !== UserRole.ADMIN) {
    return <Navigate to="/" replace />;
  }

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      await seedCoursesCatalog();
      const [data, depts] = await Promise.all([getAllCourses(), fetchDepartments()]);
      setCourses(data.sort((a, b) => a.course.code.localeCompare(b.course.code)));
      setDepartments(depts);
      setLoading(false);
    };
    load();
  }, []);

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
      setForm(EMPTY_FORM);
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

  const filtered = courses.filter(c =>
    c.course.code.toLowerCase().includes(search.toLowerCase()) ||
    c.course.title.toLowerCase().includes(search.toLowerCase()) ||
    c.course.department.toLowerCase().includes(search.toLowerCase())
  );

  if (loading) return <PageLoader />;

  return (
    <div className="space-y-5 pb-20">
      <PageHeader
        title="Course Catalog"
        subtitle={`${courses.length} course${courses.length !== 1 ? 's' : ''} in the system.`}
        actions={
          <Button variant="primary" icon={<i className="fa-solid fa-plus"></i>} onClick={() => openModal()}>
            Add Course
          </Button>
        }
      />

      <Card padding="none" variant="panel">
        <div className="p-4 border-b border-[#bec9c5]/60 dark:border-slate-700">
          <input
            type="text"
            placeholder="Search by code, title, or department..."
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
                  <th className="px-6 py-4 text-center">Credits</th>
                  <th className="px-6 py-4 text-center">Type</th>
                  <th className="px-6 py-4 text-right">Actions</th>
                </tr>
              </thead>
                <tbody className="divide-y divide-[#bec9c5]/50 dark:divide-slate-700">
                {filtered.map(course => (
                  <tr key={course.id} className="hover:bg-[#f1f8f7]/80 dark:hover:bg-slate-800/50">
                    <td className="px-6 py-4 font-mono font-bold text-slate-700 dark:text-slate-300">{course.course.code}</td>
                    <td className="px-6 py-4 text-slate-900 dark:text-white">{course.course.title}</td>
                    <td className="px-6 py-4 text-slate-600 dark:text-slate-400">{course.course.department}</td>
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
