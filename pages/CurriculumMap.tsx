import React, { useState, useEffect } from 'react';
import { COURSE_CATALOG_MOCK } from '../services/mockData';
import { useAuth } from '../context/AuthContext';
import { UserRole, Programme, ProgrammeCourse } from '../types';
import { Navigate } from 'react-router-dom';
import {
  fetchProgrammes,
  fetchProgrammeCourses,
  saveProgrammeCourse,
  deleteProgrammeCourse,
} from '../services/firebaseService';
import { useToast } from '../components/Toast';

const CurriculumMap: React.FC = () => {
  const { user } = useAuth();
  const { showToast } = useToast();

  const [programmes, setProgrammes] = useState<Programme[]>([]);
  const [curriculumProgId, setCurriculumProgId] = useState('');
  const [programmeCourses, setProgrammeCourses] = useState<ProgrammeCourse[]>([]);
  const [loading, setLoading] = useState(true);
  const [curriculumLoading, setCurriculumLoading] = useState(false);
  const [addingCourse, setAddingCourse] = useState(false);
  const [newPcForm, setNewPcForm] = useState({ courseId: '', levelId: 100, semesterNumber: 1, isCompulsory: true });

  if (user?.role !== UserRole.ADMIN) {
    return <Navigate to="/" replace />;
  }

  useEffect(() => {
    const loadProgrammes = async () => {
      const progs = await fetchProgrammes();
      setProgrammes(progs);
      setLoading(false);
    };
    loadProgrammes();
  }, []);

  useEffect(() => {
    if (!curriculumProgId) { setProgrammeCourses([]); return; }
    setCurriculumLoading(true);
    const loadCourses = async () => {
      const pcs = await fetchProgrammeCourses(curriculumProgId);
      setProgrammeCourses(pcs);
      setCurriculumLoading(false);
    };
    loadCourses();
  }, [curriculumProgId]);

  const handleAddCurriculumCourse = async () => {
    if (!newPcForm.courseId) { showToast('Select a course.', 'warning'); return; }
    const pc: ProgrammeCourse = {
      id: `pc_${curriculumProgId}_${newPcForm.courseId}_${Date.now()}`,
      programmeId: curriculumProgId,
      courseId: newPcForm.courseId,
      levelId: newPcForm.levelId,
      semesterNumber: newPcForm.semesterNumber,
      isCompulsory: newPcForm.isCompulsory,
    };
    await saveProgrammeCourse(pc);
    setProgrammeCourses(prev => [...prev, pc]);
    setNewPcForm({ courseId: '', levelId: 100, semesterNumber: 1, isCompulsory: true });
    setAddingCourse(false);
  };

  const handleRemoveCurriculumCourse = async (pcId: string) => {
    await deleteProgrammeCourse(pcId);
    setProgrammeCourses(prev => prev.filter(pc => pc.id !== pcId));
  };

  const getCourseLabel = (courseId: string) => {
    const entry = COURSE_CATALOG_MOCK.find(c => c.id === courseId);
    return entry ? `${entry.course.code} — ${entry.course.title}` : courseId;
  };

  const levelGroups = [100, 200, 300, 400].map(level => ({
    level,
    semesters: [1, 2].map(sem => ({
      sem,
      courses: programmeCourses.filter(pc => pc.levelId === level && pc.semesterNumber === sem),
    })).filter(s => s.courses.length > 0),
  })).filter(g => g.semesters.length > 0);

  if (loading) return (
    <div className="flex flex-col items-center justify-center min-h-[60vh] animate-fade-in">
      <div className="w-12 h-12 border-4 border-brand-100 border-t-brand-600 rounded-full animate-spin mb-4"></div>
      <p className="text-slate-500 font-medium">Loading programmes...</p>
    </div>
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Curriculum Map</h1>
        <p className="text-slate-500">Map courses to programmes by level and semester.</p>
      </div>

      {/* Programme selector */}
      <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-100 dark:border-slate-700 p-6">
        <label className="block text-xs font-bold text-slate-500 uppercase mb-2">Select Programme</label>
        <select
          value={curriculumProgId}
          onChange={e => setCurriculumProgId(e.target.value)}
          className="w-full max-w-md px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white text-sm"
        >
          <option value="">-- Choose a programme --</option>
          {programmes.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </div>

      {/* Curriculum table */}
      {curriculumProgId && (
        <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-100 dark:border-slate-700 overflow-hidden">
          <div className="p-6 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center">
            <h3 className="font-bold text-slate-900 dark:text-white">
              {programmes.find(p => p.id === curriculumProgId)?.name}
            </h3>
            <button
              onClick={() => setAddingCourse(true)}
              className="px-4 py-2 bg-brand-600 text-white rounded-lg text-sm font-medium hover:bg-brand-700 transition"
            >
              <i className="fa-solid fa-plus mr-2"></i>Add Course
            </button>
          </div>

          {curriculumLoading ? (
            <div className="p-10 text-center text-slate-500">Loading curriculum...</div>
          ) : (
            <div className="p-6 space-y-6">
              {/* Add course row */}
              {addingCourse && (
                <div className="flex flex-wrap gap-3 items-center p-4 bg-brand-50 dark:bg-brand-900/20 rounded-lg border border-brand-200 dark:border-brand-800">
                  <select
                    value={newPcForm.courseId}
                    onChange={e => setNewPcForm({ ...newPcForm, courseId: e.target.value })}
                    className="flex-1 min-w-48 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-sm"
                  >
                    <option value="">-- Select Course --</option>
                    {COURSE_CATALOG_MOCK.map(c => (
                      <option key={c.id} value={c.id}>{c.course.code} — {c.course.title}</option>
                    ))}
                  </select>
                  <select
                    value={newPcForm.levelId}
                    onChange={e => setNewPcForm({ ...newPcForm, levelId: parseInt(e.target.value) })}
                    className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-sm"
                  >
                    {[100, 200, 300, 400].map(l => <option key={l} value={l}>Level {l}</option>)}
                  </select>
                  <select
                    value={newPcForm.semesterNumber}
                    onChange={e => setNewPcForm({ ...newPcForm, semesterNumber: parseInt(e.target.value) })}
                    className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-sm"
                  >
                    <option value={1}>Semester 1</option>
                    <option value={2}>Semester 2</option>
                  </select>
                  <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={newPcForm.isCompulsory}
                      onChange={e => setNewPcForm({ ...newPcForm, isCompulsory: e.target.checked })}
                    />
                    Compulsory
                  </label>
                  <button
                    onClick={handleAddCurriculumCourse}
                    className="px-4 py-2 bg-brand-600 text-white rounded-lg text-sm font-medium hover:bg-brand-700 transition"
                  >
                    Add
                  </button>
                  <button
                    onClick={() => setAddingCourse(false)}
                    className="px-4 py-2 bg-slate-100 text-slate-700 rounded-lg text-sm font-medium hover:bg-slate-200 transition"
                  >
                    Cancel
                  </button>
                </div>
              )}

              {levelGroups.length === 0 && !addingCourse && (
                <p className="text-slate-400 italic text-center py-8">
                  No courses mapped yet. Click Add Course to begin.
                </p>
              )}

              {levelGroups.map(({ level, semesters }) => (
                <div key={level}>
                  <h4 className="text-base font-bold text-slate-700 dark:text-slate-300 mb-3">Level {level}</h4>
                  {semesters.map(({ sem, courses }) => (
                    <div key={sem} className="mb-4">
                      <p className="text-xs font-bold text-slate-400 uppercase mb-2">Semester {sem}</p>
                      <table className="w-full text-sm">
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                          {courses.map(pc => (
                            <tr key={pc.id} className="flex items-center justify-between py-2">
                              <td className="flex-1 text-slate-900 dark:text-white">{getCourseLabel(pc.courseId)}</td>
                              <td className="px-4">
                                {pc.isCompulsory
                                  ? <span className="text-xs px-2 py-0.5 bg-red-100 text-red-700 rounded font-bold">Core</span>
                                  : <span className="text-xs px-2 py-0.5 bg-slate-100 text-slate-600 rounded font-bold">Elective</span>}
                              </td>
                              <td>
                                <button
                                  onClick={() => handleRemoveCurriculumCourse(pc.id)}
                                  className="text-red-500 hover:text-red-700 text-xs px-2 py-1 rounded hover:bg-red-50 dark:hover:bg-red-900/20 transition"
                                >
                                  <i className="fa-solid fa-xmark"></i>
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default CurriculumMap;
