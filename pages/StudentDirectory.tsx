
import React, { useState, useEffect } from 'react';
import { Student, UserRole, ResultStatus, AcademicStanding, AcademicResult, CourseOffering } from '../types';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import { Navigate, useNavigate } from 'react-router-dom';
import { fetchStudents, updateUserProfile, updateResult, fetchStudentRegisteredCourseIds, fetchAcademicConfig, getAllCourses } from '../services/firebaseService';

// Skeleton Loader Component for a "World Class" UI feel
const StudentCardSkeleton = () => (
  <div className="bg-white dark:bg-slate-800 rounded-xl p-5 border border-slate-100 dark:border-slate-700 animate-pulse">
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
  
  // Modal State
  const [selectedStudent, setSelectedStudent] = useState<Student | null>(null);
  const [activeTab, setActiveTab] = useState<'PROFILE' | 'UPLOAD'>('PROFILE');
  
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
      } catch (error) {
        console.error("Error loading students:", error);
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

  const closeStudentModal = () => {
    setSelectedStudent(null);
    setIsImageZoomed(false);
  };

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

  const filteredStudents = students.filter(s => {
    const term = searchTerm.toLowerCase();
    return s.name.toLowerCase().includes(term) || s.studentId.toLowerCase().includes(term) || s.email.toLowerCase().includes(term) || (s.program && s.program.toLowerCase().includes(term));
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Student Directory</h1>
          <p className="text-slate-500">Search, edit details, and manage individual student records.</p>
        </div>
      </div>

      {/* SEARCH BAR - Remains interactive during load */}
      <div className="bg-white dark:bg-slate-800 p-6 rounded-xl shadow-sm border border-slate-100 dark:border-slate-700">
          <div className="relative">
              <i className="fa-solid fa-magnifying-glass absolute left-4 top-3.5 text-slate-400 text-lg"></i>
              <input 
                type="text" 
                placeholder="Search by Name, Index Number, Program or Email..." 
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-12 pr-10 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 text-lg shadow-sm outline-none transition"
              />
              {searchTerm && (
                  <button onClick={() => setSearchTerm('')} className="absolute right-4 top-3.5 text-slate-400 hover:text-slate-600 transition">
                      <i className="fa-solid fa-xmark text-lg"></i>
                  </button>
              )}
          </div>
          <div className="mt-2 text-xs flex justify-end items-center gap-2">
              {loading ? (
                <span className="text-brand-500 flex items-center gap-1 font-medium">
                  <i className="fa-solid fa-circle-notch fa-spin"></i> Synchronizing with Cloud...
                </span>
              ) : (
                <span className="text-slate-500 italic">Showing {filteredStudents.length} students</span>
              )}
          </div>
      </div>

      {/* CONTENT AREA */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
          {loading ? (
              // Display 8 skeletons while fetching
              [...Array(8)].map((_, i) => <StudentCardSkeleton key={i} />)
          ) : filteredStudents.length === 0 ? (
              <div className="col-span-full py-20 text-center bg-white dark:bg-slate-800 rounded-xl border border-dashed border-slate-300 dark:border-slate-700">
                  <i className="fa-solid fa-user-slash text-4xl mb-4 text-slate-300"></i>
                  <p className="text-slate-500 text-lg font-medium">No students found matching your criteria.</p>
                  <button onClick={() => setSearchTerm('')} className="mt-2 text-brand-600 hover:underline text-sm font-bold">Clear search</button>
              </div>
          ) : (
              filteredStudents.map(student => (
                  <div 
                    key={student.id} 
                    onClick={() => openStudentModal(student)}
                    className="bg-white dark:bg-slate-800 rounded-xl p-5 border border-slate-200 dark:border-slate-700 hover:border-brand-400 dark:hover:border-brand-500 hover:shadow-md cursor-pointer transition-all duration-300 group relative overflow-hidden hover:-translate-y-1 animate-fade-in"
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
                              <span className={`text-xs px-2 py-0.5 rounded-full uppercase font-bold ${
                                  student.status === 'Active' || student.status === 'Alumni' 
                                  ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400' 
                                  : 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400'
                              }`}>
                                  {student.status}
                              </span>
                          </div>
                      </div>
                  </div>
              ))
          )}
      </div>

      {/* DETAIL MODAL */}
      {selectedStudent && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 animate-fade-in">
              <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={closeStudentModal} />
              <div className="relative bg-white dark:bg-slate-900 rounded-2xl w-full max-w-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh] animate-zoom-in">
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
                                  <span className="px-2 py-0.5 bg-slate-800 border border-slate-700 rounded text-xs text-slate-300 font-bold uppercase tracking-wide">Level {selectedStudent.level}</span>
                                  <span className="px-2 py-0.5 bg-brand-900/50 border border-brand-800 rounded text-xs text-brand-200 font-bold uppercase tracking-wide">{selectedStudent.program}</span>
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
                                      <button type="submit" disabled={savingProfile} className="px-5 py-2.5 bg-slate-900 dark:bg-slate-700 text-white rounded-lg hover:bg-slate-800 text-sm font-medium shadow-lg transition-all transform hover:-translate-y-0.5 disabled:opacity-60 flex items-center gap-2">
                                    {savingProfile && <i className="fa-solid fa-spinner fa-spin"></i>}
                                    {savingProfile ? 'Saving...' : 'Update Profile'}
                                  </button>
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
                                  <div className="flex flex-col items-center justify-center gap-3 py-10 text-center">
                                      <i className="fa-solid fa-book-open-reader text-3xl text-slate-300 dark:text-slate-600"></i>
                                      <p className="text-slate-500 dark:text-slate-400 font-medium">No registered courses found for this student</p>
                                      <p className="text-xs text-slate-400 dark:text-slate-500">The student has no course registrations for the current semester.</p>
                                  </div>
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
                                      <button type="submit" disabled={savingUpload} className="w-full py-3.5 bg-brand-600 text-white rounded-xl hover:bg-brand-700 font-bold shadow-lg transition-all transform hover:-translate-y-0.5 flex items-center justify-center gap-2 disabled:opacity-60">
                                          {savingUpload ? <><i className="fa-solid fa-spinner fa-spin"></i>Saving...</> : <><i className="fa-solid fa-cloud-arrow-up"></i>Submit Result</>}
                                      </button>
                                  </form>
                              )}
                          </div>
                      )}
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
