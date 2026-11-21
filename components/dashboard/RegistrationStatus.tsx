import React from 'react';
import { getCurrentAcademicYear } from '../../utils/dateUtils';
import type {registrationWindow} from '../../utils/registrationWindow';

interface RegistrationStatusProps {
  academicYear: string;
  semester: string;
  closeDate?: string | null;
  window: ReturnType<typeof registrationWindow> & {settled:boolean};
  now?: number;
  isOpenManual: boolean;
  isRegistered?: boolean;
  showMyCoursesHint?: boolean;
}

/**
 * RegistrationStatus Component
 * Displays the current state of registration for a specific academic session.
 *
 * REFACTOR: Uses the specific closeDate provided for the session.
 * Explicitly supports "Back-filling": If a past academic year has a future closeDate,
 * the portal is shown as open (typically for administrative corrections).
 */
const RegistrationStatus: React.FC<RegistrationStatusProps> = ({
  academicYear,
  semester,
  closeDate,
  isOpenManual,
  isRegistered,
  showMyCoursesHint = true,
  window,
  now: currentTime = Date.now(),
}) => {
  if (!window.settled) return null;
  // 1. Enrollment Success (Highest Priority)
  // If the student is already registered for this specific session, we show a success message regardless of deadlines.
  if (isRegistered) {
    return (
      <div className="bg-emerald-50 dark:bg-emerald-900/20 border-l-4 border-emerald-500 p-4 rounded-r-lg mb-6 flex items-start gap-4 animate-slide-up shadow-sm">
        <div className="bg-emerald-100 dark:bg-emerald-900/50 p-2 rounded-full text-emerald-600 dark:text-emerald-400 shrink-0">
          <i className="fa-solid fa-circle-check text-lg"></i>
        </div>
        <div>
          <h4 className="font-bold text-emerald-900 dark:text-emerald-100">Courses Registered</h4>
          <p className="text-sm text-emerald-800 dark:text-emerald-300 mt-1 leading-relaxed">
            You are enrolled for <strong>{academicYear} - Semester {semester}</strong>. Your course selection has been saved.
            {showMyCoursesHint && <> Visit <em>My Courses</em> to view your registered courses.</>}
          </p>
        </div>
      </div>
    );
  }

  // 2. Manual Lock (Portal Master Switch)
  // This is an administrative override that can close registration even if the deadline hasn't passed.
  if (!window.allowed && !window.expired && !window.enforced) {
    return (
      <div className="bg-slate-50 dark:bg-slate-800/50 border-l-4 border-slate-400 p-4 rounded-r-lg mb-6 flex items-start gap-4 animate-slide-up shadow-sm">
        <div className="bg-slate-100 dark:bg-slate-700 p-2 rounded-full text-slate-500 dark:text-slate-400 shrink-0">
          <i className="fa-solid fa-lock text-lg"></i>
        </div>
        <div>
          <h4 className="font-bold text-slate-900 dark:text-white">Registration Not Yet Open</h4>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
            Course registration for <strong>{academicYear} - Semester {semester}</strong> has not been opened yet. Please check back later or contact the Registrar's office.
          </p>
        </div>
      </div>
    );
  }

  // 3. Chronological Deadline Logic
  // If no deadline is set, we assume the portal status is managed purely by the manual switch.
  if (!closeDate && window.allowed && !window.enforced) return null;

  const now = currentTime;
  const deadline = closeDate ? new Date(closeDate).getTime() : Infinity;
  const timeRemaining = deadline - now;
  const isExpired = !window.allowed && (window.expired || window.enforced);

  // Identify if we are viewing a historical year for "back-filling" context
  const currentYearStr = getCurrentAcademicYear();
  const isHistoricalYear = academicYear < currentYearStr;

  if (isExpired) {
    return (
      <div className="bg-red-50 dark:bg-red-900/20 border-l-4 border-red-500 p-4 rounded-r-lg mb-6 flex items-start gap-4 animate-slide-up shadow-sm">
        <div className="bg-red-100 dark:bg-red-900/50 p-2 rounded-full text-red-600 dark:text-red-400 shrink-0">
          <i className="fa-solid fa-calendar-xmark text-lg"></i>
        </div>
        <div>
          <h4 className="font-bold text-red-900 dark:text-red-100">Registration Window Closed</h4>
          <p className="text-sm text-red-800 dark:text-red-300 mt-1 leading-relaxed">
            {window.expired && closeDate ? <>The registration deadline for <strong>{academicYear} - Semester {semester}</strong> passed on {new Date(closeDate).toLocaleDateString()}. Please contact the Registrar's office for late registration assistance.</> : 'Late registration requires clearance. Contact your department.'}
          </p>
        </div>
      </div>
    );
  }

  // 4. Warning for upcoming deadline (< 48 hours)
  if (timeRemaining > 0 && timeRemaining < 48 * 60 * 60 * 1000) {
    const hours = Math.max(0, Math.floor(timeRemaining / (1000 * 60 * 60)));
    const days = Math.floor(hours / 24);
    const countdown = days > 0 ? `${days} day${days > 1 ? 's' : ''}` : `${hours} hour${hours > 1 ? 's' : ''}`;

    return (
      <div className="bg-amber-50 dark:bg-amber-900/20 border-l-4 border-amber-500 p-4 rounded-r-lg mb-6 flex items-start gap-4 animate-slide-up shadow-sm ring-1 ring-amber-500/10">
        <div className="bg-amber-100 dark:bg-amber-900/50 p-2 rounded-full text-amber-600 dark:text-amber-400 shrink-0">
          <i className="fa-solid fa-clock-rotate-left text-lg"></i>
        </div>
        <div>
          <h4 className="font-bold text-amber-900 dark:text-amber-100">Closing Soon: {countdown}</h4>
          <p className="text-sm text-amber-800 dark:text-amber-300 mt-1 leading-relaxed">
            Registration for <strong>{academicYear}</strong> is expiring. Ensure your course selections are submitted before the window closes.
          </p>
        </div>
      </div>
    );
  }

  // 5. Active/Open State (Standard or Back-filling)
  return (
    <div className="bg-blue-50 dark:bg-blue-900/20 border-l-4 border-blue-500 p-4 rounded-r-lg mb-6 flex items-start gap-4 animate-slide-up shadow-sm">
      <div className="bg-blue-100 dark:bg-blue-900/50 p-2 rounded-full text-blue-600 dark:text-blue-400 shrink-0">
        <i className={`fa-solid ${isHistoricalYear ? 'fa-clock-rotate-left' : 'fa-calendar-check'} text-lg`}></i>
      </div>
      <div>
        <h4 className="font-bold text-blue-900 dark:text-blue-100">
          {isHistoricalYear ? 'Historical Data Back-filling' : 'Registration Open'}
        </h4>
        <p className="text-sm text-blue-800 dark:text-blue-300 mt-1 leading-relaxed">
          {isHistoricalYear
            ? `An administrative window has been granted for session ${academicYear}. You may proceed with historical record entry.`
            : `Course registration for ${academicYear} - Semester ${semester} is now open. Go to My Courses to select and submit your courses before the deadline.`}
        </p>
      </div>
    </div>
  );
};

export default RegistrationStatus;
