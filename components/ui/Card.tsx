import React from 'react';

type CardVariant = 'default' | 'gradient-blue' | 'gradient-emerald' | 'gradient-amber' | 'gradient-purple' | 'gradient-rose';

interface CardProps {
  children: React.ReactNode;
  className?: string;
  hover?: boolean;
  padding?: 'none' | 'sm' | 'md' | 'lg';
  header?: React.ReactNode;
  footer?: React.ReactNode;
  onClick?: () => void;
  variant?: CardVariant;
}

const paddingClasses = {
  none: '',
  sm: 'p-4',
  md: 'p-6',
  lg: 'p-8',
};

const variantClasses: Record<CardVariant, string> = {
  default: 'bg-white dark:bg-slate-800 border border-slate-100 dark:border-slate-700',
  'gradient-blue': 'card-gradient-blue text-white border-0',
  'gradient-emerald': 'card-gradient-emerald text-white border-0',
  'gradient-amber': 'card-gradient-amber text-white border-0',
  'gradient-purple': 'card-gradient-purple text-white border-0',
  'gradient-rose': 'card-gradient-rose text-white border-0',
};

const Card: React.FC<CardProps> = ({
  children,
  className = '',
  hover = false,
  padding = 'md',
  header,
  footer,
  onClick,
  variant = 'default',
}) => {
  const isGradient = variant !== 'default';
  const borderClass = isGradient ? 'border-white/20 dark:border-white/20' : 'border-slate-100 dark:border-slate-700';

  return (
    <div
      className={`
        rounded-2xl shadow-sm transition-all duration-200
        ${variantClasses[variant]}
        ${hover ? 'hover-lift cursor-pointer' : ''}
        ${onClick ? 'cursor-pointer' : ''}
        ${className}
      `.trim()}
      onClick={onClick}
    >
      {header && (
        <div className={`px-6 py-4 border-b ${borderClass}`}>
          {header}
        </div>
      )}
      <div className={paddingClasses[padding]}>{children}</div>
      {footer && (
        <div className={`px-6 py-4 border-t ${borderClass}`}>
          {footer}
        </div>
      )}
    </div>
  );
};

export default Card;
