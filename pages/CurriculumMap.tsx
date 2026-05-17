import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { UserRole, Programme, ProgrammeCourse } from '../types';
import { Navigate } from 'react-router-dom';
import {
  fetchProgrammes,
  fetchProgrammeCourses,
  saveProgrammeCourse,
  deleteProgrammeCourse,
  fetchCourses,
} from '../services/dataService';
import { useToast } from '../components/Toast';
import { PageHeader, Badge, Button, Card, PageLoader } from '../components/ui';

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
  const [courseCatalog, setCourseCatalog] = useState<{id: string; course: {code: string; title: string}}[]>([]);

  if (user?.role !== UserRole.ADMIN) {
    return <Navigate to="/" replace />;
  }

  useEffect(() => {
    const loadProgrammes = async () => {
      const [progs, catalog] = await Promise.all([fetchProgrammes(), fetchCourses()]);
      setProgrammes(progs);
      setCourseCatalog(catalog);
      setLoading(false);
    };
    loadProgrammes();
  }, []);

  useEffect(() => {
    if (!curriculumProgId) { setProgrammeCourses([]); return; }
    setCurriculumLoading(true);
    const loadCourses = async () => {
      try {
        const pcs = await fetchProgrammeCourses(curriculumProgId);
        setProgrammeCourses(pcs);
      } catch (error) {
        console.error('Failed to load curriculum map:', error);
        showToast('Could not load curriculum map.', 'error');
      } finally {
        setCurriculumLoading(false);
      }
    };
    loadCourses();
  }, [curriculumProgId, showToast]);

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
    try {
      const saved = await saveProgrammeCourse(pc);
      setProgrammeCourses(prev => [...prev, saved]);
      setNewPcForm({ courseId: '', levelId: 100, semesterNumber: 1, isCompulsory: true });
      setAddingCourse(false);
    } catch (error) {
      console.error('Failed to add curriculum course:', error);
      showToast('Could not add course to curriculum.', 'error');
    }
  };

  const handleRemoveCurriculumCourse = async (pcId: string) => {
    try {
      await deleteProgrammeCourse(pcId);
      setProgrammeCourses(prev => prev.filter(pc => pc.id !== pcId));
    } catch (error) {
      console.error('Failed to remove curriculum course:', error);
      showToast('Could not remove course from curriculum.', 'error');
    }
  };

  const getCourseLabel = (courseId: string) => {
    const entry = courseCatalog.find(c => c.id === courseId);
    return entry ? `${entry.course.code} - ${entry.course.title}` : courseId;
  };

  const levelGroups = [100, 200, 300, 400].map(level => ({
    level,
    semesters: [1, 2].map(sem => ({
      sem,
      courses: programmeCourses.filter(pc => pc.levelId === level && pc.semesterNumber === sem),
    })).filter(s => s.courses.length > 0),
  })).filter(g => g.semesters.length > 0);

  if (loading) return <PageLoader />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Curriculum Map"
        subtitle="Map courses to programmes by level and semester."
      />

      {/* Programme selector */}
      <Card padding="lg">
        <label className="block text-xs font-bold text-slate-500 uppercase mb-2">Select Programme</label>
        <select
          value={curriculumProgId}
          onChange={e => setCurriculumProgId(e.target.value)}
          className="w-full max-w-md px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white text-sm"
        >
          <option value="">-- Choose a programme --</option>
          {programmes.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </Card>

      {/* Curriculum table */}
      {curriculumProgId && (
        <Card padding="none">
          <div className="p-6 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center">
            <h3 className="font-bold text-slate-900 dark:text-white">
              {programmes.find(p => p.id === curriculumProgId)?.name}
            </h3>
            <Button variant="primary" size="sm" icon={<i className="fa-solid fa-plus"></i>} onClick={() => setAddingCourse(true)}>
              Add Course
            </Button>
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
                    {courseCatalog.map(c => (
                      <option key={c.id} value={c.id}>{c.course.code} - {c.course.title}</option>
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
                  <Button variant="primary" size="sm" onClick={handleAddCurriculumCourse}>Add</Button>
                  <Button variant="secondary" size="sm" onClick={() => setAddingCourse(false)}>Cancel</Button>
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
                                  ? <Badge variant="danger" size="sm">Core</Badge>
                                  : <Badge variant="neutral" size="sm">Elective</Badge>}
                              </td>
                              <td>
                                <Button variant="ghost" size="sm" onClick={() => handleRemoveCurriculumCourse(pc.id)} className="text-red-500 hover:text-red-700">
                                  <i className="fa-solid fa-xmark"></i>
                                </Button>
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
        </Card>
      )}
    </div>
  );
};

export default CurriculumMap;
