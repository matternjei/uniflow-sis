import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { fetchStudents, fetchRegisteredStudentIds } from '../services/firebaseService';
import { UserRole } from '../types';

const RegistrationProgressWidget: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [stats, setStats] = useState({ total: 0, registered: 0, loading: true });

  useEffect(() => {
    const loadStats = async () => {
      try {
        // Parallel fetch for speed
        const [allStudents, registeredIds] = await Promise.all([
          fetchStudents(),
          fetchRegisteredStudentIds()
        ]);
        
        // Scope calculation: Filter by HOD department if applicable
        const targetStudents = user?.role === UserRole.HOD 
          ? allStudents.filter(s => s.department === user.department)
          : allStudents;
          
        const total = targetStudents.length;
        // Count how many of these specific students have matching IDs in the registrations collection
        const registeredCount = targetStudents.filter(s => registeredIds.includes(s.id || s.studentId)).length;
        
        setStats({ total, registered: registeredCount, loading: false });
      } catch (e) {
        console.error("Failed to load registration stats:", e);
      }
    };
    
    if (user) loadStats();
  }, [user]);

  if (stats.loading) {
    return (
      <div className="bg-white dark:bg-slate-800 p-6 rounded-2xl border border-slate-100 dark:border-slate-700 shadow-sm animate-pulse">
        <div className="h-4 bg-slate-200 dark:bg-slate-700 rounded w-1/2 mb-4"></div>
        <div className="h-2.5 bg-slate-100 dark:bg-slate-700 rounded-full w-full mb-2"></div>
        <div className="h-3 bg-slate-100 dark:bg-slate-700 rounded w-1/4"></div>
      </div>
    );
  }

  if (stats.total === 0) return null;

  const percent = Math.round((stats.registered / stats.total) * 100);
  
  // Requirement: Color Code: Red (<50%), Yellow (50-80%), Green (>80%)
  const getColorClasses = () => {
    if (percent < 50) return { 
        bar: 'bg-red-500', 
        text: 'text-red-700 dark:text-red-400', 
        bg: 'bg-red-50 dark:bg-red-900/20' 
    };
    if (percent < 80) return { 
        bar: 'bg-amber-500', 
        text: 'text-amber-700 dark:text-amber-400', 
        bg: 'bg-amber-50 dark:bg-amber-900/20' 
    };
    return { 
        bar: 'bg-emerald-500', 
        text: 'text-emerald-700 dark:text-emerald-400', 
        bg: 'bg-emerald-50 dark:bg-emerald-900/20' 
    };
  };

  const colors = getColorClasses();

  return (
    <div className="bg-white dark:bg-slate-800 p-6 rounded-2xl border border-slate-100 dark:border-slate-700 shadow-sm transition-all hover:shadow-md">
      <div className="flex justify-between items-center mb-4">
        <h3 className="font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <i className="fa-solid fa-user-check text-brand-600"></i>
            Registration Progress
        </h3>
        <span className={`text-[10px] font-black uppercase tracking-widest px-2 py-0.5 rounded-full ${colors.bg} ${colors.text}`}>
          {percent}% Complete
        </span>
      </div>
      
      <p className="text-sm text-slate-500 mb-3">
        Registration Status: <span className="font-bold text-slate-900 dark:text-white">{stats.registered}</span> / {stats.total} Students
      </p>
      
      {/* Progress Bar Container */}
      <div className="w-full bg-slate-100 dark:bg-slate-700 h-3 rounded-full overflow-hidden mb-4 shadow-inner">
        <div 
          className={`h-full transition-all duration-1000 ease-out shadow-sm ${colors.bar}`} 
          style={{ width: `${percent}%` }}
        ></div>
      </div>
      
      <div className="flex justify-between items-center">
        <button 
          onClick={() => navigate('/admin/users', { state: { filter: 'unregistered' } })}
          className="text-brand-600 hover:text-brand-700 dark:text-brand-400 dark:hover:text-brand-300 text-sm font-bold flex items-center gap-2 transition-all group"
        >
          <span>View Unregistered Students</span>
          <i className="fa-solid fa-arrow-right text-xs transition-transform group-hover:translate-x-1"></i>
        </button>
        
        {percent < 100 && (
            <span className="text-[10px] text-slate-400 font-medium italic">
                {stats.total - stats.registered} remaining
            </span>
        )}
      </div>
    </div>
  );
};

export default RegistrationProgressWidget;
