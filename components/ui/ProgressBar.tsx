import React from 'react';

interface ProgressBarProps {
  value: number;
  label?: string;
  showPercent?: boolean;
  variant?: 'success' | 'warning' | 'danger' | 'info' | 'default';
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const variantClasses: Record<NonNullable<ProgressBarProps['variant']>, string> = {
  success: 'bg-emerald-500',
  warning: 'bg-amber-500',
  danger:  'bg-red-500',
  info:    'bg-brand-500',
  default: 'bg-brand-700',
};

const sizeClasses: Record<NonNullable<ProgressBarProps['size']>, string> = {
  sm: 'h-2',
  md: 'h-3',
  lg: 'h-4',
};

const ProgressBar: React.FC<ProgressBarProps> = ({
  value,
  label,
  showPercent = false,
  variant = 'default',
  size = 'md',
  className = '',
}) => {
  const clamped = Math.min(100, Math.max(0, value));

  return (
    <div className={`w-full ${className}`}>
      {(label || showPercent) && (
        <div className="flex justify-between items-center mb-1">
          {label && (
            <span className="text-sm font-medium text-slate-700 dark:text-slate-300">{label}</span>
          )}
          {showPercent && (
            <span className="text-sm font-semibold text-slate-600 dark:text-slate-400 ml-auto">
              {Math.round(clamped)}%
            </span>
          )}
        </div>
      )}
      <div className={`w-full rounded-full bg-brand-50 dark:bg-slate-700 ${sizeClasses[size]}`}>
        <div
          className={`${sizeClasses[size]} rounded-full transition-all duration-500 ease-out ${variantClasses[variant]}`}
          style={{ width: `${clamped}%` }}
        />
      </div>
    </div>
  );
};

export default ProgressBar;
