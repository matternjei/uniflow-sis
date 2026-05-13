
import React, { useState, useEffect } from 'react';
import { Student, UserRole, AcademicStanding } from '../types';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import { Navigate, useNavigate } from 'react-router-dom';
import { getStudents } from '../services/dataService';
import { PageHeader, Badge, Button, Card, Input, EmptyState } from '../components/ui';

// Skeleton Loader Component for a "World Class" UI feel
const StudentCardSkeleton = () => (
  <div className="bg-white dark:bg-slate-800 rounded-[24px] p-5 border border-[#bec9c5]/70 dark:border-slate-700 animate-pulse shadow-soft">
    <div className="flex items-center gap-4 mb-4">
      <div className="w-14 h-14 rounded-full bg-slate-200 dark:bg-slate-700"></div>
      <div className="flex-1 space-y-2">
        <div className="h-4 bg-slate-200 dark:bg-slate-700 rounded w-3/4"></div>
        <div className="h-3 bg-slate-100 dark:bg-slate-700 rounded w-1/2"></div>
      </div>
    </div>
    <div className="space-y-3 pt-2 border-t border-[#bec9c5]/50 dark:border-slate-700">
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
  

  // Permission Check — role-based until RBAC migration is applied
  if (user?.role !== UserRole.HOD && user?.role !== UserRole.ADMIN) {
    return <Navigate to="/" replace />;
  }

  // Fetch Data from Firestore
  useEffect(() => {
    const loadData = async () => {
      setLoading(true);
      try {
        const fetchedStudents = await getStudents();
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

  const openStudentProfile = (student: Student) => {
    navigate(`/student-directory/${student.studentId || student.id}`);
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
    <div className="space-y-5 pb-20">
      <PageHeader
        title="Student Directory"
        subtitle="Search students and open individual records."
        icon="fa-solid fa-users"
        actions={
          <div className="flex items-center gap-1 bg-brand-50 dark:bg-slate-800 rounded-2xl p-1 border border-[#bec9c5]/60 dark:border-slate-700">
            <button
              onClick={() => { setViewMode('grid'); localStorage.setItem('uniflow_directory_view', 'grid'); }}
              className={`p-2 rounded-xl transition-all ${viewMode === 'grid' ? 'bg-white dark:bg-slate-700 shadow-sm text-brand-700' : 'text-slate-400 hover:text-slate-600'}`}
              title="Grid View"
            >
              <i className="fa-solid fa-grid-2 text-sm"></i>
            </button>
            <button
              onClick={() => { setViewMode('list'); localStorage.setItem('uniflow_directory_view', 'list'); }}
              className={`p-2 rounded-xl transition-all ${viewMode === 'list' ? 'bg-white dark:bg-slate-700 shadow-sm text-brand-700' : 'text-slate-400 hover:text-slate-600'}`}
              title="List View"
            >
              <i className="fa-solid fa-list text-sm"></i>
            </button>
          </div>
        }
      />

      {/* SEARCH BAR - Remains interactive during load */}
      <Card variant="panel">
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
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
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
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {filteredStudents.map(student => (
              <div
                key={student.id}
                onClick={() => openStudentProfile(student)}
                className="group relative cursor-pointer overflow-hidden rounded-[24px] border border-[#bec9c5]/70 bg-white p-4 shadow-soft transition-all duration-300 hover:-translate-y-0.5 hover:border-brand-400 hover:shadow-soft-hover dark:border-slate-700 dark:bg-slate-800 dark:hover:border-brand-500"
              >
                  <div className="absolute top-0 right-0 p-3 opacity-0 group-hover:opacity-100 transition-opacity">
                      <i className="fa-solid fa-pen-to-square text-brand-500"></i>
                  </div>
                  <div className="flex items-center gap-4 mb-4">
                      <img src={student.avatarUrl || `https://ui-avatars.com/api/?name=${student.name}`} alt={student.name} className="w-14 h-14 rounded-2xl bg-slate-100 object-cover border border-[#bec9c5]/70 dark:border-slate-700" />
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
                      <div className="flex justify-between text-slate-600 dark:text-slate-400 pt-1 border-t border-[#bec9c5]/60 dark:border-slate-700">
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
        <Card padding="none" variant="panel">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#f1f8f7] dark:bg-slate-900/50 text-slate-500 dark:text-slate-400 font-medium">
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
                    className="hover:bg-[#f1f8f7]/70 dark:hover:bg-slate-800/50 transition cursor-pointer"
                    onClick={() => openStudentProfile(student)}
                  >
                    <td className="px-6 py-3">
                      <div className="flex items-center gap-3">
                        <img src={student.avatarUrl || `https://ui-avatars.com/api/?name=${student.name}`} alt={student.name} className="w-9 h-9 rounded-xl bg-slate-100 object-cover border border-[#bec9c5]/70 dark:border-slate-700" />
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
                      <Button variant="ghost" size="sm" icon="fa-solid fa-pen-to-square" onClick={(e: React.MouseEvent) => { e.stopPropagation(); openStudentProfile(student); }} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

    </div>
  );
};

export default StudentDirectory;
