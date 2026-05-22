import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { UserRole, User, Department, Programme, ProgrammeCourse } from '../types';
import { Navigate } from 'react-router-dom';
import { PageHeader, Badge, Button, Card, Modal, Input, EmptyState, Tabs, ConfirmDialog } from '../components/ui';
import {
    fetchDepartments,
    saveDepartment,
    fetchProgrammes,
    saveProgramme,
    deleteProgramme,
    fetchProgrammeCourses,
    saveProgrammeCourse,
    deleteProgrammeCourse,
    fetchStaffUsers,
    seedDepartmentsToFirestore,
    fetchCourses,
} from '../services/dataService';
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
  const [courseCatalog, setCourseCatalog] = useState<{id: string; course: {code: string; title: string}}[]>([]);

  // --- Add Department state ---
  const [showDeptModal, setShowDeptModal] = useState(false);
  const [deptForm, setDeptForm] = useState({ name: '', code: '' });
  const [deptSaving, setDeptSaving] = useState(false);

  const [pendingAction, setPendingAction] = useState<(() => void) | null>(null);
  const [confirmConfig, setConfirmConfig] = useState<{title: string; message: string; variant: 'danger' | 'warning' | 'info'} | null>(null);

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
      const [depts, progs, staffData, catalog] = await Promise.all([fetchDepartments(), fetchProgrammes(), fetchStaffUsers(), fetchCourses()]);
      if (depts.length === 0) {
        await seedDepartmentsToFirestore();
        const seeded = await fetchDepartments();
        setDepartments(seeded);
      } else {
        setDepartments(depts);
      }
      setProgrammes(progs);
      setStaffUsers(staffData);
      setCourseCatalog(catalog);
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
    const selectedDept = departments.find(d => d.id === deptId);
    const updated = departments.map(d =>
      d.id === deptId ? { ...d, hodId: staffId === "none" ? null : staffId } : d
    );
    setDepartments(updated);
    const dept = updated.find(d => d.id === deptId)!;
    await saveDepartment(dept);
    if (selectedDept && staffId !== "none") {
      setStaffUsers(prev => prev.map(s =>
        String((s as any).userId || s.id) === String(staffId)
          ? { ...s, department: selectedDept.name }
          : s
      ));
    }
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
    const s = staffUsers.find(u => String((u as any).userId || u.id) === String(id));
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

  const handleDeleteProg = (progId: string) => {
    setPendingAction(() => async () => {
      await deleteProgramme(progId);
      setProgrammes(prev => prev.filter(p => p.id !== progId));
    });
    setConfirmConfig({ title: 'Delete Programme', message: 'Delete this programme? Curriculum entries will remain but be unlinked.', variant: 'danger' });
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
    const entry = courseCatalog.find(c => c.id === courseId);
    return entry ? `${entry.course.code} — ${entry.course.title}` : courseId;
  };

  const levelGroups = [100, 200, 300, 400].map(level => ({
    level,
    semesters: [1, 2].map(sem => ({
      sem,
      courses: programmeCourses.filter(pc => pc.levelId === level && pc.semesterNumber === sem),
    })).filter(s => s.courses.length > 0),
  })).filter(g => g.semesters.length > 0);

  const tabItems = [
    { key: 'departments', label: 'Departments', icon: 'fa-solid fa-building-columns' },
    { key: 'programmes', label: 'Programmes', icon: 'fa-solid fa-graduation-cap' },
    { key: 'curriculum', label: 'Curriculum Map', icon: 'fa-solid fa-list-check' },
  ];

  return (
    <div className="space-y-5 pb-20">
      <PageHeader
        title="Academic Structure"
        subtitle="Manage departments, programmes, and curriculum maps."
        icon="fa-solid fa-building-columns"
      />

      {/* Tabs */}
      <Tabs
        tabs={tabItems}
        activeKey={activeTab}
        onChange={(key) => setActiveTab(key as Tab)}
        variant="pills"
      />

      {/* ── DEPARTMENTS TAB ── */}
      {activeTab === 'departments' && (
        <Card padding="none" variant="panel" header={
          <div className="flex justify-between items-center">
            <h3 className="font-bold text-slate-900 dark:text-white">All Departments</h3>
            <Button
              variant="primary"
              size="sm"
              icon="fa-solid fa-plus"
              onClick={() => { setDeptForm({ name: '', code: '' }); setShowDeptModal(true); }}
            >
              Add Department
            </Button>
          </div>
        }>
          {loading ? (
            <div className="p-10 text-center text-slate-500">Loading...</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-[#f1f8f7] dark:bg-slate-900/50 text-slate-500 dark:text-slate-400 font-medium">
                  <tr>
                    <th className="px-6 py-4">Code</th>
                    <th className="px-6 py-4">Department Name</th>
                    <th className="px-6 py-4">Head of Department</th>
                    <th className="px-6 py-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#bec9c5]/50 dark:divide-slate-700">
                  {departments.map((dept) => (
                    <tr key={dept.id} className="hover:bg-[#f1f8f7]/80 dark:hover:bg-slate-800/50 transition">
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
                              <option key={s.id} value={String((s as any).userId || s.id)}>{s.name} ({s.role})</option>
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
                          <Button
                            variant="outline"
                            size="sm"
                            icon="fa-solid fa-user-pen"
                            onClick={() => setEditingDeptId(dept.id)}
                          >
                            Assign
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* ── PROGRAMMES TAB ── */}
      {activeTab === 'programmes' && (
        <Card padding="none" variant="panel" header={
          <div className="flex justify-between items-center">
            <h3 className="font-bold text-slate-900 dark:text-white">Programmes</h3>
            <Button variant="primary" size="sm" icon="fa-solid fa-plus" onClick={() => openProgModal()}>
              Add Programme
            </Button>
          </div>
        }>
          {loading ? (
            <div className="p-10 text-center text-slate-500">Loading...</div>
          ) : programmes.length === 0 ? (
            <EmptyState
              icon="fa-solid fa-graduation-cap"
              title="No Programmes Yet"
              description="Click Add Programme to create one."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-[#f1f8f7] dark:bg-slate-900/50 text-slate-500 dark:text-slate-400 font-medium">
                  <tr>
                    <th className="px-6 py-4">Name</th>
                    <th className="px-6 py-4">Award</th>
                    <th className="px-6 py-4">Department</th>
                    <th className="px-6 py-4">Duration</th>
                    <th className="px-6 py-4">Min CGPA</th>
                    <th className="px-6 py-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#bec9c5]/50 dark:divide-slate-700">
                  {programmes.map(prog => {
                    const dept = departments.find(d => d.id === prog.departmentId);
                    return (
                      <tr key={prog.id} className="hover:bg-[#f1f8f7]/80 dark:hover:bg-slate-800/50">
                        <td className="px-6 py-4 font-semibold text-slate-900 dark:text-white">{prog.name}</td>
                        <td className="px-6 py-4">
                          <Badge variant="default">{prog.awardType}</Badge>
                        </td>
                        <td className="px-6 py-4 text-slate-600 dark:text-slate-400">{dept?.name || prog.departmentId}</td>
                        <td className="px-6 py-4">{prog.durationYears} yrs</td>
                        <td className="px-6 py-4">{prog.minCGPAForGraduation}</td>
                        <td className="px-6 py-4 text-right flex gap-2 justify-end">
                          <Button variant="outline" size="sm" icon="fa-solid fa-pen" onClick={() => openProgModal(prog)}>
                            Edit
                          </Button>
                          <Button variant="danger" size="sm" icon="fa-solid fa-trash" onClick={() => handleDeleteProg(prog.id)} className="bg-transparent text-red-500 hover:text-white border-red-200 dark:border-red-900/50 hover:bg-red-600">
                            Delete
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* ── CURRICULUM MAP TAB ── */}
      {activeTab === 'curriculum' && (
        <div className="space-y-4">
          <Card variant="panel">
            <h3 className="font-bold text-slate-900 dark:text-white mb-4">Select Programme</h3>
            <select
              value={curriculumProgId}
              onChange={e => setCurriculumProgId(e.target.value)}
              className="w-full max-w-md px-3 py-2 rounded-xl border border-[#bec9c5] dark:border-slate-700 bg-[#f1f8f7] dark:bg-slate-900 text-slate-900 dark:text-white text-sm"
            >
              <option value="">-- Choose a programme --</option>
              {programmes.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Card>

          {curriculumProgId && (
            <Card padding="none" variant="panel" header={
              <div className="flex justify-between items-center">
                <h3 className="font-bold text-slate-900 dark:text-white">
                  Curriculum: {programmes.find(p => p.id === curriculumProgId)?.name}
                </h3>
                <Button variant="primary" size="sm" icon="fa-solid fa-plus" onClick={() => setAddingCourse(true)}>
                  Add Course
                </Button>
              </div>
            }>

              {curriculumLoading ? (
                <div className="p-10 text-center text-slate-500">Loading curriculum...</div>
              ) : (
                <div className="p-6 space-y-6">
                  {/* Add course row */}
                  {addingCourse && (
                    <div className="flex flex-wrap gap-3 items-center p-4 bg-brand-50 dark:bg-brand-900/20 rounded-2xl border border-brand-200 dark:border-brand-800">
                      <select value={newPcForm.courseId} onChange={e => setNewPcForm({...newPcForm, courseId: e.target.value})}
                        className="flex-1 min-w-48 px-3 py-2 rounded-xl border border-[#bec9c5] dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-sm">
                        <option value="">-- Select Course --</option>
                        {courseCatalog.map(c => (
                          <option key={c.id} value={c.id}>{c.course.code} — {c.course.title}</option>
                        ))}
                      </select>
                      <select value={newPcForm.levelId} onChange={e => setNewPcForm({...newPcForm, levelId: parseInt(e.target.value)})}
                        className="px-3 py-2 rounded-xl border border-[#bec9c5] dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-sm">
                        {[100, 200, 300, 400].map(l => <option key={l} value={l}>Level {l}</option>)}
                      </select>
                      <select value={newPcForm.semesterNumber} onChange={e => setNewPcForm({...newPcForm, semesterNumber: parseInt(e.target.value)})}
                        className="px-3 py-2 rounded-xl border border-[#bec9c5] dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-sm">
                        <option value={1}>Semester 1</option>
                        <option value={2}>Semester 2</option>
                      </select>
                      <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
                        <input type="checkbox" checked={newPcForm.isCompulsory} onChange={e => setNewPcForm({...newPcForm, isCompulsory: e.target.checked})} />
                        Compulsory
                      </label>
                      <Button variant="primary" size="sm" onClick={handleAddCurriculumCourse}>Add</Button>
                      <Button variant="secondary" size="sm" onClick={() => setAddingCourse(false)}>Cancel</Button>
                    </div>
                  )}

                  {levelGroups.length === 0 && !addingCourse && (
                    <EmptyState
                      icon="fa-solid fa-list-check"
                      title="No Courses Mapped"
                      description="Click Add Course to begin building the curriculum."
                    />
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
                                      ? <Badge variant="danger">Core</Badge>
                                      : <Badge variant="neutral">Elective</Badge>}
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
            </Card>
          )}
        </div>
      )}

      {/* ── PROGRAMME MODAL ── */}
      <Modal
        isOpen={showProgModal}
        onClose={() => setShowProgModal(false)}
        title={editingProg ? 'Edit Programme' : 'Add Programme'}
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setShowProgModal(false)}>Cancel</Button>
            <Button variant="primary" onClick={handleSaveProg} loading={progSaving}>
              {progSaving ? 'Saving...' : 'Save Programme'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Input label="Name" value={progForm.name} onChange={e => setProgForm({...progForm, name: e.target.value})} />
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Award Type</label>
              <select value={progForm.awardType} onChange={e => setProgForm({...progForm, awardType: e.target.value as Programme['awardType']})}
                className="w-full px-3 py-2 rounded-xl border border-[#bec9c5] dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white text-sm">
                <option value="DIPLOMA">Diploma</option>
                <option value="BSC">BSc</option>
                <option value="CERTIFICATE">Certificate</option>
              </select>
            </div>
            <Input label="Duration (Years)" type="number" min={1} max={6} value={progForm.durationYears} onChange={e => setProgForm({...progForm, durationYears: parseInt(e.target.value)})} />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">Department</label>
            <select value={progForm.departmentId} onChange={e => setProgForm({...progForm, departmentId: e.target.value})}
              className="w-full px-3 py-2 rounded-xl border border-[#bec9c5] dark:border-slate-600 bg-white dark:bg-slate-700 text-slate-900 dark:text-white text-sm">
              <option value="">-- Select Department --</option>
              {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Input label="Total Credits Required" type="number" value={progForm.totalCreditsRequired} onChange={e => setProgForm({...progForm, totalCreditsRequired: parseInt(e.target.value)})} />
            <Input label="Min CGPA for Graduation" type="number" step="0.1" min={0} max={4} value={progForm.minCGPAForGraduation} onChange={e => setProgForm({...progForm, minCGPAForGraduation: parseFloat(e.target.value)})} />
          </div>
        </div>
      </Modal>

      {/* ── ADD DEPARTMENT MODAL ── */}
      <Modal
        isOpen={showDeptModal}
        onClose={() => setShowDeptModal(false)}
        title="Add Department"
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setShowDeptModal(false)}>Cancel</Button>
            <Button variant="primary" onClick={handleSaveDepartment} loading={deptSaving}>
              {deptSaving ? 'Saving...' : 'Add Department'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Input
            label="Department Name"
            value={deptForm.name}
            onChange={e => setDeptForm({ ...deptForm, name: e.target.value })}
            placeholder="e.g. General Nursing"
          />
          <Input
            label="Department Code"
            value={deptForm.code}
            onChange={e => setDeptForm({ ...deptForm, code: e.target.value })}
            placeholder="e.g. GNS"
            className="font-mono uppercase"
          />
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

export default AdminDepartments;
