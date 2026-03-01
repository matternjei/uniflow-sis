import React from 'react';

interface DeadlineAlertProps {
  closeDate: string | undefined;
  isOpenManual: boolean;
  isRegistered?: boolean;
}

const DeadlineAlert: React.FC<DeadlineAlertProps> = ({ closeDate, isOpenManual, isRegistered }) => {
  // Check 1: Is the student ALREADY registered?
  // Success takes absolute priority. A registered student is safe regardless of deadlines.
  if (isRegistered) {
    return (
      <div className="bg-emerald-50 dark:bg-emerald-900/20 border-l-4 border-emerald-500 p-4 rounded-r-lg mb-6 flex items-start gap-4 animate-slide-up shadow-sm">
        <div className="bg-emerald-100 dark:bg-emerald-900/50 p-2 rounded-full text-emerald-600 dark:text-emerald-400 shrink-0">
          <i className="fa-solid fa-circle-check text-lg"></i>
        </div>
        <div>
          <h4 className="font-bold text-emerald-900 dark:text-emerald-100">Registration Confirmed</h4>
          <p className="text-sm text-emerald-800 dark:text-emerald-300 mt-1 leading-relaxed">
            Your course selection for this semester has been successfully processed and verified. No further action is required.
          </p>
        </div>
      </div>
    );
  }

  // Check 2: Is the portal manually locked by Admin?
  if (!isOpenManual) {
    return (
      <div className="bg-red-50 dark:bg-red-900/20 border-l-4 border-red-500 p-4 rounded-r-lg mb-6 flex items-start gap-4 animate-slide-up shadow-sm">
        <div className="bg-red-100 dark:bg-red-900/50 p-2 rounded-full text-red-600 dark:text-red-400 shrink-0">
          <i className="fa-solid fa-lock text-lg"></i>
        </div>
        <div>
          <h4 className="font-bold text-red-900 dark:text-red-100">Registration Locked</h4>
          <p className="text-sm text-red-800 dark:text-red-300 mt-1 leading-relaxed">
            The registration portal has been manually closed by the administration. Please contact your Head of Department if you failed to register.
          </p>
        </div>
      </div>
    );
  }

  // Check 3: Has the chronological deadline passed?
  if (!closeDate) return null;

  const now = new Date().getTime();
  const end = new Date(closeDate).getTime();
  const diff = end - now;
  
  // State: Expired (Deadline passed and student NOT registered)
  if (diff <= 0) {
    return (
        <div className="bg-red-50 dark:bg-red-900/20 border-l-4 border-red-500 p-4 rounded-r-lg mb-6 flex items-start gap-4 animate-slide-up shadow-sm">
          <div className="bg-red-100 dark:bg-red-900/50 p-2 rounded-full text-red-600 dark:text-red-400 shrink-0">
            <i className="fa-solid fa-clock-rotate-left text-lg"></i>
          </div>
          <div>
            <h4 className="font-bold text-red-900 dark:text-red-100">Registration Expired</h4>
            <p className="text-sm text-red-800 dark:text-red-300 mt-1 leading-relaxed">
              The official deadline for course registration has passed. You are currently not registered for this session. Please visit the Registrar's office for late-entry procedures.
            </p>
          </div>
        </div>
      );
  }

  // State: Urgent (< 48 hours remaining and student NOT registered)
  if (diff < 48 * 60 * 60 * 1000) {
    const hours = Math.max(0, Math.floor(diff / (1000 * 60 * 60)));
    const days = Math.floor(hours / 24);
    const timeString = days > 0 ? `${days} day${days > 1 ? 's' : ''}` : `${hours} hour${hours > 1 ? 's' : ''}`;
    
    return (
      <div className="bg-amber-50 dark:bg-amber-900/20 border-l-4 border-amber-500 p-4 rounded-r-lg mb-6 flex items-start gap-4 animate-slide-up shadow-sm ring-1 ring-amber-500/10">
        <div className="bg-amber-100 dark:bg-amber-900/50 p-2 rounded-full text-amber-600 dark:text-amber-400 shrink-0">
          <i className="fa-solid fa-triangle-exclamation text-lg"></i>
        </div>
        <div>
          <h4 className="font-bold text-amber-900 dark:text-amber-100">Urgent: Registration Deadline</h4>
          <p className="text-sm text-amber-800 dark:text-amber-300 mt-1 leading-relaxed">
            Warning: Registration closes in <strong>{timeString}</strong>. Please complete your registration immediately to ensure your enrollment for this semester.
          </p>
        </div>
      </div>
    );
  }

  return null;
};

export default DeadlineAlert;