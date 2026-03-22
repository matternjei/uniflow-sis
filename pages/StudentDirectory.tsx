
import React, { useState, useEffect, useCallback } from 'react';
import { Student, UserRole, ResultStatus, AcademicStanding, AcademicResult, CourseOffering } from '../types';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import { Navigate, useNavigate } from 'react-router-dom';
import { fetchStudents, updateUserProfile, updateResult, fetchStudentRegisteredCourseIds, fetchAcademicConfig, getAllCourses } from '../services/firebaseService';
import { PageHeader, Badge, Button, Card, Input, EmptyState } from '../components/ui';
import StudentTimeline from '../components/StudentTimeline';

// Skeleton Loader Component for a "World Class" UI feel
const StudentCardSkeleton = () => (
  <div className="bg-white dark:bg-slate-800 rounded-2xl p-5 border border-slate-100 dark:border-slate-700 animate-pulse">
    <div className="flex items-center gap-4 mb-4">
      <div className="w-14 h-14 rounded-full bg-slate-200 dark:bg-slate-700"></div>
      <div className="flex-1 space-y-2">
        <div className="h-4 bg-slate-200 dark:bg-slate-700 rounded w-3/4"></div>
        <div className="h-3 bg-slate-100 dark:bg-slate-700 rounded w-1/2"></div>
      </div>
    </div>
    <div className="space-y-3 pt-2 border-t border-slate-50 dark:border-slate-700">
      <div className="flex justify-between">
        <div className="h-3 bg-slate-100 dark:bg-slate-700 rounded w-1/4"></div>
        <div className="h-3 bg-slate-100 dark:bg-slate-700 rounded w-1/3"></div>
      </div>
      <div className="flex justify-between">
        <div className="h-3 bg-slate-100 dark:bg-slate-700 rounded w-1/4"></div>
        <div className="h-3 bg-slate-100 dark:bg-slate-700 rounded w-1/2"></div>
      </div>
      <div className="h-6 bg-slate-50 dark:bg-slate-700 rounded-full w-2/3 mt-2"></div>
    </div>
  </div>
);

