import { useInstitution } from '../services/api/institutionService';
import InitialsAvatar from '../components/ui/InitialsAvatar';
import React, { useMemo, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useOfficialTranscript } from '../hooks/useTranscript';
import { TranscriptView } from '../components/TranscriptView';
import { searchStudents, demoteStudent } from '../services/dataService';
import { downloadOfficialTranscript } from '../services/pdfService';
import { useToast } from '../components/Toast';
import { orderTranscript } from '../utils/transcriptOrdering';
import { UserRole } from '../types';
import type { Student } from '../types';

/**
 * GenerateTranscript Page (Admin/HOD Only)
 * Allows staff to search for a student, preview their academic transcript,
 * and perform administrative actions like demotion.
 */
const GenerateTranscript: React.FC = () => {
  const branding = useInstitution();
  const { user } = useAuth();
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedStudent, setSelectedStudent] = useState<Student | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<Student[]>([]);
  const [isDemoting, setIsDemoting] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const { showToast } = useToast();

  const { data: transcript, isLoading: isLoadingTranscript, refetch: refetchTranscript } = useOfficialTranscript(selectedStudent?.studentId);
  const orderedTranscript = useMemo(
    () => transcript ? orderTranscript(transcript) : null,
    [transcript],
  );

  if (user?.role !== UserRole.ADMIN && user?.role !== UserRole.HOD) {
    return <Navigate to="/" replace />;
  }

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchTerm.trim()) return;

    setIsSearching(true);
    try {
      const results = await searchStudents(searchTerm);
      setSearchResults(results);
      if (results.length === 0) {
        showToast('No students found matching that index number.', 'info');
      }
    } catch (err) {
      showToast('Error searching for students.', 'error');
    } finally {
      setIsSearching(false);
    }
  };

  const handleSelectStudent = (student: Student) => {
    setSelectedStudent(student);
    setSearchResults([]);
    setSearchTerm('');
  };

  const handleDownload = async () => {
    if (!orderedTranscript) return;
    setIsDownloading(true);
    try {
      const latest = await refetchTranscript();
      if (latest.error || !latest.data) throw latest.error ?? new Error('Transcript unavailable');
      const freshTranscript = orderTranscript(latest.data);
      await downloadOfficialTranscript(freshTranscript, freshTranscript.studentName);
    } catch (err) {
      showToast('Failed to generate PDF. Please try again.', 'error');
    } finally {
      setIsDownloading(false);
    }
  };

  const handleDemote = async () => {
    if (!selectedStudent) return;
    
    const confirmed = window.confirm(
      `Are you sure you want to demote ${selectedStudent.name || selectedStudent.studentId}? \n\n` +
      `This will decrement their programme year and record this session as a repeat year in their history.`
    );

    if (!confirmed) return;

    setIsDemoting(true);
    try {
      await demoteStudent(selectedStudent.studentId);
      showToast('Student demoted successfully.', 'success');
      refetchTranscript();
    } catch (err: any) {
      showToast(err.message || 'Failed to demote student.', 'error');
    } finally {
      setIsDemoting(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 animate-page-in">
      {/* Header Area */}
      <div className="mb-8 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black text-slate-800 dark:text-slate-100 tracking-tight">Transcript Management</h1>
          <p className="text-slate-500 dark:text-slate-400 mt-1">Search, preview, and manage student academic records.</p>
        </div>
        
        {selectedStudent && (
          <div className="flex gap-3">
            <button 
              onClick={() => setSelectedStudent(null)}
              className="px-4 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-bold hover-lift ui-interactive flex items-center gap-2"
            >
              <i className="fa-solid fa-arrow-left"></i>
              New Search
            </button>
            <button
              onClick={handleDownload}
              disabled={isDownloading || isLoadingTranscript || !orderedTranscript}
              className="px-4 py-2 rounded-xl bg-brand-600 text-white font-bold hover-lift ui-interactive flex items-center gap-2 shadow-lg shadow-brand-200 dark:shadow-none disabled:opacity-50"
            >
              <i className={`fa-solid ${isDownloading ? 'fa-circle-notch fa-spin' : 'fa-file-pdf'}`}></i>
              Download PDF
            </button>
            <button
              onClick={handleDemote}
              disabled={isDemoting}
              className="px-4 py-2 rounded-xl bg-rose-600 text-white font-bold hover-lift ui-interactive flex items-center gap-2 shadow-lg shadow-rose-200 dark:shadow-none disabled:opacity-50"
            >
              <i className={`fa-solid ${isDemoting ? 'fa-circle-notch fa-spin' : 'fa-user-minus'}`}></i>
              Demote Student
            </button>
          </div>
        )}
      </div>

      {!selectedStudent ? (
        <div className="max-w-2xl mx-auto py-12">
          {/* Search Box */}
          <div className="ui-surface p-8 shadow-soft-lg border-brand-100 dark:border-slate-700">
            <h2 className="text-xl font-bold text-slate-800 dark:text-slate-100 mb-6 flex items-center gap-2">
               <span className="w-8 h-8 rounded-lg bg-brand-100 dark:bg-brand-900/40 text-brand-600 dark:text-brand-400 flex items-center justify-center">
                 <i className="fa-solid fa-graduation-cap text-sm"></i>
               </span>
               Select Student
            </h2>
            
            <form onSubmit={handleSearch} className="relative group">
              <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-slate-400 group-focus-within:text-brand-500 transition-colors">
                <i className="fa-solid fa-magnifying-glass"></i>
              </div>
              <input 
                type="text"
                placeholder="Search by Index Number or Name..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-12 pr-4 py-4 rounded-2xl bg-slate-50 dark:bg-slate-900 border-2 border-transparent focus:border-brand-500 focus:bg-white dark:focus:bg-slate-800 outline-none transition-all font-medium text-slate-800 dark:text-slate-100 shadow-inner-soft"
              />
              <button 
                type="submit"
                disabled={isSearching}
                className="absolute right-2 top-2 bottom-2 px-6 bg-brand-600 text-white font-bold rounded-xl hover:bg-brand-700 transition-colors shadow-lg shadow-brand-200 dark:shadow-none disabled:opacity-50"
              >
                {isSearching ? <i className="fa-solid fa-circle-notch fa-spin"></i> : 'Search'}
              </button>
            </form>

            {/* Results List */}
            {searchResults.length > 0 && (
              <div className="mt-6 space-y-2 animate-slide-up">
                <p className="text-[11px] font-bold text-slate-400 uppercase tracking-widest px-2">Top Matches</p>
                {searchResults.map((student) => (
                  <button
                    key={student.id}
                    onClick={() => handleSelectStudent(student)}
                    className="w-full p-4 rounded-xl border border-slate-100 dark:border-slate-800 flex items-center gap-4 hover:bg-brand-50/50 dark:hover:bg-brand-900/10 hover:border-brand-200 dark:hover:border-brand-800 transition-all text-left group"
                  >
                    <div className="w-12 h-12 rounded-full overflow-hidden bg-slate-200 dark:bg-slate-700 border-2 border-white dark:border-slate-800 shadow-soft">
                      <InitialsAvatar src={student.avatarUrl} name={student.name} className="w-full h-full object-cover" />
                    </div>
                    <div className="flex-1">
                      <p className="font-bold text-slate-800 dark:text-slate-100 group-hover:text-brand-600 dark:group-hover:text-brand-400 transition-colors">{student.name || 'No Name'}</p>
                      <p className="text-sm text-slate-500 dark:text-slate-400">{student.studentId}</p>
                    </div>
                    <div className="text-brand-600 dark:text-brand-400 opacity-0 group-hover:opacity-100 transition-opacity pr-2">
                       <i className="fa-solid fa-chevron-right"></i>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="mt-12 text-center text-slate-400 space-y-4">
             <div className="flex justify-center gap-8 italic font-medium opacity-50">
                <i className="fa-solid fa-print"></i>
                <i className="fa-solid fa-file-export"></i>
                <i className="fa-solid fa-shield-halved"></i>
             </div>
             <p className="text-sm">Secure academic record portal governed by {branding.shortName} regulations.</p>
          </div>
        </div>
      ) : isLoadingTranscript || !orderedTranscript ? (
        <div className="animate-slide-up">
          <TranscriptView
            transcript={{
              studentId: selectedStudent.studentId,
              studentName: selectedStudent.name || selectedStudent.studentId,
              programme: '',
              dateOfAdmission: null,
              generatedAt: '',
              years: [],
              finalCgpa: 0,
              totalCreditsEarned: 0,
              gradingScales: [],
              glossary: {},
            }}
            isLoading={isLoadingTranscript}
          />
        </div>
      ) : (
        <div className="animate-slide-up">
          <TranscriptView transcript={orderedTranscript} isLoading={false} />
        </div>
      )}
    </div>
  );
};

export default GenerateTranscript;
