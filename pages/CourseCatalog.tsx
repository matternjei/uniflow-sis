import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import { UserRole, CourseOffering, CourseType } from '../types';
import { Navigate } from 'react-router-dom';
import { getAllCourses, addCourse, updateCourse, deleteCourse, seedCoursesCatalog, fetchDepartments } from '../services/firebaseService';
import { Department } from '../types';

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
    const courseOffering: CourseOffering = {
      id: courseId,
      course: {
        code: form.code.trim().toUpperCase(),
        title: form.title.trim(),
        credits: form.credits,
        department: form.department.trim(),
        description: form.description.trim() || undefined
      },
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
        await updateCourse(courseId, courseOffering);
        setCourses(prev => prev.map(c => c.id === courseId ? courseOffering : c).sort((a, b) => a.course.code.localeCompare(b.course.code)));
      } else {
        await addCourse(courseOffering);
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

  const handleDelete = async (course: CourseOffering) => {
    if (!window.confirm(`Delete "${course.course.code} — ${course.course.title}"? This cannot be undone.`)) return;
    try {
      await deleteCourse(course.id);
      setCourses(prev => prev.filter(c => c.id !== course.id));
    } catch (err) {
      console.error('Failed to delete course:', err);
      showToast('Failed to delete course.', 'error');
    }
  };

  const filtered = courses.filter(c =>
    c.course.code.toLowerCase().includes(search.toLowerCase()) ||
    c.course.title.toLowerCase().includes(search.toLowerCase()) ||
    c.course.department.toLowerCase().includes(search.toLowerCase())
  );

  if (loading) return (
    <div className="flex flex-col items-center justify-center min-h-[60vh] animate-fade-in">
      <div className="w-12 h-12 border-4 border-brand-100 border-t-brand-600 rounded-full animate-spin mb-4"></div>
      <p className="text-slate-500 font-medium">Loading course catalog...</p>
    </div>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Course Catalog</h1>
          <p className="text-slate-500">{courses.length} course{courses.length !== 1 ? 's' : ''} in the system.</p>
        </div>
        <button
          onClick={() => openModal()}
          className="px-4 py-2 bg-brand-600 text-white rounded-lg text-sm font-medium hover:bg-brand-700 transition flex items-center gap-2"
        >
          <i className="fa-solid fa-plus"></i> Add Course
        </button>
      </div>

      <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-100 dark:border-slate-700 overflow-hidden">
        <div className="p-4 border-b border-slate-100 dark:border-slate-700">
          <input
            type="text"
            placeholder="Search by code, title, or department..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="w-full max-w-sm px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white text-sm"
          />
        </div>

        {filtered.length === 0 ? (
          <div className="p-12 text-center text-slate-400 italic">
            {search ? 'No courses match your search.' : 'No courses in catalog. Click Add Course to begin.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 dark:bg-slate-900/50 text-slate-500 dark:text-slate-400 font-medium">
                <tr>
                  <th className="px-6 py-4">Code</th>
                  <th className="px-6 py-4">Title</th>
                  <th className="px-6 py-4">Department</th>
                  <th className="px-6 py-4 text-center">Credits</th>
                  <th className="px-6 py-4 text-center">Type</th>
                  <th className="px-6 py-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                {filtered.map(course => (
                  <tr key={course.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <td className="px-6 py-4 font-mono font-bold text-slate-700 dark:text-slate-300">{course.course.code}</td>
                    <td className="px-6 py-4 text-slate-900 dark:text-white">{course.course.title}</td>
                    <td className="px-6 py-4 text-slate-600 dark:text-slate-400">{course.course.department}</td>
                    <td className="px-6 py-4 text-center">{course.course.credits}</td>
                    <td className="px-6 py-4 text-center">
                      <span className={`px-2 py-0.5 rounded text-xs font-bold ${course.type === 'CORE' ? 'bg-red-100 text-red-700' : 'bg-slate-100 text-slate-600'}`}>
                        {course.type}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-right flex gap-2 justify-end">
                      <button
                        onClick={() => openModal(course)}
                        className="text-brand-600 hover:text-brand-800 font-medium text-sm border border-brand-200 dark:border-brand-800 px-3 py-1 rounded hover:bg-brand-50 dark:hover:bg-brand-900/20 transition"
                      >
                        <i className="fa-solid fa-pen mr-1"></i>Edit
                      </button>
                      <button
                        onClick={() => handleDelete(course)}
                        className="text-red-500 hover:text-red-700 font-medium text-sm border border-red-200 dark:border-red-900/50 px-3 py-1 rounded hover:bg-red-50 dark:hover:bg-red-900/20 transition"
                      >
                        <i className="fa-solid fa-trash mr-1"></i>Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add / Edit Modal */}
      {showModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={() => setShowModal(false)}>
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl p-6 w-full max-w-lg" onClick={e => e.stopPropagation()}>
            <h3 className="text-lg font-bold text-slate-900 dark:text-white mb-4">
              {editingCourse ? 'Edit Course' : 'Add Course'}
            </h3>
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Course Code</label>
                  <input
                    value={form.code}
                    onChange={e => setForm({ ...form, code: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-sm font-mono"
                    placeholder="e.g. NSG 101"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Credits</label>
                  <input
                    type="number" min={1} max={6}
                    value={form.credits}
                    onChange={e => setForm({ ...form, credits: parseInt(e.target.value) || 1 })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Title</label>
                <input
                  value={form.title}
                  onChange={e => setForm({ ...form, title: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-sm"
                  placeholder="Full course title"
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Department</label>
                  <select
                    value={form.department}
                    onChange={e => setForm({ ...form, department: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-sm"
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
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-sm"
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
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-sm resize-none"
                />
              </div>
            </div>
            <div className="flex gap-3 mt-6 justify-end">
              <button
                onClick={() => setShowModal(false)}
                className="px-4 py-2 bg-slate-100 text-slate-700 rounded-lg text-sm font-medium hover:bg-slate-200 transition"
              >
                Cancel
              </button>
              <button
                onClick={handleSave}
                disabled={saving}
                className="px-4 py-2 bg-brand-600 text-white rounded-lg text-sm font-medium hover:bg-brand-700 transition disabled:opacity-70"
              >
                {saving ? 'Saving...' : editingCourse ? 'Save Changes' : 'Add Course'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default CourseCatalog;