const StudentDirectory: React.FC = () => {
  const { user } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  
  // Data State
  const [students, setStudents] = useState<Student[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');

  // View Mode State (persisted in localStorage)
  const [viewMode, setViewMode] = useState<'grid' | 'list'>(() => {
    return (localStorage.getItem('uniflow_directory_view') as 'grid' | 'list') || 'grid';
  });
  
  // Modal State
  const [selectedStudent, setSelectedStudent] = useState<Student | null>(null);
  const [activeTab, setActiveTab] = useState<'PROFILE' | 'UPLOAD' | 'TIMELINE'>('PROFILE');
  
  // Animation & Interaction State
  const [isImageZoomed, setIsImageZoomed] = useState(false);

  // Edit Profile Form
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingUpload, setSavingUpload] = useState(false);

  // Upload Result Form
  const [uploadCourseId, setUploadCourseId] = useState('');
  const [uploadScore, setUploadScore] = useState('');
  const [registeredCourses, setRegisteredCourses] = useState<CourseOffering[]>([]);
  const [loadingCourses, setLoadingCourses] = useState(false);

  // Permission Check
  if (user?.role !== UserRole.HOD && user?.role !== UserRole.ADMIN) {
    return <Navigate to="/" replace />;
  }

  // Fetch Data from Firestore
  useEffect(() => {
    const loadData = async () => {
      setLoading(true);
      try {
        const fetchedStudents = await fetchStudents();
        const mappedStudents: Student[] = fetchedStudents.map((u: any) => ({
            ...u,
            studentId: u.studentId || u.id,
            name: u.name || 'Unknown',
            email: u.email || '',
            level: u.level || 100,
            program: u.program || 'General Nursing',
            department: u.department || 'Nursing',
            status: u.status || 'Active',
            gpa: u.gpa !== undefined ? u.gpa : 0.0,
            cgpa: u.cgpa !== undefined ? u.cgpa : 0.0,
            creditsEarned: u.creditsEarned !== undefined ? u.creditsEarned : 0,
            academicStanding: u.academicStanding || AcademicStanding.GOOD_STANDING,
            attendanceDaysMissed: u.attendanceDaysMissed || 0,
            failedCoursesCount: u.failedCoursesCount || 0,
            isDeferred: !!u.isDeferred,
            avatarUrl: u.avatarUrl
        }));
        setStudents(mappedStudents);
      } catch (error: any) {
        console.error("Error loading students:", error);
        showToast(error?.code === 'permission-denied'
          ? 'Permission denied. Your account may need re-authentication — try logging out and back in.'
          : `Failed to load students: ${error?.message || 'Unknown error'}`, 'error');
      } finally {
        // Artificially delay slightly for smooth transition if data is too fast
        setTimeout(() => setLoading(false), 600);
      }
    };
    loadData();
  }, []);

  // --- ACTIONS ---

  const openStudentModal = async (student: Student) => {
    setSelectedStudent(student);
    setEditName(student.name);
    setEditEmail(student.email);
    setActiveTab('PROFILE');
    setUploadScore('');
    setUploadCourseId('');
    setRegisteredCourses([]);
    setIsImageZoomed(false);

    // Fetch this student's registered courses for the current semester
    setLoadingCourses(true);
    try {
      const [config, allCourses] = await Promise.all([fetchAcademicConfig(), getAllCourses()]);
      const registeredIds = await fetchStudentRegisteredCourseIds(
        student.studentId,
        config.academicYear,
        config.semester
      );
      const filtered = allCourses.filter(c => registeredIds.includes(c.id));
      setRegisteredCourses(filtered);
      if (filtered.length > 0) {
        setUploadCourseId(filtered[0].id);
      }
    } catch (err) {
      console.error('Failed to load registered courses:', err);
      setRegisteredCourses([]);
    } finally {
      setLoadingCourses(false);
    }
  };

  const closeStudentModal = useCallback(() => {
    setSelectedStudent(null);
    setIsImageZoomed(false);
  }, []);

  // Scroll lock when modal is open
  useEffect(() => {
    if (selectedStudent) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => { document.body.style.overflow = ''; };
  }, [selectedStudent]);

  // Escape key to close modal
  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeStudentModal();
    };
    if (selectedStudent) {
      document.addEventListener('keydown', handleEscape);
    }
    return () => document.removeEventListener('keydown', handleEscape);
  }, [selectedStudent, closeStudentModal]);

  const handleUpdateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStudent) return;
    setSavingProfile(true);
    try {
      await updateUserProfile(selectedStudent.id, { name: editName, email: editEmail });
      const updated = { ...selectedStudent, name: editName, email: editEmail };
      setSelectedStudent(updated);
      setStudents(prev => prev.map(s => s.id === updated.id ? updated : s));
      showToast(`Profile updated for ${editName}`, 'success');
    } catch (err) {
      console.error('Failed to update profile:', err);
      showToast('Failed to update profile. Please try again.', 'error');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleUploadResult = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStudent) return;
    const course = registeredCourses.find(c => c.id === uploadCourseId);
    if (!course) return;
    const scoreNum = Number(uploadScore);
    const grade = scoreNum >= 80 ? 'A' : scoreNum >= 75 ? 'B+' : scoreNum >= 70 ? 'B' : scoreNum >= 65 ? 'C+' : scoreNum >= 60 ? 'C' : scoreNum >= 55 ? 'D+' : scoreNum >= 50 ? 'D' : 'E';
    const newResult: AcademicResult = {
      id: `${selectedStudent.studentId}_${course.course.code.replace(/\s/g, '')}_manual_${Date.now()}`,
      studentName: selectedStudent.name,
      studentId: selectedStudent.studentId,
      courseCode: course.course.code,
      quizScore: 0,
      midsemScore: 0,
      examScore: scoreNum,
      score: scoreNum,
      grade,
      status: ResultStatus.SUBMITTED,
      isCAPublished: false,
    };
    setSavingUpload(true);
    try {
      await updateResult(newResult);
      showToast(`Result submitted for ${selectedStudent.name}`, 'success');
      setUploadScore('');
    } catch (err) {
      console.error('Failed to save result:', err);
      showToast('Failed to save result. Please try again.', 'error');
    } finally {
      setSavingUpload(false);
    }
  };

  const navigateToTranscript = () => {
    if (selectedStudent) {
        navigate('/results', { state: { targetStudentId: selectedStudent.studentId, targetStudentName: selectedStudent.name } });
    }
  };

  const toggleViewMode = () => {
    const next = viewMode === 'grid' ? 'list' : 'grid';
    setViewMode(next);
    localStorage.setItem('uniflow_directory_view', next);
  };

  const filteredStudents = students.filter(s => {
    const term = searchTerm.toLowerCase();
    return s.name.toLowerCase().includes(term) || s.studentId.toLowerCase().includes(term) || s.email.toLowerCase().includes(term) || (s.program && s.program.toLowerCase().includes(term));
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Student Directory"
        subtitle="Search, edit details, and manage individual student records."
        icon="fa-solid fa-users"
        actions={
          <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 rounded-lg p-1">
            <button
              onClick={() => { setViewMode('grid'); localStorage.setItem('uniflow_directory_view', 'grid'); }}
              className={`p-2 rounded-md transition-all ${viewMode === 'grid' ? 'bg-white dark:bg-slate-700 shadow-sm text-brand-600' : 'text-slate-400 hover:text-slate-600'}`}
              title="Grid View"
            >
              <i className="fa-solid fa-grid-2 text-sm"></i>
            </button>
            <button
              onClick={() => { setViewMode('list'); localStorage.setItem('uniflow_directory_view', 'list'); }}
              className={`p-2 rounded-md transition-all ${viewMode === 'list' ? 'bg-white dark:bg-slate-700 shadow-sm text-brand-600' : 'text-slate-400 hover:text-slate-600'}`}
              title="List View"
            >
              <i className="fa-solid fa-list text-sm"></i>
            </button>
          </div>
        }
      />

      {/* SEARCH BAR - Remains interactive during load */}
      <Card>
          <Input
            icon="fa-solid fa-magnifying-glass"
            placeholder="Search by Name, Index Number, Program or Email..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="text-lg py-3"
          />
          {searchTerm && (
              <button onClick={() => setSearchTerm('')} className="absolute right-10 top-[50%] -translate-y-1/2 text-slate-400 hover:text-slate-600 transition">
                  <i className="fa-solid fa-xmark text-lg"></i>
              </button>
          )}
          <div className="mt-2 text-xs flex justify-end items-center gap-2">
              {loading ? (
                <span className="text-brand-500 flex items-center gap-1 font-medium">
                  <i className="fa-solid fa-circle-notch fa-spin"></i> Synchronizing with Cloud...
                </span>
              ) : (
                <span className="text-slate-500 italic">Showing {filteredStudents.length} students</span>
              )}
          </div>
      </Card>

      {/* CONTENT AREA */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
          {[...Array(8)].map((_, i) => <StudentCardSkeleton key={i} />)}
        </div>
      ) : filteredStudents.length === 0 ? (
        <EmptyState
          icon="fa-solid fa-user-slash"
          title="No students found matching your criteria."
          actionLabel="Clear search"
          onAction={() => setSearchTerm('')}
        />
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
          {filteredStudents.map(student => (
              <div
                key={student.id}
                onClick={() => openStudentModal(student)}
                className="bg-white dark:bg-slate-800 rounded-2xl p-5 border border-slate-200 dark:border-slate-700 hover:border-brand-400 dark:hover:border-brand-500 hover:shadow-md cursor-pointer transition-all duration-300 group relative overflow-hidden hover:-translate-y-1 animate-fade-in"
              >
                  <div className="absolute top-0 right-0 p-3 opacity-0 group-hover:opacity-100 transition-opacity">
                      <i className="fa-solid fa-pen-to-square text-brand-500"></i>
                  </div>
                  <div className="flex items-center gap-4 mb-4">
                      <img src={student.avatarUrl || `https://ui-avatars.com/api/?name=${student.name}`} alt={student.name} className="w-14 h-14 rounded-full bg-slate-100 object-cover border border-slate-100 dark:border-slate-700" />
                      <div>
                          <h3 className="font-bold text-slate-900 dark:text-white line-clamp-1 group-hover:text-brand-600 transition-colors">{student.name}</h3>
                          <p className="text-xs font-mono text-slate-500">{student.studentId}</p>
                      </div>
                  </div>
                  <div className="space-y-2 text-sm">
                      <div className="flex justify-between text-slate-600 dark:text-slate-400">
                          <span>Level:</span>
                          <span className="font-medium text-slate-900 dark:text-white">{student.level}</span>
                      </div>
                      <div className="flex justify-between text-slate-600 dark:text-slate-400">
                          <span>Program:</span>
                          <span className="font-medium text-slate-900 dark:text-white truncate max-w-[120px]" title={student.program}>{student.program}</span>
                      </div>
                      <div className="flex justify-between text-slate-600 dark:text-slate-400">
                          <span>CGPA:</span>
                          <span className={`font-bold ${student.cgpa < 1.5 ? 'text-red-500' : 'text-emerald-600'}`}>
                              {student.cgpa ? student.cgpa.toFixed(2) : '0.00'}
                          </span>
                      </div>
                      <div className="flex justify-between text-slate-600 dark:text-slate-400 pt-1 border-t border-slate-100 dark:border-slate-700">
                          <span>Status:</span>
                          <Badge variant={student.status === 'Active' || student.status === 'Alumni' ? 'success' : 'warning'} size="sm">
                              {student.status}
                          </Badge>
                      </div>
                  </div>
              </div>
          ))}
        </div>
      ) : (
        /* LIST VIEW */
        <Card padding="none">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 dark:bg-slate-900/50 text-slate-500 dark:text-slate-400 font-medium">
                <tr>
                  <th className="px-6 py-4">Student</th>
                  <th className="px-6 py-4">Index Number</th>
                  <th className="px-6 py-4">Program</th>
                  <th className="px-6 py-4">Level</th>
                  <th className="px-6 py-4">CGPA</th>
                  <th className="px-6 py-4">Status</th>
                  <th className="px-6 py-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                {filteredStudents.map(student => (
                  <tr
                    key={student.id}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition cursor-pointer"
                    onClick={() => openStudentModal(student)}
                  >
                    <td className="px-6 py-3">
                      <div className="flex items-center gap-3">
                        <img src={student.avatarUrl || `https://ui-avatars.com/api/?name=${student.name}`} alt={student.name} className="w-9 h-9 rounded-full bg-slate-100 object-cover border border-slate-100 dark:border-slate-700" />
                        <div>
                          <p className="font-bold text-slate-900 dark:text-white">{student.name}</p>
                          <p className="text-xs text-slate-500">{student.email}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-3 font-mono text-slate-700 dark:text-slate-300">{student.studentId}</td>
                    <td className="px-6 py-3 text-slate-600 dark:text-slate-400 max-w-[160px] truncate" title={student.program}>{student.program}</td>
                    <td className="px-6 py-3 text-slate-900 dark:text-white font-medium">{student.level}</td>
                    <td className="px-6 py-3">
                      <span className={`font-bold ${student.cgpa < 1.5 ? 'text-red-500' : 'text-emerald-600'}`}>
                        {student.cgpa ? student.cgpa.toFixed(2) : '0.00'}
                      </span>
                    </td>
                    <td className="px-6 py-3">
                      <Badge variant={student.status === 'Active' || student.status === 'Alumni' ? 'success' : 'warning'} size="sm">
                        {student.status}
                      </Badge>
                    </td>
                    <td className="px-6 py-3 text-right">
                      <Button variant="ghost" size="sm" icon="fa-solid fa-pen-to-square" onClick={(e: React.MouseEvent) => { e.stopPropagation(); openStudentModal(student); }} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* DETAIL MODAL */}
      {selectedStudent && (
          <div className="fixed inset-0 z-50 overflow-y-auto" style={{ animation: 'fadeIn 0.2s ease-out forwards' }}>
              <div className="fixed inset-0 bg-black/60 backdrop-blur-sm" onClick={closeStudentModal} />
              <div className="flex min-h-full items-end sm:items-center justify-center p-2 sm:p-4">
              <div className="relative bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-2xl w-full max-w-2xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh] sm:max-h-[90vh]" style={{ animation: 'modalSlideIn 0.3s cubic-bezier(0.34, 1.56, 0.64, 1) forwards' }}>
                  <div className="bg-slate-900 text-white p-6 flex justify-between items-start">
                      <div className="flex gap-6">
                          <div className="relative group cursor-zoom-in" onClick={() => setIsImageZoomed(true)}>
                            <img src={selectedStudent.avatarUrl || `https://ui-avatars.com/api/?name=${selectedStudent.name}`} alt={selectedStudent.name} className="w-24 h-24 rounded-xl border-4 border-slate-800 bg-white object-cover shadow-lg transition-transform duration-300 group-hover:scale-105" />
                            <div className="absolute inset-0 flex items-center justify-center bg-black/20 opacity-0 group-hover:opacity-100 transition-opacity rounded-xl">
                                <i className="fa-solid fa-magnifying-glass-plus text-white drop-shadow-md"></i>
                            </div>
                          </div>
                          <div className="mt-1">
                              <h2 className="text-2xl font-bold">{selectedStudent.name}</h2>
                              <p className="text-slate-400 font-mono text-lg">{selectedStudent.studentId}</p>
                              <div className="flex gap-2 mt-3 flex-wrap">
                                  <Badge variant="neutral" size="sm">Level {selectedStudent.level}</Badge>
                                  <Badge variant="default" size="sm">{selectedStudent.program}</Badge>
                              </div>
                          </div>
                      </div>
                      <button onClick={closeStudentModal} className="text-slate-500 hover:text-white transition-colors bg-slate-800 hover:bg-slate-700 p-2 rounded-full w-8 h-8 flex items-center justify-center">
                          <i className="fa-solid fa-xmark"></i>
                      </button>
                  </div>

                  <div className="flex border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50">
                      <button onClick={() => setActiveTab('PROFILE')} className={`flex-1 py-4 text-sm font-bold uppercase tracking-wider transition-all relative ${activeTab === 'PROFILE' ? 'text-brand-600 bg-white dark:bg-slate-900' : 'text-slate-500 hover:text-slate-700 dark:text-slate-400'}`}>
                          <i className="fa-solid fa-user-pen mr-2"></i> Profile & Actions
                          {activeTab === 'PROFILE' && <div className="absolute top-0 left-0 right-0 h-1 bg-brand-600"></div>}
                      </button>
                      <button onClick={() => setActiveTab('UPLOAD')} className={`flex-1 py-4 text-sm font-bold uppercase tracking-wider transition-all relative ${activeTab === 'UPLOAD' ? 'text-brand-600 bg-white dark:bg-slate-900' : 'text-slate-500 hover:text-slate-700 dark:text-slate-400'}`}>
                          <i className="fa-solid fa-file-arrow-up mr-2"></i> Upload Result
                          {activeTab === 'UPLOAD' && <div className="absolute top-0 left-0 right-0 h-1 bg-brand-600"></div>}
                      </button>
                      <button onClick={() => setActiveTab('TIMELINE')} className={`flex-1 py-4 text-sm font-bold uppercase tracking-wider transition-all relative ${activeTab === 'TIMELINE' ? 'text-brand-600 bg-white dark:bg-slate-900' : 'text-slate-500 hover:text-slate-700 dark:text-slate-400'}`}>
                          <i className="fa-solid fa-timeline mr-2"></i> Timeline
                          {activeTab === 'TIMELINE' && <div className="absolute top-0 left-0 right-0 h-1 bg-brand-600"></div>}
                      </button>
                  </div>

                  <div className="p-8 overflow-y-auto">
                      {activeTab === 'PROFILE' && (
                          <div key="profile" className="space-y-8 animate-slide-up">
                              <form onSubmit={handleUpdateProfile} className="space-y-5">
                                  <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider border-b border-slate-100 dark:border-slate-800 pb-2">Edit Details</h3>
                                  <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                                      <div>
                                          <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">Full Name</label>
                                          <input type="text" value={editName} onChange={(e) => setEditName(e.target.value)} className="w-full p-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 dark:text-white focus:ring-2 focus:ring-brand-500 outline-none shadow-sm transition-all" />
                                      </div>
                                      <div>
                                          <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">Email Address</label>
                                          <input type="email" value={editEmail} onChange={(e) => setEditEmail(e.target.value)} className="w-full p-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 dark:text-white focus:ring-2 focus:ring-brand-500 outline-none shadow-sm transition-all" />
                                      </div>
                                  </div>
                                  <div className="flex justify-end">
                                      <Button type="submit" variant="primary" loading={savingProfile} className="bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 shadow-lg">
                                    {savingProfile ? 'Saving...' : 'Update Profile'}
                                  </Button>
                                  </div>
                              </form>

                              {/* Extended student profile fields */}
                              {(selectedStudent.dateOfBirth || selectedStudent.sex || selectedStudent.admissionNumber || selectedStudent.nationalId || selectedStudent.nmcIndexNumber || selectedStudent.sponsorType || selectedStudent.nextOfKinName) && (
                                <div className="pt-2">
                                  <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider border-b border-slate-100 dark:border-slate-800 pb-2 mb-4">Student Information</h3>
                                  <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                                    {[
                                      { label: 'Date of Birth', value: selectedStudent.dateOfBirth },
                                      { label: 'Sex', value: selectedStudent.sex },
                                      { label: 'Admission No.', value: selectedStudent.admissionNumber },
                                      { label: 'National ID', value: selectedStudent.nationalId },
                                      { label: 'NMC Index No.', value: selectedStudent.nmcIndexNumber },
                                      { label: 'Sponsor Type', value: selectedStudent.sponsorType },
                                      { label: 'Next of Kin', value: selectedStudent.nextOfKinName },
                                      { label: 'Kin Phone', value: selectedStudent.nextOfKinPhone },
                                      { label: 'Relationship', value: selectedStudent.nextOfKinRelation },
                                    ].filter(f => f.value).map(f => (
                                      <div key={f.label} className="p-3 bg-slate-50 dark:bg-slate-900/50 rounded-lg border border-slate-100 dark:border-slate-700">
                                        <p className="text-[10px] text-slate-400 uppercase font-bold tracking-wide">{f.label}</p>
                                        <p className="text-sm font-medium text-slate-900 dark:text-white mt-0.5 break-words">{f.value}</p>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}

                              <div className="pt-2">
                                  <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider border-b border-slate-100 dark:border-slate-800 pb-2 mb-4">Quick Actions</h3>
                                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                      <button onClick={navigateToTranscript} className="flex items-center gap-4 p-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-brand-500 hover:bg-brand-50 dark:hover:bg-brand-900/20 transition-all duration-200 group text-left shadow-sm">
                                          <div className="w-12 h-12 rounded-full bg-brand-100 text-brand-600 flex items-center justify-center group-hover:bg-brand-600 group-hover:text-white transition-colors duration-300"><i className="fa-solid fa-file-invoice text-xl"></i></div>
                                          <div className="flex-1"><p className="font-bold text-slate-900 dark:text-white group-hover:text-brand-700 dark:group-hover:text-brand-400">Academic Transcript</p><p className="text-xs text-slate-500">View official records</p></div>
                                          <i className="fa-solid fa-chevron-right ml-auto text-slate-300 group-hover:translate-x-1 transition-transform"></i>
                                      </button>
                                      <button onClick={() => navigate('/admin/audit')} className="flex items-center gap-4 p-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-amber-500 hover:bg-amber-50 dark:hover:bg-amber-900/20 transition-all duration-200 group text-left shadow-sm">
                                          <div className="w-12 h-12 rounded-full bg-amber-100 text-amber-600 flex items-center justify-center group-hover:bg-amber-600 group-hover:text-white transition-colors duration-300"><i className="fa-solid fa-user-shield text-xl"></i></div>
                                          <div className="flex-1"><p className="font-bold text-slate-900 dark:text-white group-hover:text-amber-700 dark:group-hover:text-amber-400">Audit Logs</p><p className="text-xs text-slate-500">View activity history</p></div>
                                          <i className="fa-solid fa-chevron-right ml-auto text-slate-300 group-hover:translate-x-1 transition-transform"></i>
                                      </button>
                                  </div>
                              </div>
                          </div>
                      )}

                      {activeTab === 'TIMELINE' && (
                          <div key="timeline" className="animate-slide-up">
                              <StudentTimeline student={selectedStudent} />
                          </div>
                      )}

                      {activeTab === 'UPLOAD' && (
                          <div key="upload" className="space-y-6 animate-slide-up">
                              <div className="p-4 bg-blue-50 dark:bg-blue-900/20 border border-blue-100 dark:border-blue-900/30 rounded-xl text-sm text-blue-700 dark:text-blue-300 flex gap-3">
                                  <i className="fa-solid fa-circle-info mt-0.5 text-lg"></i>
                                  <p>This will immediately add a result record for <strong>{selectedStudent.name}</strong>. It will be marked as <span className="font-bold uppercase">Submitted</span>.</p>
                              </div>
                              {loadingCourses ? (
                                  <div className="flex items-center justify-center gap-3 py-10 text-slate-500">
                                      <i className="fa-solid fa-circle-notch fa-spin text-brand-500 text-xl"></i>
                                      <span className="text-sm font-medium">Loading registered courses...</span>
                                  </div>
                              ) : registeredCourses.length === 0 ? (
                                  <EmptyState
                                      icon="fa-solid fa-book-open-reader"
                                      title="No registered courses found for this student"
                                      description="The student has no course registrations for the current semester."
                                  />
                              ) : (
                                  <form onSubmit={handleUploadResult} className="space-y-5">
                                      <div>
                                          <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">Select Course</label>
                                          <select value={uploadCourseId} onChange={(e) => setUploadCourseId(e.target.value)} className="w-full p-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 dark:text-white focus:ring-2 focus:ring-brand-500 outline-none">
                                              {registeredCourses.map(c => <option key={c.id} value={c.id}>{c.course.code} - {c.course.title}</option>)}
                                          </select>
                                      </div>
                                      <div>
                                          <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">Score (0-100)</label>
                                          <div className="relative"><input type="number" min="0" max="100" value={uploadScore} onChange={(e) => setUploadScore(e.target.value)} required className="w-full p-3 pl-4 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 dark:text-white focus:ring-2 focus:ring-brand-500 outline-none font-mono font-bold text-lg" /><span className="absolute right-4 top-3.5 text-slate-400 font-bold">/ 100</span></div>
                                      </div>
                                      <Button type="submit" variant="primary" loading={savingUpload} icon="fa-solid fa-cloud-arrow-up" fullWidth size="lg" className="shadow-lg">
                                          {savingUpload ? 'Saving...' : 'Submit Result'}
                                      </Button>
                                  </form>
                              )}
                          </div>
                      )}
                  </div>
              </div>
              </div>
          </div>
      )}

      {/* IMAGE ZOOM LIGHTBOX */}
      {isImageZoomed && selectedStudent && (
        <div className="fixed inset-0 z-[60] bg-black/90 backdrop-blur-md flex items-center justify-center animate-fade-in cursor-zoom-out p-4" onClick={() => setIsImageZoomed(false)}>
            <div className="relative w-full max-w-4xl h-full flex flex-col items-center justify-center">
                 <img src={selectedStudent.avatarUrl || `https://ui-avatars.com/api/?name=${selectedStudent.name}`} alt={selectedStudent.name} className="max-h-[85vh] max-w-full rounded-lg shadow-2xl animate-zoom-in object-contain" />
                <div className="mt-4 text-center"><h2 className="text-white text-2xl font-bold">{selectedStudent.name}</h2><p className="text-slate-400 font-mono">{selectedStudent.studentId}</p></div>
                <button onClick={() => setIsImageZoomed(false)} className="absolute top-4 right-4 text-white/50 hover:text-white p-2 rounded-full bg-black/20 hover:bg-white/10 transition-colors"><i className="fa-solid fa-xmark text-3xl"></i></button>
            </div>
        </div>
      )}
    </div>
  );
};

export default StudentDirectory;
