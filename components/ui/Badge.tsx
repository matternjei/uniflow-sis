import React from 'react';

type BadgeVariant = 'success' | 'warning' | 'danger' | 'info' | 'neutral' | 'default';

interface BadgeProps {
  children: React.ReactNode;
  variant?: BadgeVariant;
  dot?: boolean;
  className?: string;
  size?: 'sm' | 'md';
}

const variantClasses: Record<BadgeVariant, string> = {
  success:
    'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-400',
  warning:
    'bg-amber-50 text-amber-700 dark:bg-amber-900/20 dark:text-amber-400',
  danger:
    'bg-red-50 text-red-700 dark:bg-red-900/20 dark:text-red-400',
  info:
    'bg-blue-50 text-blue-700 dark:bg-blue-900/20 dark:text-blue-400',
  neutral:
    'bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300',
  default:
    'bg-brand-50 text-brand-700 dark:bg-brand-900/20 dark:text-brand-400',
};

const dotColors: Record<BadgeVariant, string> = {
  success: 'bg-emerald-500',
  warning: 'bg-amber-500',
  danger: 'bg-red-500',
  info: 'bg-blue-500',
  neutral: 'bg-slate-400',
  default: 'bg-brand-500',
};

const Badge: React.FC<BadgeProps> = ({
  children,
  variant = 'default',
  dot = false,
  className = '',
  size = 'sm',
}) => {
  return (
    <span
      className={`
        inline-flex items-center gap-1.5 font-medium rounded-full
        ${size === 'sm' ? 'px-2.5 py-0.5 text-xs' : 'px-3 py-1 text-sm'}
        ${variantClasses[variant]}
        ${className}
      `.trim()}
    >
      {dot && (
        <span className={`w-1.5 h-1.5 rounded-full ${dotColors[variant]}`} />
      )}
      {children}
    </span>
  );
};

export default Badge;
