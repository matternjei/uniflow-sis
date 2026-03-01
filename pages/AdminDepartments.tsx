import React, { useState, useEffect } from 'react';
import { COURSE_CATALOG_MOCK } from '../services/mockData';
import { useAuth } from '../context/AuthContext';
import { UserRole, User, Department, Programme, ProgrammeCourse } from '../types';
import { Navigate } from 'react-router-dom';
import {
  fetchDepartments, saveDepartment, seedDepartmentsToFirestore,
  fetchProgrammes, saveProgramme, deleteProgramme,
  fetchProgrammeCourses, saveProgrammeCourse, deleteProgrammeCourse,
  fetchStaffUsers
} from '../services/firebaseService';
import { useToast } from '../components/Toast';

type Tab = 'departments' | 'programmes' | 'curriculum';

const EMPTY_PROG: Omit<Programme, 'id'> = {
  name: '', awardType: 'DIPLOMA', durationYears: 3,
  departmentId: '', totalCreditsRequired: 120, minCGPAForGraduation: 1.5
};

const AdminDepartments: React.FC = () => {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [activeTab, setActiveTab] = useState<Tab>('departments');

  // --- Department state ---
  const [departments, setDepartments] = useState<Department[]>([]);
  const [staffUsers, setStaffUsers] = useState<User[]>([]);
  const [editingDeptId, setEditingDeptId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // --- Add Department state ---
  const [showDeptModal, setShowDeptModal] = useState(false);
  const [deptForm, setDeptForm] = useState({ name: '', code: '' });
  const [deptSaving, setDeptSaving] = useState(false);

  // --- Programme state ---
  const [programmes, setProgrammes] = useState<Programme[]>([]);
  const [showProgModal, setShowProgModal] = useState(false);
  const [editingProg, setEditingProg] = useState<Programme | null>(null);
  const [progForm, setProgForm] = useState<Omit<Programme, 'id'>>(EMPTY_PROG);
  const [progSaving, setProgSaving] = useState(false);

  // --- Curriculum state ---
  const [curriculumProgId, setCurriculumProgId] = useState('');
  const [programmeCourses, setProgrammeCourses] = useState<ProgrammeCourse[]>([]);
  const [curriculumLoading, setCurriculumLoading] = useState(false);
  const [addingCourse, setAddingCourse] = useState(false);
  const [newPcForm, setNewPcForm] = useState({ courseId: '', levelId: 100, semesterNumber: 1, isCompulsory: true });

  // Security Check
  if (user?.role !== UserRole.ADMIN) {
    return <Navigate to="/" replace />;
  }

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      const [depts, progs, staffData] = await Promise.all([fetchDepartments(), fetchProgrammes(), fetchStaffUsers()]);
      if (depts.length === 0) {
        await seedDepartmentsToFirestore();
        const seeded = await fetchDepartments();
        setDepartments(seeded);
      } else {
        setDepartments(depts);
      }
      setProgrammes(progs);
      setStaffUsers(staffData);
      setLoading(false);
    };
    load();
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

  const handleAssignHod = async (deptId: string, staffId: string) => {
    const updated = departments.map(d =>
      d.id === deptId ? { ...d, hodId: staffId === "none" ? null : staffId } : d
    );
    setDepartments(updated);
    const dept = updated.find(d => d.id === deptId)!;
    await saveDepartment(dept);
    setEditingDeptId(null);
  };

  const handleSaveDepartment = async () => {
    if (!deptForm.name.trim() || !deptForm.code.trim()) {
      showToast('Department name and code are required.', 'warning');
      return;
    }
    setDeptSaving(true);
    try {
      const newDept: Department = {
        id: `dept_${Date.now()}`,
        name: deptForm.name.trim(),
        code: deptForm.code.trim().toUpperCase(),
        hodId: null,
      };
      await saveDepartment(newDept);
      setDepartments(prev => [...prev, newDept]);
      setShowDeptModal(false);
      setDeptForm({ name: '', code: '' });
      showToast('Department added successfully.', 'success');
    } catch (err) {
      showToast('Failed to add department.', 'error');
    } finally {
      setDeptSaving(false);
    }
  };

  const getStaffName = (id: string | null) => {
    if (!id) return "Unassigned";
    const s = staffUsers.find(u => u.id === id);
    return s ? s.name : "Unknown Staff";
  };

  // --- Programme handlers ---
  const openProgModal = (prog?: Programme) => {
    if (prog) {
      setEditingProg(prog);
      const { id: _id, ...rest } = prog;
      setProgForm(rest);
    } else {
      setEditingProg(null);
      setProgForm(EMPTY_PROG);
    }
    setShowProgModal(true);
  };

  const handleSaveProg = async () => {
    if (!progForm.name || !progForm.departmentId) { showToast("Name and Department are required.", 'warning'); return; }
    setProgSaving(true);
    const id = editingProg?.id || `prog_${Date.now()}`;
    const prog: Programme = { id, ...progForm };
    await saveProgramme(prog);
    setProgrammes(prev => {
      const exists = prev.findIndex(p => p.id === id);
      return exists >= 0 ? prev.map(p => p.id === id ? prog : p) : [...prev, prog];
    });
    setShowProgModal(false);
    setProgSaving(false);
  };

  const handleDeleteProg = async (progId: string) => {
    if (!window.confirm("Delete this programme? Curriculum entries will remain but be unlinked.")) return;
    await deleteProgramme(progId);
    setProgrammes(prev => prev.filter(p => p.id !== progId));
  };

  // --- Curriculum handlers ---
  const handleAddCurriculumCourse = async () => {
    if (!newPcForm.courseId) { showToast("Select a course.", 'warning'); return; }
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

  const tabCls = (t: Tab) =>
    `px-5 py-2.5 text-sm font-semibold rounded-lg transition ${activeTab === t
      ? 'bg-brand-600 text-white shadow'
      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700'}`;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Academic Structure</h1>
        <p className="text-slate-500">Manage departments, programmes, and curriculum maps.</p>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 flex-wrap">
        <button className={tabCls('departments')} onClick={() => setActiveTab('departments')}>
          <i className="fa-solid fa-building-columns mr-2"></i>Departments
        </button>
        <button className={tabCls('programmes')} onClick={() => setActiveTab('programmes')}>
          <i className="fa-solid fa-graduation-cap mr-2"></i>Programmes
        </button>
        <button className={tabCls('curriculum')} onClick={() => setActiveTab('curriculum')}>
          <i className="fa-solid fa-list-check mr-2"></i>Curriculum Map
        </button>
      </div>

      {/* ── DEPARTMENTS TAB ── */}
      {activeTab === 'departments' && (
        <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-100 dark:border-slate-700 overflow-hidden">
          <div className="p-6 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center">
            <h3 className="font-bold text-slate-900 dark:text-white">All Departments</h3>
            <button
              onClick={() => { setDeptForm({ name: '', code: '' }); setShowDeptModal(true); }}
              className="px-4 py-2 bg-brand-600 text-white text-sm font-bold rounded-lg hover:bg-brand-700 transition flex items-center gap-2"
            >
              <i className="fa-solid fa-plus"></i> Add Department
            </button>
          </div>
          {loading ? (
            <div className="p-10 text-center text-slate-500">Loading...</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 dark:bg-slate-900/50 text-slate-500 dark:text-slate-400 font-medium">
                  <tr>
                    <th className="px-6 py-4">Code</th>
                    <th className="px-6 py-4">Department Name</th>
                    <th className="px-6 py-4">Head of Department</th>
                    <th className="px-6 py-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                  {departments.map((dept) => (
                    <tr key={dept.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition">
                      <td className="px-6 py-4 font-mono font-medium text-slate-600 dark:text-slate-400">{dept.code}</td>
                      <td className="px-6 py-4 font-semibold text-slate-900 dark:text-white">{dept.name}</td>
                      <td className="px-6 py-4">
                        {editingDeptId === dept.id ? (
                          <select
                            className="p-2 border rounded bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-600 text-sm"
                            defaultValue={dept.hodId || "none"}
                            onChange={(e) => handleAssignHod(dept.id, e.target.value)}
                            autoFocus
                            onBlur={() => setTimeout(() => setEditingDeptId(null), 200)}
                          >
                            <option value="none">-- Select HOD --</option>
                            {staffUsers.map(s => (
                              <option key={s.id} value={s.id}>{s.name} ({s.role})</option>
                            ))}
                          </select>
                        ) : (
                          <div className="flex items-center gap-3">
                            {dept.hodId ? (
                              <span className="flex items-center gap-2 text-slate-900 dark:text-white">
                                <i className="fa-solid fa-user-tie text-brand-600"></i>
                                {getStaffName(dept.hodId)}
                              </span>
                            ) : (
                              <span className="text-red-500 italic text-xs bg-red-50 dark:bg-red-900/20 px-2 py-1 rounded">Vacant</span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-6 py-4 text-right">
                        {editingDeptId === dept.id ? (
                          <span className="text-xs text-slate-400">Select new HOD...</span>
                        ) : (
                          <button
                            onClick={() => setEditingDeptId(dept.id)}
                            className="text-brand-600 hover:text-brand-800 font-medium text-sm border border-brand-200 dark:border-brand-800 px-3 py-1 rounded hover:bg-brand-50 dark:hover:bg-brand-900/20 transition"
                          >
                            <i className="fa-solid fa-user-pen mr-1"></i> Assign
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ── PROGRAMMES TAB ── */}
      {activeTab === 'programmes' && (
        <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-100 dark:border-slate-700 overflow-hidden">
          <div className="p-6 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center">
            <h3 className="font-bold text-slate-900 dark:text-white">Programmes</h3>
            <button onClick={() => openProgModal()} className="px-4 py-2 bg-brand-600 text-white rounded-lg text-sm font-medium hover:bg-brand-700 transition">
              <i className="fa-solid fa-plus mr-2"></i>Add Programme
            </button>
          </div>
          {loading ? (
            <div className="p-10 text-center text-slate-500">Loading...</div>
          ) : programmes.length === 0 ? (
            <div className="p-10 text-center text-slate-400 italic">No programmes yet. Click Add Programme to create one.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 dark:bg-slate-900/50 text-slate-500 dark:text-slate-400 font-medium">
                  <tr>
                    <th className="px-6 py-4">Name</th>
                    <th className="px-6 py-4">Award</th>
                    <th className="px-6 py-4">Department</th>
                    <th className="px-6 py-4">Duration</th>
                    <th className="px-6 py-4">Min CGPA</th>
                    <th className="px-6 py-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                  {programmes.map(prog => {
                    const dept = departments.find(d => d.id === prog.departmentId);
                    return (
                      <tr key={prog.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                        <td className="px-6 py-4 font-semibold text-slate-900 dark:text-white">{prog.name}</td>
                        <td className="px-6 py-4">
                          <span className="px-2 py-0.5 rounded text-xs font-bold bg-brand-100 text-brand-700 dark:bg-brand-900/30 dark:text-brand-300">{prog.awardType}</span>
                        </td>
                        <td className="px-6 py-4 text-slate-600 dark:text-slate-400">{dept?.name || prog.departmentId}</td>
                        <td className="px-6 py-4">{prog.durationYears} yrs</td>
                        <td className="px-6 py-4">{prog.minCGPAForGraduation}</td>
                        <td className="px-6 py-4 text-right flex gap-2 justify-end">
                          <button onClick={() => openProgModal(prog)} className="text-brand-600 hover:text-brand-800 font-medium text-sm border border-brand-200 dark:border-brand-800 px-3 py-1 rounded hover:bg-brand-50 dark:hover:bg-brand-900/20 transition">
                            <i className="fa-solid fa-pen mr-1"></i>Edit
                          </button>
                          <button onClick={() => handleDeleteProg(prog.id)} className="text-red-500 hover:text-red-700 font-medium text-sm border border-red-200 dark:border-red-900/50 px-3 py-1 rounded hover:bg-red-50 dark:hover:bg-red-900/20 transition">
                            <i className="fa-solid fa-trash mr-1"></i>Delete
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
      )}

      {/* ── CURRICULUM MAP TAB ── */}
      {activeTab === 'curriculum' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-100 dark:border-slate-700 p-6">
            <h3 className="font-bold text-slate-900 dark:text-white mb-4">Select Programme</h3>
            <select
              value={curriculumProgId}
              onChange={e => setCurriculumProgId(e.target.value)}
              className="w-full max-w-md px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white text-sm"
            >
              <option value="">-- Choose a programme --</option>
              {programmes.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>

          {curriculumProgId && (
            <div className="bg-white dark:bg-slate-800 rounded-xl shadow-sm border border-slate-100 dark:border-slate-700 overflow-hidden">
              <div className="p-6 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center">
                <h3 className="font-bold text-slate-900 dark:text-white">
                  Curriculum: {programmes.find(p => p.id === curriculumProgId)?.name}
                </h3>
                <button onClick={() => setAddingCourse(true)} className="px-4 py-2 bg-brand-600 text-white rounded-lg text-sm font-medium hover:bg-brand-700 transition">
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
                      <select value={newPcForm.courseId} onChange={e => setNewPcForm({...newPcForm, courseId: e.target.value})}
                        className="flex-1 min-w-48 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-sm">
                        <option value="">-- Select Course --</option>
                        {COURSE_CATALOG_MOCK.map(c => (
                          <option key={c.id} value={c.id}>{c.course.code} — {c.course.title}</option>
                        ))}
                      </select>
                      <select value={newPcForm.levelId} onChange={e => setNewPcForm({...newPcForm, levelId: parseInt(e.target.value)})}
                        className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-sm">
                        {[100, 200, 300, 400].map(l => <option key={l} value={l}>Level {l}</option>)}
                      </select>
                      <select value={newPcForm.semesterNumber} onChange={e => setNewPcForm({...newPcForm, semesterNumber: parseInt(e.target.value)})}
                        className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-sm">
                        <option value={1}>Semester 1</option>
                        <option value={2}>Semester 2</option>
                      </select>
                      <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
                        <input type="checkbox" checked={newPcForm.isCompulsory} onChange={e => setNewPcForm({...newPcForm, isCompulsory: e.target.checked})} />
                        Compulsory
                      </label>
                      <button onClick={handleAddCurriculumCourse} className="px-4 py-2 bg-brand-600 text-white rounded-lg text-sm font-medium hover:bg-brand-700 transition">Add</button>
                      <button onClick={() => setAddingCourse(false)} className="px-4 py-2 bg-slate-100 text-slate-700 rounded-lg text-sm font-medium hover:bg-slate-200 transition">Cancel</button>
                    </div>
                  )}

                  {levelGroups.length === 0 && !addingCourse && (
                    <p className="text-slate-400 italic text-center py-8">No courses mapped yet. Click Add Course to begin.</p>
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
                                    <button onClick={() => handleRemoveCurriculumCourse(pc.id)}
                                      className="text-red-500 hover:text-red-700 text-xs px-2 py-1 rounded hover:bg-red-50 dark:hover:bg-red-900/20 transition">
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
      )}

      {/* ── PROGRAMME MODAL ── */}
      {showProgModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={() => setShowProgModal(false)}>
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl p-6 w-full max-w-lg" onClick={e => e.stopPropagation()}>
            <h3 className="text-lg font-bold text-slate-900 dark:text-white mb-4">
              {editingProg ? 'Edit Programme' : 'Add Programme'}
            </h3>
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Name</label>
                <input value={progForm.name} onChange={e => setProgForm({...progForm, name: e.target.value})}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-sm" />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Award Type</label>
                  <select value={progForm.awardType} onChange={e => setProgForm({...progForm, awardType: e.target.value as Programme['awardType']})}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-sm">
                    <option value="DIPLOMA">Diploma</option>
                    <option value="BSC">BSc</option>
                    <option value="CERTIFICATE">Certificate</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Duration (Years)</label>
                  <input type="number" min={1} max={6} value={progForm.durationYears} onChange={e => setProgForm({...progForm, durationYears: parseInt(e.target.value)})}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-sm" />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Department</label>
                <select value={progForm.departmentId} onChange={e => setProgForm({...progForm, departmentId: e.target.value})}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-sm">
                  <option value="">-- Select Department --</option>
                  {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Total Credits Required</label>
                  <input type="number" value={progForm.totalCreditsRequired} onChange={e => setProgForm({...progForm, totalCreditsRequired: parseInt(e.target.value)})}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Min CGPA for Graduation</label>
                  <input type="number" step="0.1" min={0} max={4} value={progForm.minCGPAForGraduation} onChange={e => setProgForm({...progForm, minCGPAForGraduation: parseFloat(e.target.value)})}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-sm" />
                </div>
              </div>
            </div>
            <div className="flex gap-3 mt-6 justify-end">
              <button onClick={() => setShowProgModal(false)} className="px-4 py-2 bg-slate-100 text-slate-700 rounded-lg text-sm font-medium hover:bg-slate-200 transition">Cancel</button>
              <button onClick={handleSaveProg} disabled={progSaving} className="px-4 py-2 bg-brand-600 text-white rounded-lg text-sm font-medium hover:bg-brand-700 transition disabled:opacity-70">
                {progSaving ? 'Saving...' : 'Save Programme'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── ADD DEPARTMENT MODAL ── */}
      {showDeptModal && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4" onClick={() => setShowDeptModal(false)}>
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl p-6 w-full max-w-md" onClick={e => e.stopPropagation()}>
            <div className="flex items-center gap-3 mb-6">
              <div className="w-10 h-10 rounded-full bg-brand-100 dark:bg-brand-900/30 flex items-center justify-center">
                <i className="fa-solid fa-building-columns text-brand-600"></i>
              </div>
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">Add Department</h3>
            </div>
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Department Name</label>
                <input
                  value={deptForm.name}
                  onChange={e => setDeptForm({ ...deptForm, name: e.target.value })}
                  placeholder="e.g. General Nursing"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase mb-1">Department Code</label>
                <input
                  value={deptForm.code}
                  onChange={e => setDeptForm({ ...deptForm, code: e.target.value })}
                  placeholder="e.g. GNS"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-sm font-mono uppercase"
                />
              </div>
            </div>
            <div className="flex gap-3 mt-6 justify-end">
              <button onClick={() => setShowDeptModal(false)} className="px-4 py-2 bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-lg text-sm font-medium hover:bg-slate-200 dark:hover:bg-slate-600 transition">
                Cancel
              </button>
              <button onClick={handleSaveDepartment} disabled={deptSaving} className="px-4 py-2 bg-brand-600 text-white rounded-lg text-sm font-medium hover:bg-brand-700 transition disabled:opacity-70">
                {deptSaving ? 'Saving...' : 'Add Department'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminDepartments;
