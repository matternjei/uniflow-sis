import React from 'react';

type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost' | 'outline' | 'accent' | 'warning';
type ButtonSize = 'sm' | 'md' | 'lg';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  icon?: React.ReactNode;
  iconRight?: React.ReactNode;
  fullWidth?: boolean;
}

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    'bg-brand-700 text-white hover:bg-brand-800 focus:ring-brand-500 border-transparent shadow-sm shadow-brand-700/20 hover:shadow-md hover:shadow-brand-700/25',
  secondary:
    'bg-brand-50 text-brand-800 hover:bg-brand-100 dark:bg-slate-700 dark:text-slate-200 dark:hover:bg-slate-600 focus:ring-brand-500 border-transparent',
  danger:
    'bg-red-600 text-white hover:bg-red-700 focus:ring-red-500 border-transparent shadow-sm shadow-red-600/20',
  ghost:
    'bg-transparent text-brand-800 hover:bg-brand-50 dark:text-slate-300 dark:hover:bg-slate-800 focus:ring-brand-500 border-transparent',
  outline:
    'bg-white/60 dark:bg-transparent border-[#bec9c5] dark:border-slate-700 text-brand-800 dark:text-slate-300 hover:bg-brand-50 dark:hover:bg-slate-800 focus:ring-brand-500',
  accent:
    'bg-accent-500 text-white hover:bg-accent-600 focus:ring-accent-400 border-transparent shadow-sm shadow-accent-500/20 hover:shadow-md hover:shadow-accent-500/30',
  warning:
    'bg-amber-500 text-white hover:bg-amber-600 focus:ring-amber-400 border-transparent shadow-sm shadow-amber-500/20',
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: 'px-3 py-1.5 text-xs gap-1.5 min-h-[32px]',
  md: 'px-4 py-2 text-sm gap-2 min-h-[36px]',
  lg: 'px-6 py-3 text-base gap-2.5 min-h-[44px]',
};

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(({
  variant = 'primary',
  size = 'md',
  loading = false,
  icon,
  iconRight,
  fullWidth = false,
  disabled,
  className = '',
  children,
  ...props
}, ref) => {
  const isDisabled = disabled || loading;

  return (
    <button
      ref={ref}
      className={`
        inline-flex items-center justify-center font-medium rounded-xl border
        transition-all duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-offset-1
        hover:-translate-y-0.5 active:translate-y-0
        disabled:opacity-60 disabled:cursor-not-allowed
        ${variantClasses[variant]}
        ${sizeClasses[size]}
        ${fullWidth ? 'w-full' : ''}
        ${className}
      `.trim()}
      disabled={isDisabled}
      {...props}
    >
      {loading ? (
        <i className="fa-solid fa-spinner fa-spin" />
      ) : icon ? (
        typeof icon === 'string' ? <i className={icon} /> : icon
      ) : null}
      {children}
      {iconRight && !loading && (typeof iconRight === 'string' ? <i className={iconRight} /> : iconRight)}
    </button>
  );
});
Button.displayName = 'Button';

export default Button;
